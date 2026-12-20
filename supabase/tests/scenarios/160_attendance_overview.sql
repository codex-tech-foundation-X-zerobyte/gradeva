-- 100 pupils in Primary 3 for 12 school days is 1200 marks, more than the 1000 a single request can return.
-- The function must count all of them, respect who is asking, and leave out pupils who have left.
\set S '10000000-0000-0000-0000-000000000001'
\set S2 '10000000-0000-0000-0000-000000000002'
\set OWN '00000000-0000-0000-0000-0000000000d1'
\set TCH '00000000-0000-0000-0000-0000000000d2'
\set OTHER '00000000-0000-0000-0000-0000000000d4'
\set C3 '20000000-0000-0000-0000-000000000003'
\set C4 '20000000-0000-0000-0000-000000000004'
\set AM '30000000-0000-0000-0000-000000000001'
\set CH '30000000-0000-0000-0000-000000000002'
insert into students(id, school_id, admission_no, full_name, class_id)
  select ('31000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid, :'S', 'P' || g, 'Pupil ' || lpad(g::text, 3, '0'), :'C3' from generate_series(1, 100) g;
-- days 1..12 ago: pupil g is absent on d when (g + d) % 4 = 0 (so each absent about 3 times in 12), late when (g + d) % 7 = 0, otherwise present
insert into attendance(school_id, student_id, class_id, day, status)
  select :'S', ('31000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid, :'C3', (now() at time zone 'Africa/Lagos')::date - d,
         case when (g + d) % 4 = 0 then 'absent' when (g + d) % 7 = 0 then 'late' else 'present' end
  from generate_series(1, 100) g, generate_series(1, 12) d;
-- one mark from 40 days ago must not be counted in a 30 day window; one mark in the other school must not leak
insert into attendance(school_id, student_id, class_id, day, status) values (:'S', :'AM', :'C3', (now() at time zone 'Africa/Lagos')::date - 40, 'absent');
insert into attendance(school_id, student_id, class_id, day, status) values (:'S2', '30000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000009', (now() at time zone 'Africa/Lagos')::date - 1, 'absent');
-- Amaka: 3 absent days (qualifies); Chidi: 2 (does not)
insert into attendance(school_id, student_id, class_id, day, status) select :'S', :'AM', :'C3', (now() at time zone 'Africa/Lagos')::date - d, 'absent' from generate_series(13, 15) d;
insert into attendance(school_id, student_id, class_id, day, status) select :'S', :'CH', :'C3', (now() at time zone 'Africa/Lagos')::date - d, 'absent' from generate_series(13, 14) d;

-- a check prints "ok: ..." or stops the run with "ASSERT FAILED: ..." (scripts/db-test.sh fails on that line)
create function pg_temp.check(good boolean, what text) returns text language plpgsql as $f$ begin
  if good is not true then raise exception 'ASSERT FAILED: %', what; end if; return 'ok: ' || what; end $f$;
create function pg_temp.marks(v jsonb) returns bigint language sql as $f$
  select coalesce(sum((x->>'present')::int + (x->>'late')::int + (x->>'absent')::int), 0) from jsonb_array_elements(v->'classes') x $f$;
create function pg_temp.listed(v jsonb, who text) returns int language sql as $f$
  select coalesce(max((x->>'days')::int), 0) from jsonb_array_elements(v->'often') x where x->>'full_name' = who $f$;

\echo === 1 the owner: the class counts equal a direct count of all marks in the window, which is more than the 1000 one request can return
set role authenticated; select set_config('request.jwt.claim.sub', :'OWN', false) \gset
select attendance_overview(:'S', 30)::text as owner_view, attendance_overview(:'S', 0)::text as view0, attendance_overview(:'S', 100000)::text as view_huge, attendance_overview(:'S', null)::text as view_null \gset
reset role;
select pg_temp.check((select count(*) from attendance where school_id = :'S' and day >= (now() at time zone 'Africa/Lagos')::date - 30) > 1000, 'the test data really is more than 1000 marks');
select pg_temp.check(pg_temp.marks(:'owner_view'::jsonb) = (select count(*) from attendance where school_id = :'S' and day >= (now() at time zone 'Africa/Lagos')::date - 30), 'the class counts add up to every mark in the 30 day window');
select pg_temp.check((select sum((x->>'absent')::int) from jsonb_array_elements(:'owner_view'::jsonb->'classes') x) = (select count(*) from attendance where school_id = :'S' and status = 'absent' and day >= (now() at time zone 'Africa/Lagos')::date - 30), 'the absent total is right');

\echo === 1b the 40 day old mark and the other school mark are not in it; Amaka (3 absent days) is listed with exactly 3, Chidi (2) is not
select pg_temp.check(pg_temp.listed(:'owner_view'::jsonb, 'Amaka') = 3, 'Amaka is listed with exactly 3 days, so the 40 day old mark was not counted');
select pg_temp.check(pg_temp.listed(:'owner_view'::jsonb, 'Chidi') = 0, 'Chidi with 2 absent days is not listed');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(:'owner_view'::jsonb->'often') x where (x->>'days')::int < 3), 'nobody under 3 days is listed');
select pg_temp.check(jsonb_array_length(:'owner_view'::jsonb->'classes') = 1, 'only Primary 3 has marks: the other school and unmarked classes did not leak in');

