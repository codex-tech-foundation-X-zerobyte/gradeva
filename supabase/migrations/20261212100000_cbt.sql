-- CBT: computer-based tests for a school computer lab. The teacher writes or uploads the questions, pupils sit the test on lab computers,
-- marks go into the CA or Exam column as DRAFTS. Pupils never read the questions table: they use cbt_join, which leaves out the answers.
-- The server owns the clock. Answers are saved on the computer and sent every few seconds, so a dropped connection loses nothing.

create table cbt_exams (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  class_id uuid not null references classes(id),
  subject text not null check (length(trim(subject)) between 1 and 60),
  title text not null check (length(trim(title)) between 2 and 100),
  minutes int not null check (minutes between 5 and 240),
  shuffle boolean not null default true,
  code text not null,
  state text not null default 'draft' check (state in ('draft','ready','live','finished')),
  scheduled_for timestamptz,
  started_at timestamptz, extra_minutes int not null default 0 check (extra_minutes between 0 and 120), finished_at timestamptz,
  sent_target text check (sent_target in ('ca','exam')), sent_at timestamptz,
  session text, term int,
  created_by uuid default auth.uid(), created_at timestamptz not null default now(),
  unique (school_id, code)
);
create table cbt_questions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references cbt_exams(id) on delete cascade,
  school_id uuid not null references schools(id) on delete cascade,
  position int not null check (position between 1 and 200),
  body text not null check (length(trim(body)) between 3 and 500),
  options jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) = 4),
  answer int not null check (answer between 0 and 3),
  marks int not null default 1 check (marks between 1 and 10),
  unique (exam_id, position)
);
create table cbt_attempts (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null references cbt_exams(id) on delete cascade,
  school_id uuid not null references schools(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  started_at timestamptz not null default now(),
  answers jsonb not null default '{}',
  submitted_at timestamptz, auto boolean not null default false, late boolean not null default false,
  score int, max_score int, last_seen timestamptz not null default now(),
  unique (exam_id, student_id)
);
alter table cbt_exams enable row level security; alter table cbt_questions enable row level security; alter table cbt_attempts enable row level security;
revoke all on cbt_exams, cbt_questions, cbt_attempts from anon, authenticated;

-- who may manage an exam: the proprietor, the principal, or a teacher assigned to that class and subject
create function cbt_can_manage(p_school uuid, p_class uuid, p_subject text) returns boolean language sql stable security definer set search_path = public as $$
  select has_role(p_school, array['owner','principal']) or (has_role(p_school, array['teacher']) and teaches_subject(p_school, p_class, p_subject)) $$;
grant execute on function cbt_can_manage(uuid, uuid, text) to authenticated;

create policy cbt_exams_read on cbt_exams for select using (cbt_can_manage(school_id, class_id, subject));
create policy cbt_exams_insert on cbt_exams for insert with check (cbt_can_manage(school_id, class_id, subject) and school_writable(school_id) and state = 'draft' and module_on(school_id, 'cbt'));
create policy cbt_exams_update on cbt_exams for update using (cbt_can_manage(school_id, class_id, subject) and school_writable(school_id) and state in ('draft','ready'))
  with check (cbt_can_manage(school_id, class_id, subject) and state in ('draft','ready'));
create policy cbt_exams_delete on cbt_exams for delete using (cbt_can_manage(school_id, class_id, subject) and school_writable(school_id) and state in ('draft','ready'));
grant select, insert, delete on cbt_exams to authenticated; grant update (class_id, subject, title, minutes, shuffle, scheduled_for) on cbt_exams to authenticated;

create function cbt_exam_editable(p_exam uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from cbt_exams e where e.id = p_exam and e.state in ('draft','ready') and cbt_can_manage(e.school_id, e.class_id, e.subject) and school_writable(e.school_id)) $$;
create function cbt_exam_visible(p_exam uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from cbt_exams e where e.id = p_exam and cbt_can_manage(e.school_id, e.class_id, e.subject)) $$;
grant execute on function cbt_exam_editable(uuid), cbt_exam_visible(uuid) to authenticated;
create policy cbt_q_read on cbt_questions for select using (cbt_exam_visible(exam_id));
create policy cbt_q_insert on cbt_questions for insert with check (cbt_exam_editable(exam_id) and school_id = (select school_id from cbt_exams where id = exam_id));
create policy cbt_q_update on cbt_questions for update using (cbt_exam_editable(exam_id)) with check (cbt_exam_editable(exam_id));
create policy cbt_q_delete on cbt_questions for delete using (cbt_exam_editable(exam_id));
grant select, insert, update, delete on cbt_questions to authenticated;

-- a short code the teacher reads out or writes on the board; letters and digits without look-alikes
create function cbt_exams_before() returns trigger language plpgsql as $$
declare c text; n int := 0;
begin
  if tg_op = 'INSERT' then
    select current_session, current_term into new.session, new.term from schools where id = new.school_id;
    loop
      c := ''; for i in 1..6 loop c := c || substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1); end loop;
      exit when not exists (select 1 from cbt_exams where school_id = new.school_id and code = c);
      n := n + 1; if n > 20 then raise exception 'could not make a code'; end if;
    end loop;
    new.code := c;
    if not exists (select 1 from classes where id = new.class_id and school_id = new.school_id) then raise exception 'class not in this school'; end if;
  end if;
  return new;
