-- Entrance exams. The school sets an exam (same questions, clock and saving as class CBT) and gives each candidate an exam number and a PIN.
-- A candidate is an admissions application plus an exam number. Candidates get NO account: number and PIN open a short session for that one exam.
-- PINs are stored scrambled. Five wrong PINs lock that number for 10 minutes.

-- PIN scrambling and session tokens use pgcrypto (Supabase has it; this makes sure it is on)
create extension if not exists pgcrypto with schema extensions;

alter table cbt_exams alter column class_id drop not null;
alter table cbt_exams add column kind text not null default 'class' check (kind in ('class','entrance'));
alter table cbt_exams add column class_label text check (length(trim(class_label)) between 1 and 40);
alter table cbt_exams add column pass_mark int not null default 50 check (pass_mark between 1 and 100);
alter table cbt_exams add column instructions text check (length(instructions) <= 500);
alter table cbt_exams add column number_prefix text check (number_prefix ~ '^[A-Za-z0-9/-]{2,30}$');
alter table cbt_exams add constraint cbt_exams_kind_ok check ((kind = 'class' and class_id is not null) or (kind = 'entrance' and class_id is null and class_label is not null and number_prefix is not null));
grant update (class_label, pass_mark, instructions) on cbt_exams to authenticated;

-- Who manages: a class exam as before; an entrance exam (no class) is managed by the proprietor, principal and registrar.
create or replace function cbt_can_manage(p_school uuid, p_class uuid, p_subject text) returns boolean language sql stable security definer set search_path = public as $$
  select case when p_class is null then has_role(p_school, array['owner','principal','registrar'])
              else has_role(p_school, array['owner','principal']) or (has_role(p_school, array['teacher']) and teaches_subject(p_school, p_class, p_subject)) end $$;
drop policy cbt_exams_insert on cbt_exams;
create policy cbt_exams_insert on cbt_exams for insert with check (cbt_can_manage(school_id, class_id, subject) and school_writable(school_id) and state = 'draft' and module_on(school_id, case when kind = 'entrance' then 'entrance' else 'cbt' end));
create or replace function cbt_exams_before() returns trigger language plpgsql as $$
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
    if new.class_id is not null and not exists (select 1 from classes where id = new.class_id and school_id = new.school_id) then raise exception 'class not in this school'; end if;
  end if;
  return new;
end $$;

create table entrance_candidates (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  exam_id uuid not null references cbt_exams(id) on delete cascade,
  application_id uuid not null references applications(id) on delete cascade,
  exam_no text not null check (exam_no ~ '^[A-Za-z0-9/-]{3,50}$'),
  pin_hash text not null,
  failed int not null default 0, locked_until timestamptz,
  created_at timestamptz not null default now(),
  unique (exam_id, application_id), unique (exam_id, exam_no)
);
create unique index entrance_candidates_no on entrance_candidates (school_id, upper(exam_no));
alter table entrance_candidates enable row level security;
revoke all on entrance_candidates from anon, authenticated;
grant select (id, school_id, exam_id, application_id, exam_no, created_at) on entrance_candidates to authenticated; -- never pin_hash
create policy entrance_cand_read on entrance_candidates for select using (has_role(school_id, array['owner','principal','registrar']));

create table entrance_sessions (
  token_hash bytea primary key, candidate_id uuid not null references entrance_candidates(id) on delete cascade,
  expires_at timestamptz not null
);
alter table entrance_sessions enable row level security; revoke all on entrance_sessions from anon, authenticated;

alter table cbt_attempts alter column student_id drop not null;
alter table cbt_attempts add column candidate_id uuid references entrance_candidates(id) on delete cascade;
alter table cbt_attempts add constraint cbt_attempts_who check ((student_id is null) <> (candidate_id is null));
create unique index cbt_attempts_candidate on cbt_attempts (exam_id, candidate_id) where candidate_id is not null;

alter table school_modules drop constraint school_modules_module_check;
alter table school_modules add constraint school_modules_module_check check (module in ('admissions','timetable','homework','staff_attendance','birthdays','staff_leave','lesson_plans','cbt','ai','entrance'));

-- ---------- manager actions ----------
create function entrance_pin() returns text language sql volatile set search_path = public, extensions as
$$ select lpad((('x' || encode(gen_random_bytes(4), 'hex'))::bit(32)::bigint % 1000000)::text, 6, '0') $$;
revoke all on function entrance_pin() from public, anon, authenticated;

