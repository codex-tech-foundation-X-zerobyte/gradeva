-- Security hardening from the pre-launch audit. Every change here has a scenario in supabase/tests (95_hardening.sql, tenant_integrity.sql).
--  1  A row can only point at a row of its own school (a school owner could link their own parent login to another school's pupil).
--  2  Payment-proof uploads: only into the pupil's own school folder, only while the school is writable, and with a cap per pupil.
--  3  Registering a school: reserved and brand-like links refused, a limit per account, no registering from demo, parent or pupil logins.
--  4  Entrance exam: 8-digit PINs for new PINs, and the lockout can no longer be raced with parallel guesses.
--  5  AI: credit is reserved before the call and settled after, so parallel requests cannot spend past the balance.
--  6  Online payments: the "never above the balance" check and the insert happen together under a lock.
--  8  Nobody can pre-register a parent's or pupil's login address (they are predictable) through the public sign-up.
--  7  Admissions: a per-school hourly cap; the form is reached only through the submit-application function (which checks the CAPTCHA).

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Same-school guard on every link between two school-scoped tables
-- ---------------------------------------------------------------------------------------------------------------------
create function enforce_same_school() returns trigger language plpgsql security definer set search_path = public as $$
declare v uuid; ok boolean;
begin
  -- TG_ARGV: [0] column on this table, [1] table it points at, [2] that table's key column
  v := nullif(to_jsonb(new) ->> tg_argv[0], '')::uuid;
  if v is null then return new; end if;
  execute format('select exists (select 1 from public.%I where %I = $1 and school_id = $2)', tg_argv[1], tg_argv[2]) into ok using v, new.school_id;
  if not ok then raise exception 'that % does not belong to this school', replace(tg_argv[1], '_', ' '); end if;
  return new;
end $$;
revoke all on function enforce_same_school() from public, anon, authenticated;

do $$
declare r record;
begin
  for r in select * from (values
    ('applications','student_id','students','id'), ('attendance','class_id','classes','id'), ('attendance','student_id','students','id'),
    ('cbt_attempts','candidate_id','entrance_candidates','id'), ('cbt_attempts','exam_id','cbt_exams','id'), ('cbt_attempts','student_id','students','id'),
    ('cbt_exams','class_id','classes','id'), ('cbt_questions','exam_id','cbt_exams','id'),
    ('entrance_candidates','application_id','applications','id'), ('entrance_candidates','exam_id','cbt_exams','id'),
    ('fee_adjustments','student_id','students','id'), ('homework','class_id','classes','id'), ('invoice_snapshots','student_id','students','id'),
    ('lesson_plans','class_id','classes','id'), ('message_log','student_id','students','id'), ('notices','class_id','classes','id'),
    ('payments','student_id','students','id'), ('pupil_documents','student_id','students','id'),
    ('report_comments','student_id','students','id'), ('report_ratings','student_id','students','id'),
    ('score_corrections','score_id','scores','id'), ('scores','class_id','classes','id'), ('scores','student_id','students','id'),
    ('student_parents','parent_id','parents','id'), ('student_parents','student_id','students','id'),
    ('students','class_id','classes','id'), ('teacher_assignments','class_id','classes','id'),
    ('ticket_messages','ticket_id','tickets','id'), ('timetable_slots','class_id','classes','id')
  ) as t(tbl, col, ref, refcol)
  loop
    execute format('create trigger %I before insert or update of %I, school_id on public.%I for each row execute function enforce_same_school(%L, %L, %L)',
      left('ss_' || r.tbl || '_' || r.col, 63), r.col, r.tbl, r.col, r.ref, r.refcol);
  end loop;
end $$;

-- Rows that were already inconsistent are not changed, but they are reported so they can be looked at.
do $$
declare r record; n bigint; total bigint := 0;
begin
  for r in select tgrelid::regclass::text as tbl, (regexp_match(pg_get_triggerdef(oid), 'enforce_same_school\(''([^'']+)'', ''([^'']+)'', ''([^'']+)''\)'))[1:3] as a
             from pg_trigger where tgname like 'ss\_%' and not tgisinternal
  loop
    execute format('select count(*) from %s t where t.%I is not null and not exists (select 1 from public.%I x where x.%I = t.%I and x.school_id = t.school_id)', r.tbl, r.a[1], r.a[2], r.a[3], r.a[1]) into n;
    if n > 0 then raise warning 'tenant check: % rows in % point at another school (column %)', n, r.tbl, r.a[1]; total := total + n; end if;
  end loop;
  if total = 0 then raise notice 'tenant check: all existing rows are consistent'; end if;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. Payment proofs: only into the pupil's own school folder, only while the school is writable, and not without limit
-- ---------------------------------------------------------------------------------------------------------------------
drop policy proofs_insert on storage.objects;
create policy proofs_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'payment-proofs'
  and array_length(storage.foldername(name), 1) = 2
  and is_parent_of(((storage.foldername(name))[2])::uuid)
  and exists (select 1 from students s where s.id = ((storage.foldername(name))[2])::uuid and s.school_id = ((storage.foldername(name))[1])::uuid)
  and school_writable(((storage.foldername(name))[1])::uuid)
  and (select count(*) from storage.objects o where o.bucket_id = 'payment-proofs'
         and (storage.foldername(o.name))[1] = (storage.foldername(name))[1] and (storage.foldername(o.name))[2] = (storage.foldername(name))[2]) < 60
);

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Registering a school
-- ---------------------------------------------------------------------------------------------------------------------
-- Keep this list in step with RESERVED in src/lib/tenant.ts (a test compares them).
create or replace function slug_available(p_slug text) returns boolean language sql stable security definer set search_path = public as
$$ select p_slug ~ '^[a-z0-9][a-z0-9-]{2,29}$'
     and p_slug !~ '--'
     and p_slug not in ('www','app','admin','api','mail','support','login','logout','signin','signup','register','staff','parent','parents','student','students',
       'exam','apply','find','legal','billing','pay','payment','payments','paystack','secure','security','status','help','docs','blog','static','assets','cdn','files',
       'storage','auth','oauth','dashboard','portal','owner','super','root','system','test','staging','dev','beta','ftp','smtp','imap','pop','ns1','ns2','webmail',
       'email','noreply','supabase','vercel','official','demo','sandbox')
     and p_slug !~ '(gradeva|sephry)'
     and not exists (select 1 from schools where slug = p_slug) $$;

