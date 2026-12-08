-- Birthdays, staff leave and lesson plans.

-- 1. Pupils get a date of birth (the admission form already collects it; admitting now copies it across).
alter table students add column date_of_birth date check (date_of_birth between date '1990-01-01' and current_date);

create or replace function admit_application(p_id uuid, p_class uuid, p_admission_no text) returns uuid language plpgsql security definer set search_path = public as $$
declare a applications; c classes; stu uuid; par uuid; adm text := trim(coalesce(p_admission_no, ''));
begin
  select * into a from applications where id = p_id;
  if a.id is null or not has_role(a.school_id, array['owner','registrar']) then raise exception 'not allowed'; end if;
  if not school_writable(a.school_id) then raise exception 'this school is read-only'; end if;
  if a.status = 'admitted' then raise exception 'this child is already admitted'; end if;
  select * into c from classes where id = p_class;
  if c.id is null or c.school_id <> a.school_id then raise exception 'not allowed'; end if;
  if length(adm) < 3 or length(adm) > 30 then raise exception 'enter an admission number'; end if;
  if exists (select 1 from students where school_id = a.school_id and admission_no = adm) then raise exception 'that admission number is already used'; end if;
  insert into students (school_id, admission_no, full_name, class_id, date_of_birth) values (a.school_id, adm, a.child_name, p_class, a.date_of_birth) returning id into stu;
  select id into par from parents where school_id = a.school_id and phone = a.parent_phone;
  if par is null then insert into parents (school_id, full_name, phone) values (a.school_id, a.parent_name, a.parent_phone) returning id into par; end if;
  insert into student_parents (school_id, student_id, parent_id) values (a.school_id, stu, par) on conflict do nothing;
  update applications set status = 'admitted', student_id = stu, decided_by = auth.uid(), decided_at = now() where id = p_id;
  insert into audit_log (school_id, actor, action, detail) values (a.school_id, auth.uid(), 'applications:admit', jsonb_build_object('application', p_id, 'student', stu));
  return stu;
end $$;

-- A greeting to the parents of pupils whose birthday is today (Lagos date), from the school. Once per pupil per year, whoever sends it.
-- 29 February birthdays are greeted on 28 February in years that have no 29th.
create function send_birthday_greetings(p_school uuid, p_students uuid[] default null) returns int language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Africa/Lagos')::date; sc_name text; r record; n int := 0;
begin
  if not has_role(p_school, array['owner','principal']) then raise exception 'only the proprietor or principal can send birthday greetings'; end if;
  if not school_writable(p_school) then raise exception 'this school is read-only'; end if;
  select name into sc_name from schools where id = p_school;
  for r in select s.id, s.full_name from students s
           where s.school_id = p_school and s.status = 'active' and s.date_of_birth is not null and (p_students is null or s.id = any (p_students))
             and (extract(month from s.date_of_birth), extract(day from s.date_of_birth)) in ((extract(month from today), extract(day from today)),
                  (case when extract(month from today) = 2 and extract(day from today) = 28 and extract(day from (date_trunc('year', today) + interval '2 months - 1 day')) = 28 then 2 else 0 end,
                   case when extract(month from today) = 2 and extract(day from today) = 28 and extract(day from (date_trunc('year', today) + interval '2 months - 1 day')) = 28 then 29 else 0 end)) loop
    if exists (select 1 from notifications where dedupe_key = 'bday:' || r.id || ':' || extract(year from today)) then continue; end if;
    perform notify_users(p_school, parent_users(r.id), 'Happy birthday, ' || split_part(r.full_name, ' ', 1) || '!', 'Everyone at ' || sc_name || ' wishes ' || r.full_name || ' a very happy birthday today.', '/parent', 'bday:' || r.id || ':' || extract(year from today));
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function send_birthday_greetings(uuid, uuid[]) to authenticated;

-- 2. Staff leave.
alter table staff_attendance drop constraint staff_attendance_status_check;
alter table staff_attendance add constraint staff_attendance_status_check check (status in ('present','late','absent','leave'));

create table staff_leave (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) default auth.uid(),
  kind text not null check (kind in ('sick','casual','maternity','paternity','other')),
  from_day date not null,
  to_day date not null,
  reason text not null default '' check (length(reason) <= 300),
  status text not null default 'waiting' check (status in ('waiting','approved','declined')),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  decision_note text check (length(decision_note) <= 300),
  created_at timestamptz not null default now(),
  check (to_day >= from_day and to_day - from_day <= 90)
);
create index staff_leave_school on staff_leave (school_id, status, from_day);
alter table staff_leave enable row level security;
create policy sl_read on staff_leave for select using (user_id = auth.uid() or has_role(school_id, array['owner','principal']));
create policy sl_insert on staff_leave for insert with check (user_id = auth.uid() and is_staff(school_id) and status = 'waiting' and school_writable(school_id)
  and exists (select 1 from members m where m.school_id = staff_leave.school_id and m.user_id = auth.uid() and m.active));
create policy sl_cancel on staff_leave for delete using (user_id = auth.uid() and status = 'waiting' and school_writable(school_id));
grant select, insert, delete on staff_leave to authenticated;   -- decisions only through decide_leave()

create function staff_leave_asked() returns trigger language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  select coalesce(full_name, 'A staff member') into nm from members where school_id = new.school_id and user_id = new.user_id;
  perform notify_users(new.school_id, (select array_agg(user_id) from members where school_id = new.school_id and role in ('owner','principal') and active and user_id <> new.user_id), 'Leave request', nm || ' asked for ' || new.kind || ' leave from ' || new.from_day || ' to ' || new.to_day || '.', '/staff/owner/staff-leave', 'leave:' || new.id);
  return new;