-- Adds candidates. Each row is {"application_id": "..."} for an applicant already in Admissions, or {"name","parent_name","parent_phone"(234...),"date_of_birth"?,"previous_school"?}
-- for a new one (which also becomes an applicant). Returns every new exam number with its PIN: the only time a PIN can be seen.
create function entrance_add_candidates(p_exam uuid, p_rows jsonb) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare e cbt_exams; r jsonb; app applications; cand entrance_candidates; seq int; pin text; added jsonb := '[]'; skipped jsonb := '[]'; nm text; ph text; dob date; note text;
begin
  e := cbt_load(p_exam);
  if e.kind <> 'entrance' then raise exception 'this is not an entrance exam'; end if;
  if e.state = 'finished' then raise exception 'the exam is finished'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'there is nobody to add'; end if;
  if jsonb_array_length(p_rows) > 300 then raise exception 'add up to 300 candidates at a time'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    app := null;
    if r ? 'application_id' then
      select * into app from applications where id = (r ->> 'application_id')::uuid and school_id = e.school_id;
      if app.id is null then skipped := skipped || jsonb_build_object('name', coalesce(r ->> 'name', '?'), 'reason', 'not found'); continue; end if;
      if app.status in ('admitted','declined') then skipped := skipped || jsonb_build_object('name', app.child_name, 'reason', 'already ' || app.status); continue; end if;
    else
      nm := trim(coalesce(r ->> 'name', '')); ph := trim(coalesce(r ->> 'parent_phone', ''));
      if length(nm) < 2 or length(nm) > 100 then skipped := skipped || jsonb_build_object('name', nm, 'reason', 'the name is missing'); continue; end if;
      if length(trim(coalesce(r ->> 'parent_name', ''))) < 2 then skipped := skipped || jsonb_build_object('name', nm, 'reason', 'the parent name is missing'); continue; end if;
      if ph !~ '^234[0-9]{10}$' then skipped := skipped || jsonb_build_object('name', nm, 'reason', 'the parent phone number is not valid'); continue; end if;
      if exists (select 1 from entrance_candidates c join applications a on a.id = c.application_id where c.exam_id = e.id and lower(a.child_name) = lower(nm) and a.parent_phone = ph) then
        skipped := skipped || jsonb_build_object('name', nm, 'reason', 'already a candidate'); continue; end if;
      dob := null; begin dob := nullif(r ->> 'date_of_birth', '')::date; exception when others then dob := null; end;
      if dob is not null and (dob < date '1990-01-01' or dob > current_date) then dob := null; end if;
      note := 'Entrance exam candidate' || case when length(trim(coalesce(r ->> 'previous_school', ''))) > 0 then '. Previous school: ' || left(trim(r ->> 'previous_school'), 120) else '' end;
      insert into applications (school_id, child_name, date_of_birth, class_wanted, parent_name, parent_phone, note, status)
        values (e.school_id, nm, dob, e.class_label, left(trim(r ->> 'parent_name'), 100), ph, left(note, 500), 'new') returning * into app;
    end if;
    if exists (select 1 from entrance_candidates where exam_id = e.id and application_id = app.id) then
      skipped := skipped || jsonb_build_object('name', app.child_name, 'reason', 'already a candidate'); continue; end if;
    select coalesce(max(substring(exam_no from '[0-9]+$')::int), 0) + 1 into seq from entrance_candidates where school_id = e.school_id and upper(exam_no) like upper(e.number_prefix) || '/%';
    pin := entrance_pin();
    insert into entrance_candidates (school_id, exam_id, application_id, exam_no, pin_hash) values (e.school_id, e.id, app.id, e.number_prefix || '/' || lpad(seq::text, 3, '0'), crypt(pin, gen_salt('bf', 8))) returning * into cand;
    added := added || jsonb_build_object('id', cand.id, 'exam_no', cand.exam_no, 'name', app.child_name, 'parent_phone', app.parent_phone, 'pin', pin);
  end loop;
  return jsonb_build_object('added', added, 'skipped', skipped);
end $$;

create function entrance_reset_pin(p_candidate uuid) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare c entrance_candidates; e cbt_exams; pin text;
begin
  select * into c from entrance_candidates where id = p_candidate;
  if c.id is null then raise exception 'not allowed'; end if;
  e := cbt_load(c.exam_id);
  if e.state = 'finished' then raise exception 'the exam is finished'; end if;
  pin := entrance_pin();
  update entrance_candidates set pin_hash = crypt(pin, gen_salt('bf', 8)), failed = 0, locked_until = null where id = c.id;
  delete from entrance_sessions where candidate_id = c.id;
  return jsonb_build_object('exam_no', c.exam_no, 'pin', pin);
end $$;

create function entrance_remove_candidate(p_candidate uuid) returns void language plpgsql security definer set search_path = public as $$
declare c entrance_candidates; e cbt_exams;
begin
  select * into c from entrance_candidates where id = p_candidate;
  if c.id is null then raise exception 'not allowed'; end if;
  e := cbt_load(c.exam_id);
  if exists (select 1 from cbt_attempts where candidate_id = c.id) then raise exception 'this candidate has already started the exam'; end if;
  delete from entrance_candidates where id = c.id;