create or replace function register_school(p_name text, p_slug text, p_type text, p_state text) returns uuid language plpgsql security definer set search_path = public, auth as $$
declare sid uuid; nm text;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  select raw_user_meta_data ->> 'full_name' into nm from auth.users where id = auth.uid();
  select id into sid from schools where slug = p_slug and owner_id = auth.uid();
  if sid is not null then
    insert into members (school_id, user_id, role, full_name) values (sid, auth.uid(), 'owner', nm) on conflict do nothing;
    return sid;
  end if;
  -- public demo logins, parent logins and pupil logins are not school owners
  if exists (select 1 from members m join schools s on s.id = m.school_id where m.user_id = auth.uid() and s.is_demo)
     or exists (select 1 from parents where user_id = auth.uid()) or exists (select 1 from students where user_id = auth.uid()) then
    raise exception 'this login cannot register a school'; end if;
  if (select count(*) from schools where owner_id = auth.uid()) >= 3
     or (select count(*) from schools where owner_id = auth.uid() and approved_at is null) >= 2 then
    raise exception 'you have reached the limit of schools for one account. Please contact support'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 or length(p_name) > 100 or length(coalesce(p_state, '')) > 40 then raise exception 'check the school name and state'; end if;
  if not slug_available(p_slug) then raise exception 'that school link is not available'; end if;
  insert into schools (name, slug, type, state, owner_id) values (trim(p_name), p_slug, p_type, trim(p_state), auth.uid())
    returning id into sid;
  insert into members (school_id, user_id, role, full_name) values (sid, auth.uid(), 'owner', nm);
  return sid;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. Entrance exam: 8-digit PINs and a lockout that parallel guesses cannot get around
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function entrance_pin() returns text language sql set search_path = public, extensions as
$$ select lpad((('x' || encode(gen_random_bytes(5), 'hex'))::bit(40)::bigint % 100000000)::text, 8, '0') $$;

