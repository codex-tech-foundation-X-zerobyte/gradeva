-- The public school lookup also says whether a school is the demo, so its front door can offer the demo logins.
drop function get_school_public(text);
create function get_school_public(p_slug text) returns table (id uuid, name text, slug text, logo_url text, brand_primary text, brand_accent text, status text, is_demo boolean)
language sql stable security definer set search_path = public as
$$ select s.id, s.name, s.slug, s.logo_url, s.brand_primary, s.brand_accent, s.status, s.is_demo from schools s where s.slug = p_slug $$;
grant execute on function get_school_public(text) to anon, authenticated;

-- Builds (or rebuilds) the read-only demo school with sample data. Run by the platform only, with the service key,
-- after the five demo users exist: node scripts/seed-demo.mjs. Safe to run again: it replaces the old demo school.
create or replace function seed_demo_school(p_owner uuid, p_principal uuid, p_bursar uuid, p_teacher uuid, p_parent uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  sid uuid; sess text; trm int; y int := extract(year from now())::int; m int := extract(month from now())::int;
  cls uuid[] := '{}'; cname text[] := array['Nursery 2','Primary 1','Primary 2','Primary 3']; csec text[] := array['nursery','primary','primary','primary'];
  first_n text[] := array['Chidi','Amaka','Tobenna','Ngozi','Ifeanyi','Chiamaka','Emeka','Ada','Uche','Nneka','Obinna','Kelechi','Somto','Zainab','Tunde','Bola','Musa','Ruth','Samuel','Grace'];
  last_n text[] := array['Okafor','Eze','Nwosu','Obi','Okeke','Umeh','Nnamdi','Adeyemi','Bello','Ibrahim'];
  cidx int[] := array[3,1,3,2,3,0,3,1,3,2,3,0,3,1,3,2,1,0,2,0];
  subj text[] := array['English','Mathematics','Basic Science','Social Studies','Civic Education','Christian Religious Studies'];
  stu uuid[] := '{}'; par uuid[] := '{}'; i int; j int; k int; sx uuid; px uuid; tot int; ca int; amt int; paid int; sec text; due int; d date;
  uids uuid[] := array[p_owner, p_principal, p_bursar, p_teacher, p_parent];
begin
  if exists (select 1 from unnest(uids) u where u is null or not exists (select 1 from auth.users where id = u)) then raise exception 'all five demo users must exist first'; end if;
  delete from schools where slug = 'demo';
  if m >= 9 then sess := y || '/' || (y + 1); trm := 1; elsif m <= 4 then sess := (y - 1) || '/' || y; trm := 2; else sess := (y - 1) || '/' || y; trm := 3; end if;
  insert into schools (slug, name, type, state, owner_id, status, motto, current_session, current_term, term_starts, term_ends, setup_step, setup_completed_at, brand_primary, brand_accent)
    values ('demo', 'Greenfield Nursery and Primary School (Demo)', 'nursery_primary', 'Anambra', p_owner, 'trial', 'Learning with joy', sess, trm, current_date - 30, current_date + 60, 9, now(), '#1E3A8A', '#F59E0B') returning id into sid;
  update schools set trial_ends_at = now() + interval '1 year' where id = sid;
  insert into members (school_id, user_id, role, full_name) values (sid, p_owner, 'owner', 'Demo Proprietor'), (sid, p_principal, 'principal', 'Demo Principal'), (sid, p_bursar, 'bursar', 'Demo Bursar'), (sid, p_teacher, 'teacher', 'Demo Teacher');
  for i in 1..4 loop insert into classes (school_id, name, section) values (sid, cname[i], csec[i]) returning id into sx; cls := cls || sx; end loop;
  insert into teacher_assignments (school_id, user_id, class_id) values (sid, p_teacher, cls[4]);
  -- parents: one per two pupils; the demo parent is the first and has two children (so the sibling discount shows)
  for i in 1..10 loop insert into parents (school_id, user_id, full_name, phone) values (sid, case when i = 1 then p_parent end, (case when i % 2 = 0 then 'Mrs ' else 'Mr ' end) || last_n[i], '23480300000' || lpad(i::text, 2, '0')) returning id into px; par := par || px; end loop;
  for i in 1..20 loop
    insert into students (school_id, admission_no, full_name, class_id) values (sid, 'GF/' || right(y::text, 2) || '/' || lpad(i::text, 3, '0'), first_n[i] || ' ' || last_n[1 + (i * 3) % 10], cls[cidx[i] + 1]) returning id into sx;
    stu := stu || sx; insert into student_parents (school_id, student_id, parent_id) values (sid, sx, par[(i + 1) / 2]);
  end loop;
  -- fees
  insert into fee_items (school_id, name, section, amount, session, term, required) values
    (sid, 'Tuition', 'primary', 70000, sess, trm, true), (sid, 'Books', 'primary', 10000, sess, trm, true), (sid, 'School uniform', 'primary', 15000, sess, trm, false),
    (sid, 'Tuition', 'nursery', 50000, sess, trm, true), (sid, 'Books', 'nursery', 8000, sess, trm, true);
  -- payments: a mix of full, part, none, and one waiting for the bursar; some arrived today
  for i in 1..20 loop
    sec := csec[cidx[i] + 1]; due := case when sec = 'nursery' then 58000 else 80000 end;
    amt := case i % 5 when 0 then due when 1 then due / 2 when 3 then due / 4 when 4 then due else 0 end;
    if amt > 0 then
      insert into payments (school_id, student_id, amount, method, status, session, term, confirmed_by, receipt_no, created_at)
        values (sid, stu[i], amt, (array['transfer','cash','pos','transfer'])[1 + i % 4], 'confirmed', sess, trm, p_bursar, next_receipt_no(sid), case when i % 7 = 0 then now() - interval '1 hour' else now() - ((i % 9) || ' days')::interval - interval '3 hours' end);
    end if;
    if i % 5 = 3 then insert into payments (school_id, student_id, amount, method, status, session, term) values (sid, stu[i], 15000, 'transfer', 'awaiting', sess, trm); end if;
  end loop;
  insert into fee_adjustments (school_id, student_id, session, term, kind, value, reason, created_by) values
    (sid, stu[2], sess, trm, 'discount_percent', 10, 'Sibling discount', p_bursar), (sid, stu[7], sess, trm, 'discount_percent', 100, 'Staff child scholarship', p_owner), (sid, stu[9], sess, trm, 'brought_forward', 12000, 'Unpaid from last term', p_bursar);
  d := current_date - 14;
  insert into instalments (school_id, session, term, part, due_date, percent) values (sid, sess, trm, 1, d, 50), (sid, sess, trm, 2, d + 30, 30), (sid, sess, trm, 3, d + 60, 20);
  -- results: Primary 3 approved and released (report cards work); Primary 2 submitted, waiting for the principal
  for i in 1..20 loop
    if cidx[i] = 3 then
      for j in 1..6 loop
        for k in 1..trm loop
          tot := 42 + abs(hashtext(stu[i]::text || subj[j] || k)) % 53; ca := least(40, round(tot * 0.35)::int);
          insert into scores (school_id, student_id, class_id, subject, session, term, ca, exam, status, released) values (sid, stu[i], cls[4], subj[j], sess, k, ca, least(60, tot - ca), 'approved', true);
        end loop;
      end loop;
      insert into report_comments (school_id, student_id, session, term, teacher_comment, principal_comment) values (sid, stu[i], sess, trm, 'A pleasant pupil who works hard and keeps improving.', case when i % 2 = 1 then 'Well done. Keep it up.' end);
      for j in 1..4 loop insert into report_ratings (school_id, student_id, session, term, item, rating) values (sid, stu[i], sess, trm, (array['Neatness','Punctuality','Honesty','Leadership'])[j], 3 + abs(hashtext(stu[i]::text || j)) % 3); end loop;
    elsif cidx[i] = 2 then
      for j in 1..2 loop tot := 40 + abs(hashtext(stu[i]::text || subj[j])) % 50; ca := least(40, round(tot * 0.35)::int);
        insert into scores (school_id, student_id, class_id, subject, session, term, ca, exam, status, released) values (sid, stu[i], cls[3], subj[j], sess, trm, ca, least(60, tot - ca), 'submitted', false); end loop;
    end if;
  end loop;
  -- attendance for the last two school weeks
  insert into attendance (school_id, student_id, class_id, day, status)
    select sid, stu[g], cls[cidx[g] + 1], dd::date, case when abs(hashtext(stu[g]::text || dd::text)) % 12 = 0 then 'absent' when abs(hashtext(stu[g]::text || dd::text)) % 12 = 1 then 'late' else 'present' end
      from generate_series(1, 20) g, generate_series(current_date - 14, current_date - 1, interval '1 day') dd where extract(isodow from dd) < 6;
  insert into notices (school_id, title, body, created_by) values
    (sid, 'Welcome to the new term', 'Classes resume on Monday. Please make sure your child is in full uniform.', p_principal),
    (sid, 'Inter-house sports', 'Our inter-house sports day holds on the last Friday of the month. Parents are welcome.', p_principal);
  insert into notices (school_id, title, body, created_by, class_id) values (sid, 'Primary 3 excursion', 'Primary 3 visits the museum next week. Please send a packed lunch.', p_teacher, cls[4]);
  update schools set status = 'readonly', is_demo = true where id = sid;
  return sid;
end $$;
revoke execute on function seed_demo_school(uuid,uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function seed_demo_school(uuid,uuid,uuid,uuid,uuid) to service_role;