end $$;

create function entrance_monitor(p_exam uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare e cbt_exams;
begin
  select * into e from cbt_exams where id = p_exam and kind = 'entrance';
  if e.id is null or not cbt_can_manage(e.school_id, e.class_id, e.subject) then raise exception 'not allowed'; end if;
  return jsonb_build_object('state', e.state, 'code', e.code, 'seconds_left', case when e.state = 'live' then greatest(0, extract(epoch from cbt_ends_at(e) - now()))::int end,
    'questions', (select count(*) from cbt_questions where exam_id = e.id),
    'pupils', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', a.child_name, 'exam_no', c.exam_no,
        'state', case when t.id is null then 'not_signed_in' when t.submitted_at is not null then 'submitted' when t.last_seen < now() - interval '45 seconds' then 'disconnected' else 'writing' end,
        'answered', coalesce((select count(*) from jsonb_object_keys(t.answers)), 0)) order by c.exam_no)
      from entrance_candidates c join applications a on a.id = c.application_id left join cbt_attempts t on t.exam_id = e.id and t.candidate_id = c.id where c.exam_id = e.id), '[]'::jsonb));
end $$;

create function entrance_results(p_exam uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare e cbt_exams;
begin
  select * into e from cbt_exams where id = p_exam and kind = 'entrance';
  if e.id is null or not cbt_can_manage(e.school_id, e.class_id, e.subject) then raise exception 'not allowed'; end if;
  if e.state <> 'finished' then raise exception 'results appear when the exam is finished'; end if;
  return jsonb_build_object('pass_mark', e.pass_mark, 'class_label', e.class_label, 'title', e.title,
    'rows', coalesce((select jsonb_agg(x order by (x ->> 'pct')::numeric desc nulls last, x ->> 'name') from (
        select jsonb_build_object('candidate_id', c.id, 'application_id', a.id, 'name', a.child_name, 'exam_no', c.exam_no, 'parent_name', a.parent_name, 'parent_phone', a.parent_phone, 'app_status', a.status, 'student_id', a.student_id,
          'score', t.score, 'max', t.max_score, 'pct', case when coalesce(t.max_score, 0) > 0 then round(t.score::numeric * 100 / t.max_score, 1) end, 'late', coalesce(t.late, false), 'auto', coalesce(t.auto, false), 'sat', t.id is not null) as x
        from entrance_candidates c join applications a on a.id = c.application_id left join cbt_attempts t on t.exam_id = e.id and t.candidate_id = c.id where c.exam_id = e.id) s), '[]'::jsonb),
    'questions', coalesce((select jsonb_agg(jsonb_build_object('position', q.position, 'body', q.body,
        'correct', (select count(*) from cbt_attempts a where a.exam_id = e.id and (a.answers ->> q.id::text) ~ '^[0-3]$' and (a.answers ->> q.id::text)::int = q.answer),
        'sat', (select count(*) from cbt_attempts a where a.exam_id = e.id)) order by q.position) from cbt_questions q where q.exam_id = e.id), '[]'::jsonb));
end $$;
grant execute on function entrance_add_candidates(uuid, jsonb), entrance_reset_pin(uuid), entrance_remove_candidate(uuid), entrance_monitor(uuid), entrance_results(uuid) to authenticated;

-- ---------- candidate side: number and PIN, then a token. Nothing else is needed and nothing is stored in an account. ----------
create function entrance_state(p_cand uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare c entrance_candidates; e cbt_exams; a cbt_attempts;
begin
  select * into c from entrance_candidates where id = p_cand; select * into e from cbt_exams where id = c.exam_id;
  if e.state = 'draft' then return jsonb_build_object('state', 'closed', 'title', e.title); end if;
  if e.state = 'ready' then return jsonb_build_object('state', 'waiting', 'title', e.title, 'instructions', e.instructions); end if;
  if e.state = 'finished' or now() > cbt_ends_at(e) then
    select * into a from cbt_attempts where exam_id = e.id and candidate_id = c.id;
    return jsonb_build_object('state', 'ended', 'title', e.title, 'submitted', a.submitted_at is not null);
  end if;
  insert into cbt_attempts (exam_id, school_id, candidate_id) values (e.id, e.school_id, c.id) on conflict (exam_id, candidate_id) where candidate_id is not null do nothing;
  select * into a from cbt_attempts where exam_id = e.id and candidate_id = c.id;
  if a.submitted_at is not null then return jsonb_build_object('state', 'ended', 'title', e.title, 'submitted', true); end if;
  update cbt_attempts set last_seen = now() where id = a.id;
  return jsonb_build_object('state', 'live', 'exam_id', e.id, 'title', e.title, 'subject', 'Entrance exam', 'shuffle', e.shuffle, 'seed', a.id, 'instructions', e.instructions,
    'seconds_left', greatest(0, extract(epoch from cbt_ends_at(e) - now()))::int, 'answers', a.answers,
    'questions', (select jsonb_agg(jsonb_build_object('id', q.id, 'position', q.position, 'body', q.body, 'options', q.options, 'marks', q.marks) order by q.position) from cbt_questions q where q.exam_id = e.id));
end $$;
revoke all on function entrance_state(uuid) from public, anon, authenticated;

create function entrance_login(p_slug text, p_exam_no text, p_pin text) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare s schools; c entrance_candidates; tok text; st jsonb;
begin
  select * into s from schools where slug = lower(trim(coalesce(p_slug, '')));
  if s.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  select * into c from entrance_candidates where school_id = s.id and upper(exam_no) = upper(trim(coalesce(p_exam_no, '')));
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

create function entrance_resolve(p_token text) returns entrance_candidates language plpgsql stable security definer set search_path = public, extensions as $$
declare c entrance_candidates;
begin
  select ec.* into c from entrance_sessions s join entrance_candidates ec on ec.id = s.candidate_id where s.token_hash = digest(coalesce(p_token, ''), 'sha256') and s.expires_at > now();
  return c;
end $$;
revoke all on function entrance_resolve(text) from public, anon, authenticated;

create function entrance_join(p_token text) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare c entrance_candidates;
begin
  c := entrance_resolve(p_token);
  if c.id is null then return jsonb_build_object('state', 'signed_out'); end if;
  if not school_writable(c.school_id) then return jsonb_build_object('state', 'closed'); end if;
  return entrance_state(c.id);
end $$;

create function entrance_save(p_token text, p_answers jsonb) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare c entrance_candidates; e cbt_exams; a cbt_attempts;
begin
  c := entrance_resolve(p_token);
  if c.id is null then return jsonb_build_object('state', 'signed_out'); end if;
  select * into e from cbt_exams where id = c.exam_id; select * into a from cbt_attempts where exam_id = e.id and candidate_id = c.id for update;
  if a.id is null then raise exception 'not allowed'; end if;
  if a.submitted_at is not null then return jsonb_build_object('state', 'ended', 'submitted', true); end if;
  if e.state <> 'live' or now() > cbt_ends_at(e) + interval '30 seconds' then return jsonb_build_object('state', 'ended', 'submitted', false); end if;
  update cbt_attempts set answers = answers || cbt_clean(e.id, p_answers), last_seen = now() where id = a.id;
  return jsonb_build_object('state', 'live', 'seconds_left', greatest(0, extract(epoch from cbt_ends_at(e) - now()))::int);
end $$;

create function entrance_submit(p_token text, p_answers jsonb) returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare c entrance_candidates; e cbt_exams; a cbt_attempts; s int[]; is_late boolean;
begin
  c := entrance_resolve(p_token);
  if c.id is null then return jsonb_build_object('state', 'signed_out'); end if;
  select * into e from cbt_exams where id = c.exam_id; select * into a from cbt_attempts where exam_id = e.id and candidate_id = c.id for update;
  if a.id is null then raise exception 'not allowed'; end if;
  if a.submitted_at is not null and not a.auto then return jsonb_build_object('state', 'ended', 'submitted', true, 'already', true); end if;
  is_late := e.state = 'finished' or now() > cbt_ends_at(e) + interval '30 seconds';
  if is_late and (e.finished_at is null and now() > cbt_ends_at(e) + interval '10 minutes' or e.finished_at is not null and now() > e.finished_at + interval '10 minutes') then
    return jsonb_build_object('state', 'ended', 'submitted', a.submitted_at is not null);
  end if;
  s := cbt_score(e.id, a.answers || cbt_clean(e.id, p_answers));
  update cbt_attempts set answers = answers || cbt_clean(e.id, p_answers), submitted_at = coalesce(submitted_at, now()), auto = false, late = is_late, score = s[1], max_score = s[2], last_seen = now() where id = a.id;
  return jsonb_build_object('state', 'ended', 'submitted', true);
end $$;
grant execute on function entrance_login(text, text, text), entrance_join(text), entrance_save(text, jsonb), entrance_submit(text, jsonb) to anon, authenticated;

-- For a pupil: which exams for my class are waiting or open, so no code has to be typed.
create function cbt_my_exams() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare st students;
begin
  st := cbt_pupil(); if st.id is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', e.code, 'title', e.title, 'subject', e.subject, 'state', e.state) order by e.created_at desc)
    from cbt_exams e where e.school_id = st.school_id and e.kind = 'class' and e.class_id = st.class_id and e.state in ('ready','live')), '[]'::jsonb);
end $$;
grant execute on function cbt_my_exams() to authenticated;
