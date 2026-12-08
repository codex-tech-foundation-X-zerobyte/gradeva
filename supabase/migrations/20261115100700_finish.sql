-- Finishing slice: attendance on report cards, class notices, in-app notifications, announcements,
-- platform settings and team, and support tickets.

-- ---------- Notices can target one class ----------
alter table notices add column class_id uuid references classes(id);
drop policy notices_read on notices;
create policy notices_read on notices for select using (
  is_staff(school_id) or (is_family(school_id) and (class_id is null or exists (
    select 1 from students s where s.class_id = notices.class_id and (is_student(s.id) or is_parent_of(s.id))))));

-- ---------- Platform settings and team ----------
create table platform_settings (key text primary key, value text not null);
insert into platform_settings values ('trial_days', '30');
alter table platform_settings enable row level security;
create policy ps_read on platform_settings for select using (is_platform_admin());
create policy ps_write on platform_settings for all using (is_super()) with check (is_super());

create or replace function start_trial_if_ready(sid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update schools set status = 'trial',
         trial_ends_at = now() + make_interval(days => coalesce((select value::int from platform_settings where key = 'trial_days'), 30))
   where id = sid and status = 'pending' and approved_at is not null and setup_completed_at is not null;
end $$;

create function platform_team() returns table (user_id uuid, email text, role text) language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not is_super() then raise exception 'not allowed'; end if;
  return query select a.user_id, u.email::text, a.role from platform_admins a join auth.users u on u.id = a.user_id order by a.role, u.email;
end $$;
create function add_platform_admin(p_email text, p_role text) returns void language plpgsql security definer set search_path = public, auth as $$
declare uid uuid;
begin
  if not is_super() then raise exception 'not allowed'; end if;
  if p_role not in ('billing','support') then raise exception 'choose billing or support'; end if;
  select id into uid from auth.users where lower(email) = lower(trim(p_email));
  if uid is null then raise exception 'that person has no account yet'; end if;
  insert into platform_admins (user_id, role) values (uid, p_role) on conflict (user_id) do update set role = excluded.role where platform_admins.role <> 'super';
end $$;
create function remove_platform_admin(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_super() then raise exception 'not allowed'; end if;
  delete from platform_admins where user_id = p_user and role <> 'super';
end $$;

-- ---------- In-app notifications ----------
create table notifications (
  id uuid primary key default gen_random_uuid(),
  school_id uuid references schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null, body text, link text, dedupe_key text,
  created_at timestamptz not null default now(), read_at timestamptz
);
create unique index notifications_dedupe on notifications (user_id, dedupe_key) where read_at is null and dedupe_key is not null;
create index notifications_user on notifications (user_id, created_at desc);
alter table notifications enable row level security;
create policy notif_read on notifications for select using (user_id = auth.uid());
create policy notif_update on notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke update, delete, insert on notifications from authenticated;
grant update (read_at) on notifications to authenticated;

create function notify_users(sid uuid, uids uuid[], p_title text, p_body text, p_link text, p_key text) returns void language sql security definer set search_path = public as
$$ insert into notifications (school_id, user_id, title, body, link, dedupe_key)
   select sid, u, p_title, p_body, p_link, p_key from unnest(uids) as u where u is not null on conflict do nothing $$;

create function parent_users(stid uuid) returns uuid[] language sql stable security definer set search_path = public as
$$ select coalesce(array_agg(p.user_id), '{}') from student_parents sp join parents p on p.id = sp.parent_id where sp.student_id = stid and p.user_id is not null $$;
create function role_users(sid uuid, roles text[]) returns uuid[] language sql stable security definer set search_path = public as
$$ select coalesce(array_agg(m.user_id), '{}') from members m where m.school_id = sid and m.active and m.role = any (roles) $$;
revoke execute on function notify_users(uuid,uuid[],text,text,text,text), parent_users(uuid), role_users(uuid,text[]) from authenticated;

create function trg_payment_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  select full_name into nm from students where id = new.student_id;
  if tg_op = 'INSERT' and new.status = 'awaiting' then
    perform notify_users(new.school_id, role_users(new.school_id, array['bursar']), 'Proof of payment uploaded', nm || ', ₦' || new.amount, '/staff/bursar/awaiting-confirmation', 'proof:' || new.id);
  elsif (tg_op = 'INSERT' and new.status = 'confirmed') or (tg_op = 'UPDATE' and old.status = 'awaiting' and new.status = 'confirmed') then
    perform notify_users(new.school_id, parent_users(new.student_id), 'Payment confirmed', 'Payment of ₦' || new.amount || ' for ' || nm || ' was confirmed. Your receipt is ready.', '/parent/receipts', 'conf:' || new.id);
  elsif tg_op = 'UPDATE' and old.status = 'awaiting' and new.status = 'reversed' then
    perform notify_users(new.school_id, parent_users(new.student_id), 'Payment proof not accepted', coalesce(new.reverse_reason, 'Please contact the school.'), '/parent/fees', 'rej:' || new.id);
  end if;
  return new;
end $$;
create trigger payments_notify after insert or update on payments for each row execute function trg_payment_notify();

create function trg_scores_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare cn text;
begin
  select name into cn from classes where id = new.class_id;
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status <> 'submitted') then
    perform notify_users(new.school_id, role_users(new.school_id, array['principal']), 'Scores submitted', new.subject || ', ' || cn, '/staff/principal/result-approvals', 'sub:' || new.class_id || new.subject || new.session || new.term);
  elsif tg_op = 'UPDATE' and old.status = 'submitted' and new.status = 'draft' and new.review_note is not null then
    perform notify_users(new.school_id, (select coalesce(array_agg(t.user_id), '{}') from teacher_assignments t where t.class_id = new.class_id and (t.subject is null or lower(t.subject) = lower(new.subject))),
      'Scores sent back', new.subject || ', ' || cn || ': ' || new.review_note, '/staff/teacher/enter-scores', 'ret:' || new.class_id || new.subject || new.session || new.term);
  end if;
  return new;
end $$;
create trigger scores_notify after insert or update on scores for each row execute function trg_scores_notify();

create or replace function release_results(p_class uuid, p_session text, p_term int, p_flag boolean) returns void language plpgsql security definer set search_path = public as $$
declare c classes;
begin
  select * into c from classes where id = p_class;
  if c.id is null or not has_role(c.school_id, array['owner','principal']) then raise exception 'not allowed'; end if;
  if not school_writable(c.school_id) then raise exception 'this school is read-only'; end if;
  update scores set released = p_flag where class_id = p_class and session = p_session and term = p_term and status = 'approved';
  insert into audit_log (school_id, actor, action, detail) values (c.school_id, auth.uid(), case when p_flag then 'results:released' else 'results:withdrawn' end, jsonb_build_object('class', c.name, 'term', p_term));
  if p_flag then
    perform notify_users(c.school_id, (select coalesce(array_agg(p.user_id), '{}') from students s join student_parents sp on sp.student_id = s.id join parents p on p.id = sp.parent_id where s.class_id = p_class and p.user_id is not null),
      'Results released', 'The report card for ' || c.name || ' is ready.', '/parent/results', 'rel:' || p_class || p_session || p_term);
    perform notify_users(c.school_id, (select coalesce(array_agg(s.user_id), '{}') from students s where s.class_id = p_class and s.user_id is not null),
      'Results released', 'Your report card is ready.', '/student/results', 'rels:' || p_class || p_session || p_term);
  end if;
end $$;

create function trg_notice_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform notify_users(new.school_id, (select coalesce(array_agg(p.user_id), '{}') from parents p where p.school_id = new.school_id and p.user_id is not null
      and (new.class_id is null or exists (select 1 from student_parents sp join students s on s.id = sp.student_id where sp.parent_id = p.id and s.class_id = new.class_id))),
    new.title, left(new.body, 140), '/parent/notices', 'notice:' || new.id);
  perform notify_users(new.school_id, (select coalesce(array_agg(s.user_id), '{}') from students s where s.school_id = new.school_id and s.user_id is not null and (new.class_id is null or s.class_id = new.class_id)),
    new.title, left(new.body, 140), '/student/notices', 'notices:' || new.id);
  return new;
end $$;
create trigger notices_notify after insert on notices for each row execute function trg_notice_notify();

create function trg_absent_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  if new.status = 'absent' and (tg_op = 'INSERT' or old.status <> 'absent') then
    select full_name into nm from students where id = new.student_id;
    perform notify_users(new.school_id, parent_users(new.student_id), 'Absent today', nm || ' was marked absent on ' || to_char(new.day, 'DD Mon YYYY') || '.', '/parent/attendance', 'abs:' || new.student_id || new.day);
  end if;
  return new;
end $$;
create trigger attendance_notify after insert or update on attendance for each row execute function trg_absent_notify();

-- ---------- Announcements from the platform to school owners ----------
create table announcements (id uuid primary key default gen_random_uuid(), title text not null, body text not null, audience text not null, created_by uuid default auth.uid(), created_at timestamptz not null default now());
alter table announcements enable row level security;
create policy ann_read on announcements for select using (is_platform_admin());

create function announce(p_title text, p_body text, p_audience text) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not platform_role_in(array['super','support']) then raise exception 'not allowed'; end if;
  if coalesce(trim(p_title), '') = '' or coalesce(trim(p_body), '') = '' then raise exception 'write a title and a message'; end if;
  insert into announcements (title, body, audience) values (trim(p_title), trim(p_body), p_audience);
  with t as (select s.id, s.owner_id from schools s where s.status <> 'suspended' and (p_audience = 'all' or (p_audience = 'trial' and s.status = 'trial') or (p_audience = 'active' and s.status = 'active')))
  insert into notifications (school_id, user_id, title, body, link)
    select t.id, t.owner_id, trim(p_title), left(trim(p_body), 300), '/staff/owner/overview' from t;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- Support tickets ----------
create table tickets (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  created_by uuid default auth.uid(),
  subject text not null check (length(subject) between 3 and 120),
  status text not null default 'open' check (status in ('open','solved')),
  created_at timestamptz not null default now()
);
create table ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references tickets(id) on delete cascade,
  school_id uuid not null references schools(id) on delete cascade,
  author uuid default auth.uid(),
  from_platform boolean not null default false,
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
alter table tickets enable row level security;
alter table ticket_messages enable row level security;
create policy tickets_read on tickets for select using (has_role(school_id, array['owner']) or is_platform_admin());
create policy tickets_insert on tickets for insert with check (has_role(school_id, array['owner']) and created_by = auth.uid());
create policy tickets_update on tickets for update using (is_platform_admin()) with check (is_platform_admin());
create policy tmsg_read on ticket_messages for select using (has_role(school_id, array['owner']) or is_platform_admin());
create policy tmsg_insert on ticket_messages for insert with check (
  author = auth.uid() and ((from_platform = false and has_role(school_id, array['owner'])) or (from_platform = true and platform_role_in(array['super','support']))));

create function trg_ticket_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare owners uuid[];
begin
  if new.from_platform then
    perform notify_users(new.school_id, role_users(new.school_id, array['owner']), 'Support replied', left(new.body, 140), '/staff/owner/school-settings', 'tk:' || new.ticket_id || ':' || new.id);
  else
    perform notify_users(null, (select coalesce(array_agg(user_id), '{}') from platform_admins where role in ('super','support')), 'New support message', left(new.body, 140), '/admin/support-tickets', 'tk:' || new.ticket_id);
  end if;
  return new;
end $$;
create trigger ticket_msg_notify after insert on ticket_messages for each row execute function trg_ticket_notify();

-- ---------- Attendance on the report card ----------
create or replace function report_card(p_student uuid, p_session text, p_term int) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare st students; sc schools; cls classes; staff boolean; subj jsonb; pos bigint; n bigint; comm report_comments; att jsonb;
begin
  select * into st from students where id = p_student;
  if st.id is null then raise exception 'not allowed'; end if;
  staff := has_role(st.school_id, array['owner','principal']);
  if not (staff or is_parent_of(p_student) or is_student(p_student)) then raise exception 'not allowed'; end if;
  select * into sc from schools where id = st.school_id;
  select * into cls from classes where id = st.class_id;
  if not staff then
    if not exists (select 1 from scores where student_id = p_student and session = p_session and term = p_term and status = 'approved' and released) then
      return jsonb_build_object('state', 'not_released');
    end if;
    if sc.hold_results_for_fees and student_balance(p_student, p_session, p_term) > 0 then
      return jsonb_build_object('state', 'held');
    end if;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('subject', subject, 'ca', ca, 'exam', exam) order by subject), '[]'::jsonb) into subj
    from scores where student_id = p_student and session = p_session and term = p_term and status = 'approved';
  with totals as (select student_id, sum(ca + exam) as t from scores where class_id = st.class_id and session = p_session and term = p_term and status = 'approved' group by student_id),
       ranked as (select student_id, rank() over (order by t desc) as r from totals)
  select r, (select count(*) from totals) into pos, n from ranked where student_id = p_student;
  select * into comm from report_comments where student_id = p_student and session = p_session and term = p_term;
  select jsonb_build_object('present', count(*) filter (where status = 'present'), 'late', count(*) filter (where status = 'late'), 'absent', count(*) filter (where status = 'absent')) into att
    from attendance where student_id = p_student and (sc.term_starts is null or day >= sc.term_starts) and (sc.term_ends is null or day <= sc.term_ends);
  return jsonb_build_object('state', 'ok',
    'school', jsonb_build_object('name', sc.name, 'motto', sc.motto, 'logo_url', sc.logo_url),
    'student', jsonb_build_object('name', st.full_name, 'admission_no', st.admission_no, 'class', cls.name),
    'session', p_session, 'term', p_term, 'grading', sc.grading, 'subjects', subj,
    'position', pos, 'class_size', n, 'attendance', att, 'teacher_comment', comm.teacher_comment, 'principal_comment', comm.principal_comment);
end $$;

grant execute on function platform_team(), add_platform_admin(text,text), remove_platform_admin(uuid), announce(text,text,text) to authenticated;
revoke execute on function trg_payment_notify(), trg_scores_notify(), trg_notice_notify(), trg_absent_notify(), trg_ticket_notify() from authenticated;