end $$;
create trigger cbt_exams_before_t before insert on cbt_exams for each row execute function cbt_exams_before();
create trigger audit_cbt_exams after insert or update or delete on cbt_exams for each row execute function audit_row();

-- a changed question list makes a "ready" exam a draft again, so a test is never run on questions nobody re-checked
create function cbt_questions_after() returns trigger language plpgsql security definer set search_path = public as $$
begin update cbt_exams set state = 'draft' where id = coalesce(new.exam_id, old.exam_id) and state = 'ready'; return null; end $$;
create trigger cbt_questions_after_t after insert or update or delete on cbt_questions for each row execute function cbt_questions_after();

create function cbt_ends_at(e cbt_exams) returns timestamptz language sql immutable as $$ select e.started_at + make_interval(mins => e.minutes + e.extra_minutes) $$;

-- ---------- teacher actions ----------
create function cbt_load(p_exam uuid) returns cbt_exams language plpgsql security definer set search_path = public as $$
declare e cbt_exams;
begin
  select * into e from cbt_exams where id = p_exam for update;
  if e.id is null or not cbt_can_manage(e.school_id, e.class_id, e.subject) then raise exception 'not allowed'; end if;
  if not school_writable(e.school_id) then raise exception 'this school is read-only'; end if;
  return e;
end $$;
revoke all on function cbt_load(uuid) from public, anon, authenticated;

create function cbt_make_ready(p_exam uuid) returns void language plpgsql security definer set search_path = public as $$
declare e cbt_exams;
begin
  e := cbt_load(p_exam);
  if e.state <> 'draft' then raise exception 'only a draft can be made ready'; end if;
  if (select count(*) from cbt_questions where exam_id = e.id) < 1 then raise exception 'add at least one question first'; end if;
  update cbt_exams set state = 'ready' where id = e.id;
end $$;
create function cbt_start(p_exam uuid) returns void language plpgsql security definer set search_path = public as $$
declare e cbt_exams;
begin
  e := cbt_load(p_exam);
  if e.state <> 'ready' then raise exception 'the exam must be ready before it starts'; end if;
  update cbt_exams set state = 'live', started_at = now() where id = e.id;
end $$;
create function cbt_extend(p_exam uuid, p_minutes int) returns void language plpgsql security definer set search_path = public as $$
declare e cbt_exams;
begin
  e := cbt_load(p_exam);
  if e.state <> 'live' then raise exception 'only a live exam can be extended'; end if;
  if p_minutes not between 1 and 60 or e.extra_minutes + p_minutes > 120 then raise exception 'add between 1 and 60 minutes (120 in all)'; end if;
  update cbt_exams set extra_minutes = extra_minutes + p_minutes where id = e.id;
