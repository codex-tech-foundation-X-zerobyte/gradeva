-- Gradeva foundation: schools, roles, students, fees, scores, attendance, notices, audit.
-- Every school-owned row carries school_id. Row Level Security keeps schools and roles apart.

create extension if not exists pgcrypto;

-- ---------- Platform ----------
create table plans (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  student_limit int not null check (student_limit > 0),
  price_term int not null check (price_term >= 0),   -- naira
  price_year int not null check (price_year >= 0),   -- naira
  active boolean not null default true,
  sort int not null default 0
);

create table platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('super','billing','support'))
);

create table schools (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,29}$'),
  name text not null,
  type text not null check (type in ('nursery_primary','secondary','all')),
  state text not null,
  owner_id uuid not null references auth.users(id),
  plan_id uuid references plans(id),
  status text not null default 'pending' check (status in ('pending','trial','active','readonly','suspended')),
  approved_at timestamptz,
  setup_completed_at timestamptz,
  trial_ends_at timestamptz,
  brand_primary text not null default '#1E3A8A',
  brand_accent text not null default '#F59E0B',
  logo_url text,
  created_at timestamptz not null default now()
);

-- ---------- School people ----------
create table members (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','principal','bursar','registrar','teacher')),
  active boolean not null default true,
  unique (school_id, user_id, role)
);

create table classes (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  name text not null,
  section text not null check (section in ('nursery','primary','jss','ss')),
  unique (school_id, name)
);

create table teacher_assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  class_id uuid not null references classes(id) on delete cascade,
  subject text,
  unique (school_id, user_id, class_id, subject)
);

create table students (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  admission_no text not null,
  full_name text not null,
  class_id uuid references classes(id),
  user_id uuid references auth.users(id),   -- set when the student gets a login
  unique (school_id, admission_no)
);

create table parents (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  user_id uuid references auth.users(id),   -- set when the parent gets a login
  full_name text not null,
  phone text not null,
  unique (school_id, phone)
);

create table student_parents (
  school_id uuid not null references schools(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  parent_id uuid not null references parents(id) on delete cascade,
  primary key (student_id, parent_id)
);

-- ---------- Fees and payments (version 1: manual recording) ----------
create table fee_items (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  name text not null,
  section text not null check (section in ('nursery','primary','jss','ss')),
  amount int not null check (amount >= 0),
  session text not null,
  term int not null check (term between 1 and 3),
  required boolean not null default true
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  amount int not null check (amount > 0),
  method text not null check (method in ('transfer','cash','pos')),
  status text not null default 'awaiting' check (status in ('awaiting','confirmed','reversed')),
  proof_path text,
  confirmed_by uuid references auth.users(id),
  reverse_reason text,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);

-- ---------- Results and attendance ----------
create table scores (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  class_id uuid not null references classes(id),
  subject text not null,
  session text not null,
  term int not null check (term between 1 and 3),
  ca int not null default 0 check (ca >= 0),
  exam int not null default 0 check (exam >= 0),
  status text not null default 'draft' check (status in ('draft','submitted','approved')),
  released boolean not null default false,
  change_reason text,
  unique (student_id, subject, session, term)
);

create table attendance (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  class_id uuid not null references classes(id),
  day date not null,
  status text not null check (status in ('present','late','absent')),
  unique (student_id, day)
);

create table notices (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  title text not null,
  body text not null,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  school_id uuid,
  actor uuid,
  action text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);

-- ---------- Helper functions (security definer so policies can call them) ----------
create function is_platform_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from platform_admins where user_id = auth.uid()) $$;

create function is_super() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from platform_admins where user_id = auth.uid() and role = 'super') $$;

create function has_role(sid uuid, roles text[]) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from members m where m.school_id = sid and m.user_id = auth.uid() and m.active and m.role = any (roles)) $$;