end $$;
create trigger staff_leave_asked_t after insert on staff_leave for each row execute function staff_leave_asked();
revoke execute on function staff_leave_asked() from public, anon, authenticated;

create function decide_leave(p_id uuid, p_approve boolean, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare l staff_leave; me_role text;
begin
  select * into l from staff_leave where id = p_id for update;
  if l.id is null or not has_role(l.school_id, array['owner','principal']) then raise exception 'not allowed'; end if;
  if not school_writable(l.school_id) then raise exception 'this school is read-only'; end if;
  select role into me_role from members where school_id = l.school_id and user_id = auth.uid();
  if l.user_id = auth.uid() and me_role <> 'owner' then raise exception 'someone else must decide your own request'; end if;
  if l.status <> 'waiting' then raise exception 'that request was already decided'; end if;
  update staff_leave set status = case when p_approve then 'approved' else 'declined' end, decided_by = auth.uid(), decided_at = now(), decision_note = nullif(trim(coalesce(p_note, '')), '') where id = p_id;
  perform notify_users(l.school_id, array[l.user_id], case when p_approve then 'Leave approved' else 'Leave declined' end, 'Your ' || l.kind || ' leave from ' || l.from_day || ' to ' || l.to_day || ' was ' || case when p_approve then 'approved.' else 'declined.' end || coalesce(' ' || nullif(trim(coalesce(p_note, '')), ''), ''), '/staff/teacher/staff-leave', 'leaved:' || p_id);
  insert into audit_log (school_id, actor, action, detail) values (l.school_id, auth.uid(), 'leave:' || case when p_approve then 'approve' else 'decline' end, jsonb_build_object('request', p_id, 'user', l.user_id));
end $$;
grant execute on function decide_leave(uuid, boolean, text) to authenticated;

-- 3. Lesson plans.
create table lesson_plans (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) default auth.uid(),
  class_id uuid not null references classes(id) on delete cascade,
  subject text not null check (length(trim(subject)) between 1 and 60),
  week_of date not null check (extract(isodow from week_of) = 1),
  topic text not null check (length(trim(topic)) between 1 and 120),
  objectives text not null default '' check (length(objectives) <= 2000),
  activities text not null default '' check (length(activities) <= 2000),
  materials text not null default '' check (length(materials) <= 500),
  assessment text not null default '' check (length(assessment) <= 500),
  status text not null default 'draft' check (status in ('draft','sent','seen')),
  sent_at timestamptz, seen_at timestamptz, seen_by uuid references auth.users(id),
  principal_note text check (length(principal_note) <= 300),
  unique (school_id, user_id, class_id, subject, week_of)
);
create index lesson_plans_week on lesson_plans (school_id, week_of);
alter table lesson_plans enable row level security;
create policy lp_read on lesson_plans for select using (user_id = auth.uid() or has_role(school_id, array['owner','principal']));
create policy lp_insert on lesson_plans for insert with check (user_id = auth.uid() and teaches_class(school_id, class_id) and status in ('draft','sent') and principal_note is null and seen_at is null and school_writable(school_id));
create policy lp_update on lesson_plans for update using (user_id = auth.uid() and status in ('draft','sent') and school_writable(school_id))
  with check (user_id = auth.uid() and teaches_class(school_id, class_id) and status in ('draft','sent') and principal_note is null and seen_at is null);
create policy lp_delete on lesson_plans for delete using (user_id = auth.uid() and status = 'draft' and school_writable(school_id));
grant select, insert, update, delete on lesson_plans to authenticated;

create function lesson_plan_sent() returns trigger language plpgsql security definer set search_path = public as $$
declare nm text; cn text;
begin
  if new.status = 'sent' and (tg_op = 'INSERT' or old.status = 'draft') then
    new.sent_at := now();
    select coalesce(full_name, 'A teacher') into nm from members where school_id = new.school_id and user_id = new.user_id;
    select name into cn from classes where id = new.class_id;
    perform notify_users(new.school_id, (select array_agg(user_id) from members where school_id = new.school_id and role in ('owner','principal') and active), 'Lesson plan', nm || ' sent a plan for ' || cn || ' ' || new.subject || ': ' || new.topic, '/staff/principal/lesson-plans', 'plan:' || new.id || ':' || coalesce(new.sent_at::text, ''));
  end if;
  return new;
end $$;
create trigger lesson_plan_sent_t before insert or update on lesson_plans for each row execute function lesson_plan_sent();
revoke execute on function lesson_plan_sent() from public, anon, authenticated;

create function mark_plan_seen(p_id uuid, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare l lesson_plans;
begin
  select * into l from lesson_plans where id = p_id for update;
  if l.id is null or not has_role(l.school_id, array['owner','principal']) then raise exception 'not allowed'; end if;
  if not school_writable(l.school_id) then raise exception 'this school is read-only'; end if;
  if l.status <> 'sent' then raise exception 'only a plan that was sent can be marked seen'; end if;
  update lesson_plans set status = 'seen', seen_at = now(), seen_by = auth.uid(), principal_note = nullif(left(trim(coalesce(p_note, '')), 300), '') where id = p_id;
  perform notify_users(l.school_id, array[l.user_id], 'Lesson plan seen', 'Your plan "' || l.topic || '" was seen.' || coalesce(' Comment: ' || nullif(left(trim(coalesce(p_note, '')), 300), ''), ''), '/staff/teacher/lesson-plans', 'seen:' || p_id);
end $$;
grant execute on function mark_plan_seen(uuid, text) to authenticated;

-- 4. The new features can be switched off per school like the older ones.
alter table school_modules drop constraint school_modules_module_check;
alter table school_modules add constraint school_modules_module_check check (module in ('admissions','timetable','homework','staff_attendance','birthdays','staff_leave','lesson_plans','cbt'));
