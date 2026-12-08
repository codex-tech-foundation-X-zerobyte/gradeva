-- Module switches (a school turns optional features on or off) and the daily staff register.
-- A missing row means "on", so every existing school keeps everything it has today.
-- Switching a module off HIDES it in the apps. Only staff attendance is also refused by the database.

create table school_modules (
  school_id uuid not null references schools(id) on delete cascade,
  module text not null check (module in ('admissions','timetable','homework','staff_attendance')),
  enabled boolean not null default true,
  primary key (school_id, module)
);

create function module_on(sid uuid, m text) returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select enabled from school_modules where school_id = sid and module = m), true) $$;

alter table school_modules enable row level security;
create policy sm_read on school_modules for select using (is_staff(school_id) or is_family(school_id));
create policy sm_write on school_modules for all using (has_role(school_id, array['owner']) and school_writable(school_id))
  with check (has_role(school_id, array['owner']) and school_writable(school_id));
grant select, insert, update, delete on school_modules to authenticated;
create trigger audit_school_modules after insert or update on school_modules for each row execute function audit_row();

create table staff_attendance (
  school_id uuid not null references schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  status text not null check (status in ('present','late','absent')),
  marked_by uuid not null references auth.users(id) default auth.uid(),
  primary key (school_id, user_id, day)
);
create index staff_attendance_day on staff_attendance (school_id, day);

create function staff_attendance_check() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from members m where m.school_id = new.school_id and m.user_id = new.user_id and m.active) then
    raise exception 'that person is not active staff here'; end if;
  if new.day > (now() at time zone 'Africa/Lagos')::date then raise exception 'you cannot mark a day that has not come yet'; end if;
  if not module_on(new.school_id, 'staff_attendance') then raise exception 'staff attendance is switched off for this school'; end if;
  return new;
end $$;
create trigger staff_attendance_check_t before insert or update on staff_attendance for each row execute function staff_attendance_check();
revoke execute on function staff_attendance_check() from public, anon, authenticated;

alter table staff_attendance enable row level security;
create policy sa_read on staff_attendance for select using (user_id = auth.uid() or has_role(school_id, array['owner','principal']));
create policy sa_write on staff_attendance for all using (has_role(school_id, array['owner','principal']) and school_writable(school_id))
  with check (has_role(school_id, array['owner','principal']) and school_writable(school_id));
grant select, insert, update, delete on staff_attendance to authenticated;
create trigger audit_staff_attendance after insert or update on staff_attendance for each row execute function audit_row();
