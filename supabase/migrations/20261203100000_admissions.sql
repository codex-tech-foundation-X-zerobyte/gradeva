-- Online admission: parents apply from the school's public page; the registrar decides and admits.
-- A stranger can write to this table, so: schools must switch admissions on (off by default), every field is checked,
-- each phone number is limited per day, the waiting list has a cap, and nothing a stranger sends can be read back by them.

alter table schools add column admissions_open boolean not null default false;

create table applications (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  child_name text not null check (length(trim(child_name)) between 2 and 100),
  date_of_birth date check (date_of_birth between date '1990-01-01' and current_date),
  class_wanted text not null check (length(trim(class_wanted)) between 1 and 40),
  parent_name text not null check (length(trim(parent_name)) between 2 and 100),
  parent_phone text not null check (parent_phone ~ '^234[0-9]{10}$'),
  note text check (length(note) <= 500),
  status text not null default 'new' check (status in ('new','waitlist','admitted','declined')),
  decision_note text check (length(decision_note) <= 300),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  student_id uuid references students(id) on delete set null,
  created_at timestamptz not null default now()
);
create index applications_school on applications (school_id, status, created_at desc);
create index applications_phone on applications (school_id, parent_phone, created_at);
alter table applications enable row level security;
create policy app_read on applications for select using (has_role(school_id, array['owner','registrar','principal']));
create policy app_delete on applications for delete using (has_role(school_id, array['owner','registrar']) and school_writable(school_id));
grant select, delete on applications to authenticated;
-- no insert or update policies: everything goes through the functions below

-- What the public form needs to know. Nothing private.
create function get_apply_info(p_slug text) returns table (name text, admissions_open boolean, classes text[])
language sql stable security definer set search_path = public as $$
  select s.name, (s.admissions_open and not s.is_demo and s.status in ('trial','active')),
         coalesce((select array_agg(c.name order by c.name) from classes c where c.school_id = s.id), '{}')
    from schools s where s.slug = p_slug $$;

create function submit_application(p_slug text, p_child text, p_dob date, p_class text, p_parent text, p_phone text, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare sc schools; ph text; d text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'); app uuid;
begin
  select * into sc from schools where slug = p_slug;
  if sc.id is null or not sc.admissions_open or sc.is_demo or sc.status not in ('trial','active') then raise exception 'This school is not taking applications right now.'; end if;
  if length(trim(coalesce(p_child, ''))) < 2 or length(p_child) > 100 then raise exception 'Enter the child''s full name.'; end if;
  if length(trim(coalesce(p_parent, ''))) < 2 or length(p_parent) > 100 then raise exception 'Enter the parent''s name.'; end if;
  if length(trim(coalesce(p_class, ''))) < 1 or length(p_class) > 40 then raise exception 'Choose the class you are applying for.'; end if;
  if p_dob is not null and (p_dob > current_date or p_dob < date '1990-01-01') then raise exception 'Check the date of birth.'; end if;
  if length(coalesce(p_note, '')) > 500 then raise exception 'Keep the note under 500 characters.'; end if;
  ph := case when d like '234%' then d when d like '0%' then '234' || substr(d, 2) when length(d) = 10 then '234' || d else d end;
  if ph !~ '^234[0-9]{10}$' then raise exception 'Enter a valid phone number, for example 08031234567.'; end if;
  if (select count(*) from applications where school_id = sc.id and parent_phone = ph and created_at > now() - interval '1 day') >= 3 then
    raise exception 'This phone number has applied a few times today. Please wait, or call the school.'; end if;
  if (select count(*) from applications where school_id = sc.id and status = 'new') >= 200 then
    raise exception 'The school has many applications waiting. Please contact the school directly.'; end if;
  insert into applications (school_id, child_name, date_of_birth, class_wanted, parent_name, parent_phone, note)
    values (sc.id, trim(p_child), p_dob, trim(p_class), trim(p_parent), ph, nullif(trim(p_note), '')) returning id into app;
  perform notify_users(sc.id, role_users(sc.id, array['owner','registrar']), 'New admission application', left(trim(p_child), 60) || ' applied for ' || left(trim(p_class), 40), '/staff', 'application:' || app);
  return app;
end $$;
grant execute on function get_apply_info(text), submit_application(text,text,date,text,text,text,text) to anon, authenticated;

create function decide_application(p_id uuid, p_status text, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare a applications;
begin
  if p_status not in ('new','waitlist','declined') then raise exception 'unknown decision'; end if;
  select * into a from applications where id = p_id;
  if a.id is null or not has_role(a.school_id, array['owner','registrar']) then raise exception 'not allowed'; end if;
  if not school_writable(a.school_id) then raise exception 'this school is read-only'; end if;
  if a.status = 'admitted' then raise exception 'this child is already admitted'; end if;
  if length(coalesce(p_note, '')) > 300 then raise exception 'keep the note under 300 characters'; end if;
  update applications set status = p_status, decision_note = nullif(trim(p_note), ''), decided_by = auth.uid(), decided_at = now() where id = p_id;
end $$;

-- Admit: creates the pupil, finds or creates the parent by phone, links them, and closes the application.
create function admit_application(p_id uuid, p_class uuid, p_admission_no text) returns uuid language plpgsql security definer set search_path = public as $$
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
  insert into students (school_id, admission_no, full_name, class_id) values (a.school_id, adm, a.child_name, p_class) returning id into stu;
  select id into par from parents where school_id = a.school_id and phone = a.parent_phone;
  if par is null then insert into parents (school_id, full_name, phone) values (a.school_id, a.parent_name, a.parent_phone) returning id into par; end if;
  insert into student_parents (school_id, student_id, parent_id) values (a.school_id, stu, par) on conflict do nothing;
  update applications set status = 'admitted', student_id = stu, decided_by = auth.uid(), decided_at = now() where id = p_id;
  insert into audit_log (school_id, actor, action, detail) values (a.school_id, auth.uid(), 'applications:admit', jsonb_build_object('application', p_id, 'student', stu));
  return stu;
end $$;
grant execute on function decide_application(uuid,text,text), admit_application(uuid,uuid,text) to authenticated;

-- The public lookup also says whether the school takes applications, so its front door can show the link.
drop function get_school_public(text);
create function get_school_public(p_slug text) returns table (id uuid, name text, slug text, logo_url text, brand_primary text, brand_accent text, status text, is_demo boolean, admissions_open boolean)
language sql stable security definer set search_path = public as
$$ select s.id, s.name, s.slug, s.logo_url, s.brand_primary, s.brand_accent, s.status, s.is_demo, (s.admissions_open and not s.is_demo and s.status in ('trial','active')) from schools s where s.slug = p_slug $$;
grant execute on function get_school_public(text) to anon, authenticated;
