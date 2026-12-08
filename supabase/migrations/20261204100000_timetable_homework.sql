-- Timetable (periods, and one subject and teacher per class, day and period) and homework with "done" ticks.

create table timetable_periods (
  school_id uuid not null references schools(id) on delete cascade,
  period int not null check (period between 1 and 12),
  label text not null default '' check (length(label) <= 30),
  starts time not null, ends time not null, is_break boolean not null default false,
  primary key (school_id, period), check (starts < ends)
);
create table timetable_slots (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  class_id uuid not null references classes(id) on delete cascade,
  day int not null check (day between 1 and 5),
  period int not null check (period between 1 and 12),
  subject text not null check (length(trim(subject)) between 1 and 60),
  teacher_id uuid references auth.users(id),
  unique (class_id, day, period)
);
-- a teacher cannot be in two classes at the same time
create unique index timetable_teacher_once on timetable_slots (school_id, teacher_id, day, period) where teacher_id is not null;

create function timetable_slot_check() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from classes c where c.id = new.class_id and c.school_id = new.school_id) then raise exception 'that class is not in this school'; end if;
  if not exists (select 1 from timetable_periods p where p.school_id = new.school_id and p.period = new.period and not p.is_break) then raise exception 'that period is not set up, or it is a break'; end if;
  if new.teacher_id is not null and not exists (select 1 from members m where m.school_id = new.school_id and m.user_id = new.teacher_id and m.role = 'teacher' and m.active) then raise exception 'that person is not a teacher here'; end if;
  return new;
end $$;
create trigger timetable_slot_check_t before insert or update on timetable_slots for each row execute function timetable_slot_check();
revoke execute on function timetable_slot_check() from public, anon, authenticated;

alter table timetable_periods enable row level security; alter table timetable_slots enable row level security;
create policy tp_read on timetable_periods for select using (
  has_role(school_id, array['owner','principal','registrar','teacher','bursar'])
  or exists (select 1 from parents p where p.school_id = timetable_periods.school_id and p.user_id = auth.uid())
  or exists (select 1 from students s where s.school_id = timetable_periods.school_id and s.user_id = auth.uid()));
create policy tp_write on timetable_periods for all using (has_role(school_id, array['owner','principal']) and school_writable(school_id)) with check (has_role(school_id, array['owner','principal']) and school_writable(school_id));
create policy ts_read on timetable_slots for select using (
  has_role(school_id, array['owner','principal','registrar','teacher'])
  or exists (select 1 from students s where s.class_id = timetable_slots.class_id and (is_parent_of(s.id) or is_student(s.id))));
create policy ts_write on timetable_slots for all using (has_role(school_id, array['owner','principal']) and school_writable(school_id)) with check (has_role(school_id, array['owner','principal']) and school_writable(school_id));
grant select, insert, update, delete on timetable_periods, timetable_slots to authenticated;

