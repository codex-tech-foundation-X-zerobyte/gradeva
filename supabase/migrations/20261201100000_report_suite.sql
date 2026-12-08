-- Report card suite: layout choice, behaviour and skills ratings, cumulative terms, promotion and graduation.

alter table schools add column report_template text not null default 'classic' check (report_template in ('classic','compact','cumulative'));
alter table students add column status text not null default 'active' check (status in ('active','graduated','withdrawn','transferred'));

create table report_ratings (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  session text not null,
  term int not null check (term between 1 and 3),
  item text not null check (item in ('Neatness','Punctuality','Honesty','Leadership','Sports and games','Politeness','Attentiveness','Handwriting')),
  rating int not null check (rating between 1 and 5),
  unique (student_id, session, term, item)
);
alter table report_ratings enable row level security;
create policy ratings_read on report_ratings for select using (
  has_role(school_id, array['owner','principal'])
  or exists (select 1 from students s where s.id = student_id and has_role(school_id, array['teacher']) and teaches_class(school_id, s.class_id)));
-- no write policies: ratings are saved through save_ratings()
grant select on report_ratings to authenticated;

create function save_ratings(p_student uuid, p_session text, p_term int, p_ratings jsonb) returns void language plpgsql security definer set search_path = public as $$
declare st students; k text; v int;
begin
  select * into st from students where id = p_student;
  if st.id is null then raise exception 'not allowed'; end if;
  if not (has_role(st.school_id, array['owner','principal']) or (has_role(st.school_id, array['teacher']) and teaches_class(st.school_id, st.class_id))) then raise exception 'not allowed'; end if;
  if not school_writable(st.school_id) then raise exception 'this school is read-only'; end if;
  if jsonb_typeof(p_ratings) <> 'object' then raise exception 'ratings must be an object'; end if;
  for k, v in select key, value::int from jsonb_each_text(p_ratings) loop
    insert into report_ratings (school_id, student_id, session, term, item, rating) values (st.school_id, p_student, p_session, p_term, k, v)
      on conflict (student_id, session, term, item) do update set rating = excluded.rating;
  end loop;
end $$;

-- Move pupils up a class (p_to set) or graduate them (p_to null). Only the proprietor or principal.
create function promote_students(p_ids uuid[], p_to uuid) returns int language plpgsql security definer set search_path = public as $$
declare sid uuid; n int; target classes;
begin
  if coalesce(array_length(p_ids, 1), 0) = 0 then raise exception 'choose at least one pupil'; end if;
  select distinct school_id into sid from students where id = any (p_ids);
  if sid is null or (select count(distinct school_id) from students where id = any (p_ids)) <> 1 then raise exception 'not allowed'; end if;
  if (select count(*) from students where id = any (p_ids)) <> (select count(distinct x) from unnest(p_ids) x) then raise exception 'not allowed'; end if;
  if not has_role(sid, array['owner','principal']) then raise exception 'not allowed'; end if;
  if not school_writable(sid) then raise exception 'this school is read-only'; end if;
  if p_to is not null then
    select * into target from classes where id = p_to;
    if target.id is null or target.school_id <> sid then raise exception 'not allowed'; end if;
    update students set class_id = p_to where id = any (p_ids) and status = 'active';
  else
    update students set class_id = null, status = 'graduated' where id = any (p_ids) and status = 'active';
  end if;
  get diagnostics n = row_count;
  insert into audit_log (school_id, actor, action, detail) values (sid, auth.uid(), case when p_to is null then 'students:graduate' else 'students:promote' end, jsonb_build_object('count', n, 'to', p_to));
  return n;
end $$;
grant execute on function save_ratings(uuid,text,int,jsonb), promote_students(uuid[],uuid) to authenticated;

-- Report card now also carries the layout, behaviour ratings and the three terms of the session.
create or replace function report_card(p_student uuid, p_session text, p_term int) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare st students; sc schools; cls classes; staff boolean; subj jsonb; pos bigint; n bigint; comm report_comments; att jsonb; rat jsonb; cum jsonb;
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
  select coalesce(jsonb_object_agg(item, rating), '{}'::jsonb) into rat from report_ratings where student_id = p_student and session = p_session and term = p_term;
  -- the three terms of this session, only terms the person is allowed to see
  select coalesce(jsonb_agg(jsonb_build_object('subject', subject, 't1', t1, 't2', t2, 't3', t3) order by subject), '[]'::jsonb) into cum from (
    select subject,
      max(ca + exam) filter (where term = 1) as t1, max(ca + exam) filter (where term = 2) as t2, max(ca + exam) filter (where term = 3) as t3
    from scores where student_id = p_student and session = p_session and status = 'approved' and (staff or released) group by subject) c;
  return jsonb_build_object('state', 'ok', 'template', sc.report_template,
    'school', jsonb_build_object('name', sc.name, 'motto', sc.motto, 'logo_url', sc.logo_url),
    'student', jsonb_build_object('name', st.full_name, 'admission_no', st.admission_no, 'class', cls.name),
    'session', p_session, 'term', p_term, 'grading', sc.grading, 'subjects', subj,
    'position', pos, 'class_size', n, 'attendance', att, 'ratings', rat, 'cumulative', cum,
    'teacher_comment', comm.teacher_comment, 'principal_comment', comm.principal_comment);
end $$;