end $$;

create function cbt_score(p_exam uuid, p_answers jsonb) returns int[] language sql stable security definer set search_path = public as $$
  select array[coalesce(sum(case when (p_answers ->> q.id::text) ~ '^[0-3]$' and (p_answers ->> q.id::text)::int = q.answer then q.marks else 0 end), 0)::int, coalesce(sum(q.marks), 0)::int]
  from cbt_questions q where q.exam_id = p_exam $$;
revoke all on function cbt_score(uuid, jsonb) from public, anon, authenticated;

create function cbt_finish(p_exam uuid) returns void language plpgsql security definer set search_path = public as $$
declare e cbt_exams; a cbt_attempts; s int[];
begin
  e := cbt_load(p_exam);
  if e.state <> 'live' then raise exception 'only a live exam can be finished'; end if;
  update cbt_exams set state = 'finished', finished_at = now() where id = e.id;
  for a in select * from cbt_attempts where exam_id = e.id and submitted_at is null loop
    s := cbt_score(e.id, a.answers);
    update cbt_attempts set submitted_at = now(), auto = true, score = s[1], max_score = s[2] where id = a.id;
  end loop;
end $$;

create function cbt_monitor(p_exam uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare e cbt_exams;
begin
  select * into e from cbt_exams where id = p_exam;
  if e.id is null or not cbt_can_manage(e.school_id, e.class_id, e.subject) then raise exception 'not allowed'; end if;
  return jsonb_build_object('state', e.state, 'code', e.code, 'seconds_left', case when e.state = 'live' then greatest(0, extract(epoch from cbt_ends_at(e) - now()))::int end,
    'questions', (select count(*) from cbt_questions where exam_id = e.id),
    'pupils', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name,
        'state', case when a.id is null then 'not_signed_in' when a.submitted_at is not null then 'submitted' when a.last_seen < now() - interval '45 seconds' then 'disconnected' else 'writing' end,
        'answered', coalesce((select count(*) from jsonb_object_keys(a.answers)), 0)) order by s.full_name)
      from students s left join cbt_attempts a on a.exam_id = e.id and a.student_id = s.id
      where s.school_id = e.school_id and s.class_id = e.class_id and s.status = 'active'), '[]'::jsonb));
end $$;

create function cbt_results(p_exam uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare e cbt_exams;
begin
  select * into e from cbt_exams where id = p_exam;
  if e.id is null or not cbt_can_manage(e.school_id, e.class_id, e.subject) then raise exception 'not allowed'; end if;
  if e.state <> 'finished' then raise exception 'results appear when the exam is finished'; end if;
  return jsonb_build_object('target', e.sent_target, 'sent_at', e.sent_at,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name, 'score', a.score, 'max', a.max_score, 'late', a.late, 'auto', a.auto) order by s.full_name)
       from cbt_attempts a join students s on s.id = a.student_id where a.exam_id = e.id), '[]'::jsonb),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('position', q.position, 'body', q.body,
        'correct', (select count(*) from cbt_attempts a where a.exam_id = e.id and (a.answers ->> q.id::text) ~ '^[0-3]$' and (a.answers ->> q.id::text)::int = q.answer),
        'sat', (select count(*) from cbt_attempts a where a.exam_id = e.id)) order by q.position) from cbt_questions q where q.exam_id = e.id), '[]'::jsonb));
end $$;