create or replace function entrance_login(p_slug text, p_exam_no text, p_pin text) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare s schools; c entrance_candidates; tok text; st jsonb;
begin
  select * into s from schools where slug = lower(trim(coalesce(p_slug, '')));
  if s.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  -- for update: guesses for one candidate wait for each other, so the lockout counts every one of them
  select * into c from entrance_candidates where school_id = s.id and upper(exam_no) = upper(trim(coalesce(p_exam_no, ''))) for update;
  if c.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  if c.locked_until is not null and c.locked_until > now() then return jsonb_build_object('ok', false, 'reason', 'locked', 'seconds', ceil(extract(epoch from c.locked_until - now()))::int); end if;
  if crypt(coalesce(p_pin, ''), c.pin_hash) <> c.pin_hash then
    update entrance_candidates set failed = case when failed + 1 >= 5 then 0 else failed + 1 end, locked_until = case when failed + 1 >= 5 then now() + interval '10 minutes' else locked_until end where id = c.id;
    return jsonb_build_object('ok', false, 'reason', 'wrong');
  end if;
  if not school_writable(s.id) then return jsonb_build_object('ok', false, 'reason', 'readonly'); end if;
  update entrance_candidates set failed = 0, locked_until = null where id = c.id;
  delete from entrance_sessions where expires_at < now();
  tok := encode(gen_random_bytes(24), 'hex');
  insert into entrance_sessions (token_hash, candidate_id, expires_at) values (digest(tok, 'sha256'), c.id, now() + interval '8 hours');
  st := entrance_state(c.id);
  return jsonb_build_object('ok', true, 'token', tok, 'name', (select child_name from applications where id = c.application_id), 'exam_no', c.exam_no) || jsonb_build_object('exam', st);