create function is_staff(sid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select has_role(sid, array['owner','principal','bursar','registrar','teacher']) $$;

create function teaches_class(sid uuid, cid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from teacher_assignments t where t.school_id = sid and t.user_id = auth.uid() and t.class_id = cid) $$;

create function is_parent_of(stid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from student_parents sp join parents p on p.id = sp.parent_id where sp.student_id = stid and p.user_id = auth.uid()) $$;

create function is_student(stid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from students s where s.id = stid and s.user_id = auth.uid()) $$;

create function is_family(sid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from parents p where p.school_id = sid and p.user_id = auth.uid())
       or exists (select 1 from students s where s.school_id = sid and s.user_id = auth.uid()) $$;

-- A school can be written to while pending, in an unexpired trial, or active. After the trial it is read-only.
create function school_writable(sid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from schools s where s.id = sid
     and (s.status in ('pending','active') or (s.status = 'trial' and s.trial_ends_at > now()))) $$;

-- ---------- Public and onboarding functions ----------
create function slug_available(p_slug text) returns boolean language sql stable security definer set search_path = public as
$$ select p_slug ~ '^[a-z0-9][a-z0-9-]{2,29}$'
     and p_slug not in ('www','app','admin','api','mail','support')
     and not exists (select 1 from schools where slug = p_slug) $$;

create function get_school_public(p_slug text)
returns table (id uuid, name text, slug text, logo_url text, brand_primary text, brand_accent text, status text)
language sql stable security definer set search_path = public as
$$ select s.id, s.name, s.slug, s.logo_url, s.brand_primary, s.brand_accent, s.status from schools s where s.slug = p_slug $$;

create function register_school(p_name text, p_slug text, p_type text, p_state text)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  if not slug_available(p_slug) then raise exception 'that school link is not available'; end if;
  insert into schools (name, slug, type, state, owner_id) values (trim(p_name), p_slug, p_type, trim(p_state), auth.uid())
    returning id into sid;
  insert into members (school_id, user_id, role) values (sid, auth.uid(), 'owner');
  return sid;
end $$;

-- Trial starts once the platform has approved the school AND the owner has finished setup. 30 days.
create function start_trial_if_ready(sid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update schools set status = 'trial', trial_ends_at = now() + interval '30 days'
   where id = sid and status = 'pending' and approved_at is not null and setup_completed_at is not null;
end $$;

create function complete_setup(sid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role(sid, array['owner']) then raise exception 'only the proprietor can finish setup'; end if;
  update schools set setup_completed_at = coalesce(setup_completed_at, now()) where id = sid;
  perform start_trial_if_ready(sid);
end $$;

create function approve_school(sid uuid, p_plan uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_platform_admin() then raise exception 'not allowed'; end if;
  update schools set approved_at = coalesce(approved_at, now()), plan_id = p_plan where id = sid;
  perform start_trial_if_ready(sid);
end $$;

-- ---------- Guards and audit ----------
create function schools_guard() returns trigger language plpgsql as $$
begin
  if not is_platform_admin() and (
       new.status is distinct from old.status or new.plan_id is distinct from old.plan_id
    or new.trial_ends_at is distinct from old.trial_ends_at or new.approved_at is distinct from old.approved_at
    or new.setup_completed_at is distinct from old.setup_completed_at or new.slug is distinct from old.slug
    or new.owner_id is distinct from old.owner_id) then
    -- owners may change name, state, logo and colours only; trusted functions run as definer and are exempt
    if current_user = 'authenticated' then raise exception 'only the platform can change that'; end if;
  end if;
  return new;
end $$;
create trigger schools_guard_t before update on schools for each row execute function schools_guard();

create function scores_lock() returns trigger language plpgsql as $$
begin
  if old.status = 'approved' and (new.ca <> old.ca or new.exam <> old.exam) and coalesce(new.change_reason, '') = '' then
    raise exception 'changing an approved score needs a reason';
  end if;
  return new;
end $$;
create trigger scores_lock_t before update on scores for each row execute function scores_lock();

create function audit_row() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (school_id, actor, action, detail)
  values (new.school_id, auth.uid(), tg_table_name || ':' || tg_op, to_jsonb(new));
  return new;
end $$;
create trigger audit_payments after insert or update on payments for each row execute function audit_row();
create trigger audit_scores after insert or update on scores for each row execute function audit_row();
create trigger audit_members after insert or update on members for each row execute function audit_row();

-- ---------- Row Level Security ----------
alter table plans enable row level security;
alter table platform_admins enable row level security;
alter table schools enable row level security;
alter table members enable row level security;
alter table classes enable row level security;
alter table teacher_assignments enable row level security;
alter table students enable row level security;
alter table parents enable row level security;
alter table student_parents enable row level security;
alter table fee_items enable row level security;
alter table payments enable row level security;
alter table scores enable row level security;
alter table attendance enable row level security;
alter table notices enable row level security;
alter table audit_log enable row level security;

-- plans: anyone can read (the landing page shows them); only the super admin edits
create policy plans_read on plans for select using (true);
create policy plans_write on plans for all using (is_super()) with check (is_super());

create policy pa_self on platform_admins for select using (user_id = auth.uid() or is_super());
create policy pa_write on platform_admins for all using (is_super()) with check (is_super());

-- schools
create policy schools_read on schools for select using (is_staff(id) or is_platform_admin() or owner_id = auth.uid());
create policy schools_update on schools for update using (has_role(id, array['owner']) or is_platform_admin());

-- members
create policy members_read on members for select using (is_staff(school_id) or user_id = auth.uid() or is_platform_admin());
create policy members_write on members for all using (has_role(school_id, array['owner']) and school_writable(school_id))
  with check (has_role(school_id, array['owner']) and school_writable(school_id));

-- classes and assignments
create policy classes_read on classes for select using (
  is_staff(school_id) or exists (select 1 from students s where s.class_id = classes.id and (is_student(s.id) or is_parent_of(s.id))));
create policy classes_write on classes for all using (has_role(school_id, array['owner','principal','registrar']) and school_writable(school_id))
  with check (has_role(school_id, array['owner','principal','registrar']) and school_writable(school_id));
create policy ta_read on teacher_assignments for select using (is_staff(school_id) or user_id = auth.uid());
create policy ta_write on teacher_assignments for all using (has_role(school_id, array['owner','principal','registrar']) and school_writable(school_id))
  with check (has_role(school_id, array['owner','principal','registrar']) and school_writable(school_id));

-- students: office roles see all; a teacher sees only their classes; family sees their own
create policy students_read on students for select using (
  has_role(school_id, array['owner','principal','registrar','bursar'])
  or (has_role(school_id, array['teacher']) and teaches_class(school_id, class_id))
  or is_parent_of(id) or user_id = auth.uid() or is_platform_admin());
create policy students_write on students for all using (has_role(school_id, array['owner','registrar']) and school_writable(school_id))
  with check (has_role(school_id, array['owner','registrar']) and school_writable(school_id));

create policy parents_read on parents for select using (
  has_role(school_id, array['owner','principal','registrar','bursar']) or user_id = auth.uid());
create policy parents_write on parents for all using (has_role(school_id, array['owner','registrar']) and school_writable(school_id))
  with check (has_role(school_id, array['owner','registrar']) and school_writable(school_id));
create policy sp_read on student_parents for select using (
  has_role(school_id, array['owner','principal','registrar','bursar'])
  or exists (select 1 from parents p where p.id = parent_id and p.user_id = auth.uid()));
create policy sp_write on student_parents for all using (has_role(school_id, array['owner','registrar']) and school_writable(school_id))
  with check (has_role(school_id, array['owner','registrar']) and school_writable(school_id));

-- fees: staff and families can read; owner and bursar edit
create policy fees_read on fee_items for select using (is_staff(school_id) or is_family(school_id));
create policy fees_write on fee_items for all using (has_role(school_id, array['owner','bursar']) and school_writable(school_id))
  with check (has_role(school_id, array['owner','bursar']) and school_writable(school_id));

-- payments: only owner and bursar see them all; a parent sees and adds (awaiting only) for their own child; nothing is ever deleted
create policy pay_read on payments for select using (has_role(school_id, array['owner','bursar']) or is_parent_of(student_id));
create policy pay_insert_office on payments for insert with check (has_role(school_id, array['owner','bursar']) and school_writable(school_id));
create policy pay_insert_parent on payments for insert with check (
  is_parent_of(student_id) and status = 'awaiting' and method = 'transfer' and school_writable(school_id));
create policy pay_update on payments for update using (has_role(school_id, array['owner','bursar']) and school_writable(school_id))
  with check (has_role(school_id, array['owner','bursar']));

-- scores: teachers write drafts and submissions for their own classes; the principal approves; family sees approved and released only
create policy scores_read on scores for select using (
  has_role(school_id, array['owner','principal'])
  or (has_role(school_id, array['teacher']) and teaches_class(school_id, class_id))
  or (status = 'approved' and released and (is_parent_of(student_id) or is_student(student_id))));
create policy scores_insert_teacher on scores for insert with check (
  has_role(school_id, array['teacher']) and teaches_class(school_id, class_id) and status in ('draft','submitted') and school_writable(school_id));
create policy scores_update_teacher on scores for update using (
  has_role(school_id, array['teacher']) and teaches_class(school_id, class_id) and status <> 'approved' and school_writable(school_id))
  with check (status in ('draft','submitted'));
create policy scores_update_principal on scores for update using (has_role(school_id, array['principal','owner']) and school_writable(school_id))
  with check (has_role(school_id, array['principal','owner']));

-- attendance
create policy att_read on attendance for select using (
  has_role(school_id, array['owner','principal','registrar'])
  or (has_role(school_id, array['teacher']) and teaches_class(school_id, class_id))
  or is_parent_of(student_id) or is_student(student_id));
create policy att_write on attendance for all using (has_role(school_id, array['teacher']) and teaches_class(school_id, class_id) and school_writable(school_id))
  with check (has_role(school_id, array['teacher']) and teaches_class(school_id, class_id) and school_writable(school_id));

-- notices
create policy notices_read on notices for select using (is_staff(school_id) or is_family(school_id));
create policy notices_write on notices for all using (has_role(school_id, array['owner','principal','registrar']) and school_writable(school_id))
  with check (has_role(school_id, array['owner','principal','registrar']) and school_writable(school_id));

-- audit log: the proprietor and platform admins can read; nobody writes directly (triggers do)
create policy audit_read on audit_log for select using ((school_id is not null and has_role(school_id, array['owner'])) or is_platform_admin());

-- ---------- Starter plans (test prices; the super admin edits them) ----------
insert into plans (name, student_limit, price_term, price_year, sort) values
  ('Small', 100, 20000, 50000, 1),
  ('Growing', 250, 40000, 100000, 2),
  ('Large', 500, 70000, 175000, 3);