-- Marks go in as DRAFTS in the CA or Exam column, scaled to the school's maximum for that column. Rows that are already submitted or approved are never touched.
create function cbt_send_scores(p_exam uuid, p_target text) returns jsonb language plpgsql security definer set search_path = public as $$
declare e cbt_exams; cap int; a record; m int; written int := 0; skipped int := 0; ex scores;
begin
  e := cbt_load(p_exam);
  if e.state <> 'finished' then raise exception 'finish the exam first'; end if;
  if p_target not in ('ca','exam') then raise exception 'choose CA or Exam'; end if;
  select (grading ->> p_target)::int into cap from schools where id = e.school_id;
  if cap is null or cap < 1 then raise exception 'the school has no maximum set for that column'; end if;
  if e.session is null or e.term is null then raise exception 'the school has no current term'; end if;
  for a in select at.student_id, at.score, at.max_score, s.class_id from cbt_attempts at join students s on s.id = at.student_id
            where at.exam_id = e.id and at.submitted_at is not null and s.status = 'active' loop
    if coalesce(a.max_score, 0) = 0 then skipped := skipped + 1; continue; end if;
    m := round(a.score::numeric / a.max_score * cap)::int;
    select * into ex from scores where student_id = a.student_id and lower(subject) = lower(e.subject) and session = e.session and term = e.term;
    if ex.id is null then
      insert into scores (school_id, student_id, class_id, subject, session, term, ca, exam, status)
        values (e.school_id, a.student_id, a.class_id, e.subject, e.session, e.term, case when p_target = 'ca' then m else 0 end, case when p_target = 'exam' then m else 0 end, 'draft');
      written := written + 1;
    elsif ex.status = 'draft' then
      update scores set ca = case when p_target = 'ca' then m else ca end, exam = case when p_target = 'exam' then m else exam end where id = ex.id;
      written := written + 1;
    else skipped := skipped + 1; end if;
  end loop;
  update cbt_exams set sent_target = p_target, sent_at = now() where id = e.id;
  return jsonb_build_object('written', written, 'skipped', skipped);
end $$;

-- ---------- pupil actions: through these functions only ----------
create function cbt_pupil() returns students language sql stable security definer set search_path = public as $$
  select * from students where user_id = auth.uid() and status = 'active' limit 1 $$;
revoke all on function cbt_pupil() from public, anon, authenticated;

create function cbt_join(p_code text) returns jsonb language plpgsql security definer set search_path = public as $$
declare st students; e cbt_exams; a cbt_attempts;
begin
  st := cbt_pupil();
  if st.id is null then raise exception 'only a pupil can sit an exam'; end if;
  if not school_writable(st.school_id) then raise exception 'this school is read-only'; end if;
  select * into e from cbt_exams where school_id = st.school_id and code = upper(trim(p_code)) and class_id = st.class_id and state <> 'draft';
  if e.id is null then raise exception 'no exam with that code for your class'; end if;
  if e.state = 'ready' then return jsonb_build_object('state', 'waiting', 'title', e.title, 'subject', e.subject); end if;
  if e.state = 'finished' or now() > cbt_ends_at(e) then
    select * into a from cbt_attempts where exam_id = e.id and student_id = st.id;
    return jsonb_build_object('state', 'ended', 'title', e.title, 'submitted', a.submitted_at is not null);
  end if;
  insert into cbt_attempts (exam_id, school_id, student_id) values (e.id, e.school_id, st.id) on conflict (exam_id, student_id) do nothing;
  select * into a from cbt_attempts where exam_id = e.id and student_id = st.id;
  if a.submitted_at is not null then return jsonb_build_object('state', 'ended', 'title', e.title, 'submitted', true); end if;
  update cbt_attempts set last_seen = now() where id = a.id;
  return jsonb_build_object('state', 'live', 'exam_id', e.id, 'title', e.title, 'subject', e.subject, 'shuffle', e.shuffle, 'seed', a.id,
    'seconds_left', greatest(0, extract(epoch from cbt_ends_at(e) - now()))::int, 'answers', a.answers,
    'questions', (select jsonb_agg(jsonb_build_object('id', q.id, 'position', q.position, 'body', q.body, 'options', q.options, 'marks', q.marks) order by q.position) from cbt_questions q where q.exam_id = e.id));