\echo === 1c the list is longest first
select pg_temp.check(not exists (select 1 from (select (x->>'days')::int d, lag((x->>'days')::int) over (order by ord) pd from jsonb_array_elements(:'owner_view'::jsonb->'often') with ordinality t(x, ord)) q where pd is not null and d > pd), 'the often-absent list is longest first');

\echo === 2 the window: 0 means one day, a huge number is capped at 400 days, nothing given means 30
select pg_temp.check(pg_temp.marks(:'view0'::jsonb) = 100, 'a window of 0 counts only the last day (100 pupils)');
select pg_temp.check(pg_temp.marks(:'view_huge'::jsonb) = pg_temp.marks(:'owner_view'::jsonb) + 1, 'a huge window is capped at 400 days and so also includes the 40 day old mark');
select pg_temp.check(pg_temp.marks(:'view_null'::jsonb) = pg_temp.marks(:'owner_view'::jsonb), 'no window given means 30 days');

\echo === 3 a pupil who has left is not on the often-absent list, though the class counts still include their marks
update students set status = 'withdrawn' where id = :'AM';
set role authenticated; select set_config('request.jwt.claim.sub', :'OWN', false) \gset
select attendance_overview(:'S', 30)::text as after_leaving \gset
reset role;
select pg_temp.check(pg_temp.listed(:'after_leaving'::jsonb, 'Amaka') = 0, 'a withdrawn pupil is no longer listed');
select pg_temp.check(pg_temp.marks(:'after_leaving'::jsonb) = pg_temp.marks(:'owner_view'::jsonb), 'but their marks still count in the class totals');

\echo === 4 who is asking: the teacher of Primary 3 sees Primary 3; another school owner asking about this school sees nothing
set role authenticated; select set_config('request.jwt.claim.sub', :'TCH', false) \gset
select attendance_overview(:'S', 30)::text as teacher_view \gset
select set_config('request.jwt.claim.sub', :'OTHER', false) \gset
select attendance_overview(:'S', 30)::text as other_view \gset
reset role;
select pg_temp.check(pg_temp.marks(:'teacher_view'::jsonb) = pg_temp.marks(:'owner_view'::jsonb), 'the teacher of that class sees the class marks');
select pg_temp.check(:'other_view'::jsonb = '{"classes": [], "often": []}'::jsonb, 'another school owner gets nothing for this school');

\echo === 5 refused: a visitor who is not signed in
set role anon;
select attendance_overview(:'S', 30);
reset role;