create table homework (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  class_id uuid not null references classes(id) on delete cascade,
  subject text not null check (length(trim(subject)) between 1 and 60),
  title text not null check (length(trim(title)) between 1 and 120),
  details text check (length(details) <= 1000),
  due_date date not null,
  created_by uuid not null references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index homework_class on homework (class_id, due_date);
create table homework_done (
  homework_id uuid not null references homework(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  done_at timestamptz not null default now(),
  primary key (homework_id, student_id)
);
alter table homework enable row level security; alter table homework_done enable row level security;
create policy hw_read on homework for select using (
  has_role(school_id, array['owner','principal'])
  or (has_role(school_id, array['teacher']) and teaches_class(school_id, class_id))
  or exists (select 1 from students s where s.class_id = homework.class_id and (is_parent_of(s.id) or is_student(s.id))));
create policy hw_insert on homework for insert with check (
  created_by = auth.uid() and school_writable(school_id)
  and exists (select 1 from classes c where c.id = class_id and c.school_id = homework.school_id)
  and (has_role(school_id, array['owner','principal']) or (has_role(school_id, array['teacher']) and teaches_class(school_id, class_id))));
create policy hw_update on homework for update using (school_writable(school_id) and (created_by = auth.uid() or has_role(school_id, array['owner','principal'])));
create policy hw_delete on homework for delete using (school_writable(school_id) and (created_by = auth.uid() or has_role(school_id, array['owner','principal'])));
create policy hwd_read on homework_done for select using (
  is_parent_of(student_id) or is_student(student_id)
  or exists (select 1 from homework h where h.id = homework_id and (has_role(h.school_id, array['owner','principal']) or (has_role(h.school_id, array['teacher']) and teaches_class(h.school_id, h.class_id)))));
create policy hwd_insert on homework_done for insert with check (
  (is_parent_of(student_id) or is_student(student_id))
  and exists (select 1 from homework h join students s on s.class_id = h.class_id where h.id = homework_id and s.id = student_id and school_writable(h.school_id)));
create policy hwd_delete on homework_done for delete using (
  (is_parent_of(student_id) or is_student(student_id))
  and exists (select 1 from homework h where h.id = homework_id and school_writable(h.school_id)));
grant select, insert, update, delete on homework to authenticated; grant select, insert, delete on homework_done to authenticated;

-- A new piece of homework cannot be set in the past, and tells the class's parents.
create function homework_new() returns trigger language plpgsql security definer set search_path = public as $$
declare uids uuid[];
begin
  if new.due_date < current_date then raise exception 'the due date cannot be in the past'; end if;
  select coalesce(array_agg(distinct u), '{}') into uids from students s, unnest(parent_users(s.id)) u where s.class_id = new.class_id and s.status = 'active';
  perform notify_users(new.school_id, uids, 'New homework: ' || left(new.subject, 40), left(new.title, 120) || '. Due ' || to_char(new.due_date, 'DD Mon'), '/parent/homework', 'homework:' || new.id);
  return new;
end $$;
create trigger homework_new_t before insert on homework for each row execute function homework_new();
revoke execute on function homework_new() from public, anon, authenticated;

-- Sample timetable and homework for the demo school. Run by the platform after seed_demo_school (scripts/seed-demo.mjs does both).
create or replace function seed_demo_extras() returns void language plpgsql security definer set search_path = public as $$
declare sid uuid; cls uuid; tch uuid; par uuid; stu uuid; hw uuid; d int; p int; subj text[] := array['English','Mathematics','Basic Science','Social Studies','Civic Education','Christian Religious Studies'];
begin
  select id into sid from schools where slug = 'demo' and is_demo; if sid is null then raise exception 'run seed_demo_school first'; end if;
  select id into cls from classes where school_id = sid and name = 'Primary 3';
  select user_id into tch from members where school_id = sid and role = 'teacher' limit 1;
  select user_id into par from parents where school_id = sid and user_id is not null limit 1;
  delete from timetable_slots where school_id = sid; delete from timetable_periods where school_id = sid; delete from homework where school_id = sid;
  insert into timetable_periods (school_id, period, label, starts, ends, is_break) values
    (sid, 1, 'First', '08:00', '08:40', false), (sid, 2, 'Second', '08:40', '09:20', false), (sid, 3, 'Third', '09:20', '10:00', false),
    (sid, 4, 'Break', '10:00', '10:30', true), (sid, 5, 'Fourth', '10:30', '11:10', false), (sid, 6, 'Fifth', '11:10', '11:50', false);
  for d in 1..5 loop foreach p in array array[1,2,3,5,6] loop
    insert into timetable_slots (school_id, class_id, day, period, subject, teacher_id) values (sid, cls, d, p, subj[1 + (d + p) % 6], case when (d + p) % 3 = 0 then tch end);
  end loop; end loop;
  insert into homework (school_id, class_id, subject, title, details, due_date, created_by) values
    (sid, cls, 'Mathematics', 'Page 40, questions 1 to 10', 'Show your working.', current_date + 2, tch) returning id into hw;
  insert into homework (school_id, class_id, subject, title, details, due_date, created_by) values (sid, cls, 'English', 'Write five sentences about your best friend', null, current_date + 5, tch);
  select s.id into stu from students s join student_parents sp on sp.student_id = s.id join parents pa on pa.id = sp.parent_id where pa.user_id = par and s.class_id = cls limit 1;
  if stu is not null then insert into homework_done (homework_id, student_id) values (hw, stu) on conflict do nothing; end if;
end $$;
revoke execute on function seed_demo_extras() from public, anon, authenticated;
grant execute on function seed_demo_extras() to service_role;