end $$;
grant execute on function entrance_login(text, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 5. AI: reserve the credit before the call, settle after. Parallel requests all see each other's reservations.
-- ---------------------------------------------------------------------------------------------------------------------
alter table ai_usage add column status text not null default 'done' check (status in ('reserved', 'done'));

create or replace function ai_credit_kobo(p_school uuid) returns bigint language sql stable security definer set search_path = public as $$
  with s as (select sc.current_session as ses, sc.current_term as trm, coalesce(p.ai_credit_naira, 0)::bigint * 100 as plan_k
               from schools sc left join plans p on p.id = sc.plan_id where sc.id = p_school),
  per_term as (select u.session, u.term, sum(u.cost_kobo) as used from ai_usage u
                where u.school_id = p_school and (u.status = 'done' or u.created_at > now() - interval '10 minutes') group by u.session, u.term),
  packs as (select coalesce(sum(delta), 0)::bigint * 100 as k from credit_ledger where school_id = p_school and kind = 'ai')
  select greatest(0, (select plan_k from s) - coalesce((select used from per_term t, s where t.session is not distinct from s.ses and t.term is not distinct from s.trm), 0))
       + greatest(0, (select k from packs) - coalesce((select sum(greatest(0, t.used - (select plan_k from s))) from per_term t), 0))
$$;

create function ai_reserve(p_school uuid, p_user uuid, p_feature text, p_worst_kobo bigint, p_per_minute int) returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid; ses text; trm int;
begin
  select s.current_session, s.current_term into ses, trm from schools s where s.id = p_school for update;   -- one request at a time per school
  if not found then raise exception 'school not found'; end if;
  if (select count(*) from ai_usage where user_id = p_user and created_at > now() - interval '1 minute') >= p_per_minute then raise exception 'rate_limited'; end if;
  if ai_credit_kobo(p_school) < p_worst_kobo then raise exception 'no_credit'; end if;
  insert into ai_usage (school_id, user_id, feature, session, term, cost_kobo, status) values (p_school, p_user, p_feature, ses, trm, greatest(0, p_worst_kobo), 'reserved') returning ai_usage.id into rid;
  return rid;
end $$;

create function ai_settle(p_id uuid, p_in int, p_out int, p_cost bigint) returns void language sql security definer set search_path = public as
$$ update ai_usage set tokens_in = greatest(0, p_in), tokens_out = greatest(0, p_out), cost_kobo = greatest(0, p_cost), status = 'done' where id = p_id and status = 'reserved' $$;

create function ai_release(p_id uuid) returns void language sql security definer set search_path = public as
$$ delete from ai_usage where id = p_id and status = 'reserved' $$;

revoke all on function ai_reserve(uuid, uuid, text, bigint, int), ai_settle(uuid, int, int, bigint), ai_release(uuid) from public, anon, authenticated;
grant execute on function ai_reserve(uuid, uuid, text, bigint, int), ai_settle(uuid, int, int, bigint), ai_release(uuid) to service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- 6. Start an online payment: check against the balance and insert under one lock (two taps at once cannot both fit)
-- ---------------------------------------------------------------------------------------------------------------------
create function reserve_online_payment(p_student uuid, p_amount int, p_reference text, p_user uuid) returns void language plpgsql security definer set search_path = public as $$
declare st students; sc schools; owed numeric; pend numeric;
begin
  select * into st from students where id = p_student;
  if st.id is null then raise exception 'child not found'; end if;
  perform pg_advisory_xact_lock(hashtext('online-payment:' || p_student::text));
  select * into sc from schools where id = st.school_id;
  owed := student_balance(p_student, sc.current_session, sc.current_term);
  select coalesce(sum(amount), 0) into pend from payments
   where student_id = p_student and method = 'paystack' and status = 'awaiting' and session = sc.current_session and term = sc.current_term and created_at >= now() - interval '30 minutes';
  if p_amount < 100 or p_amount > 10000000 or p_amount > owed - pend then raise exception 'over_balance'; end if;
  insert into payments (school_id, student_id, amount, method, status, reference, session, term, created_by)
    values (st.school_id, p_student, p_amount, 'paystack', 'awaiting', p_reference, sc.current_session, sc.current_term, p_user);
end $$;
revoke all on function reserve_online_payment(uuid, int, text, uuid) from public, anon, authenticated;
grant execute on function reserve_online_payment(uuid, int, text, uuid) to service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- 7. Admissions: an hourly cap per school, and the form goes through the submit-application function (CAPTCHA) instead of straight to the database
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function submit_application(p_slug text, p_child text, p_dob date, p_class text, p_parent text, p_phone text, p_note text) returns uuid language plpgsql security definer set search_path = public as $$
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
  if (select count(*) from applications where school_id = sc.id and created_at > now() - interval '1 hour') >= 40 then
    raise exception 'The school has had a lot of applications in the last hour. Please try again a little later.'; end if;
  if (select count(*) from applications where school_id = sc.id and status = 'new') >= 200 then
    raise exception 'The school has many applications waiting. Please contact the school directly.'; end if;
  insert into applications (school_id, child_name, date_of_birth, class_wanted, parent_name, parent_phone, note)
    values (sc.id, trim(p_child), p_dob, trim(p_class), trim(p_parent), ph, nullif(trim(p_note), '')) returning id into app;
  perform notify_users(sc.id, role_users(sc.id, array['owner','registrar']), 'New admission application', left(trim(p_child), 60) || ' applied for ' || left(trim(p_class), 40), '/staff', 'application:' || app);
  return app;
end $$;
revoke execute on function submit_application(text, text, date, text, text, text, text) from public, anon, authenticated;
grant execute on function submit_application(text, text, date, text, text, text, text) to service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- 8. Login addresses on the login domain (parents' phone numbers, pupils' admission numbers) are predictable. With public sign-up open,
--    anyone could register one first and stop the school creating the real login. Only the create-login function (which sets
--    app_metadata.gradeva_login, something a visitor cannot set) may create them. Set the domain once:
--      update platform_settings set value = 'login.yourdomain.com' where key = 'login_domain';
-- ---------------------------------------------------------------------------------------------------------------------
insert into platform_settings (key, value) values ('login_domain', '') on conflict (key) do nothing;

create function block_login_domain_signups() returns trigger language plpgsql security definer set search_path = public as $$
declare d text;
begin
  select lower(trim(value)) into d from platform_settings where key = 'login_domain';
  if d is not null and d <> '' and lower(new.email) like '%@' || d
     and coalesce(to_jsonb(new) -> 'raw_app_meta_data' ->> 'gradeva_login', '') <> 'true' then
    raise exception 'that address is reserved for school logins';
  end if;
  return new;
end $$;
revoke all on function block_login_domain_signups() from public, anon, authenticated;
create trigger block_login_domain before insert on auth.users for each row execute function block_login_domain_signups();