end $$;
grant execute on function cbt_join(text) to authenticated;

-- Cleans what the browser sent: only this exam's question ids and answers 0 to 3.
create function cbt_clean(p_exam uuid, p_answers jsonb) returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(case when jsonb_typeof(p_answers) = 'object' then p_answers else '{}'::jsonb end) as t(k, v)
   where exists (select 1 from cbt_questions q where q.exam_id = p_exam and q.id::text = k) and jsonb_typeof(v) = 'number' and v::text ~ '^[0-3]$' $$;
revoke all on function cbt_clean(uuid, jsonb) from public, anon, authenticated;

-- Saves progress while the exam is live. Returns what the screen needs to keep going.
create function cbt_save(p_exam uuid, p_answers jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare st students; e cbt_exams; a cbt_attempts; left_s int;
begin
  st := cbt_pupil(); select * into e from cbt_exams where id = p_exam and school_id = st.school_id;
  select * into a from cbt_attempts where exam_id = p_exam and student_id = st.id for update;
  if st.id is null or e.id is null or a.id is null then raise exception 'not allowed'; end if;
  if a.submitted_at is not null then return jsonb_build_object('state', 'ended', 'submitted', true); end if;
  if e.state <> 'live' or now() > cbt_ends_at(e) + interval '30 seconds' then return jsonb_build_object('state', 'ended', 'submitted', false); end if;
  left_s := greatest(0, extract(epoch from cbt_ends_at(e) - now()))::int;
  update cbt_attempts set answers = answers || cbt_clean(p_exam, p_answers), last_seen = now() where id = a.id;
  return jsonb_build_object('state', 'live', 'seconds_left', left_s);
end $$;
grant execute on function cbt_save(uuid, jsonb) to authenticated;

-- Hands in. Accepted while live (30 seconds of grace). If the teacher has already finished and the computer only now reconnected, the answers it held
-- are accepted for 10 minutes and marked "late" so the teacher can see it.
create function cbt_submit(p_exam uuid, p_answers jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare st students; e cbt_exams; a cbt_attempts; s int[]; is_late boolean;
begin
  st := cbt_pupil(); select * into e from cbt_exams where id = p_exam and school_id = st.school_id;
  select * into a from cbt_attempts where exam_id = p_exam and student_id = st.id for update;
  if st.id is null or e.id is null or a.id is null then raise exception 'not allowed'; end if;
  if a.submitted_at is not null and not a.auto then return jsonb_build_object('state', 'ended', 'submitted', true, 'already', true); end if;
  is_late := e.state = 'finished' or now() > cbt_ends_at(e) + interval '30 seconds';
  if is_late and (e.finished_at is null and now() > cbt_ends_at(e) + interval '10 minutes' or e.finished_at is not null and now() > e.finished_at + interval '10 minutes' or e.sent_at is not null) then
    return jsonb_build_object('state', 'ended', 'submitted', a.submitted_at is not null);
  end if;
  s := cbt_score(p_exam, a.answers || cbt_clean(p_exam, p_answers));
  update cbt_attempts set answers = answers || cbt_clean(p_exam, p_answers), submitted_at = coalesce(submitted_at, now()), auto = false, late = is_late, score = s[1], max_score = s[2], last_seen = now() where id = a.id;
  return jsonb_build_object('state', 'ended', 'submitted', true);
end $$;
grant execute on function cbt_submit(uuid, jsonb) to authenticated;
grant execute on function cbt_make_ready(uuid), cbt_start(uuid), cbt_extend(uuid, int), cbt_finish(uuid), cbt_monitor(uuid), cbt_results(uuid), cbt_send_scores(uuid, text) to authenticated;

alter table school_modules drop constraint school_modules_module_check;
alter table school_modules add constraint school_modules_module_check check (module in ('admissions','timetable','homework','staff_attendance','birthdays','staff_leave','lesson_plans','cbt','ai'));
