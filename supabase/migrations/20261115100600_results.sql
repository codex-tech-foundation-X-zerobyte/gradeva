-- Results and report cards.
-- Teachers write scores only for their own class and subject; the principal approves; parents read report cards through report_card().

alter table scores add column review_note text;
alter table schools add column hold_results_for_fees boolean not null default false;

create function teaches_subject(sid uuid, cid uuid, subj text) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from teacher_assignments t where t.school_id = sid and t.user_id = auth.uid() and t.class_id = cid
                    and (t.subject is null or lower(t.subject) = lower(subj))) $$;

-- Scores cannot go above what the school's grading allows (for example 40 for continuous assessment).
create function scores_validate() returns trigger language plpgsql security definer set search_path = public as $$
declare g jsonb;
begin
  select grading into g from schools where id = new.school_id;
  if new.ca > (g ->> 'ca')::int then raise exception 'continuous assessment cannot be above %', g ->> 'ca'; end if;
  if new.exam > (g ->> 'exam')::int then raise exception 'exam cannot be above %', g ->> 'exam'; end if;
  return new;
end $$;
create trigger scores_validate_t before insert or update on scores for each row execute function scores_validate();

-- Parents and students no longer read the scores table; they use report_card() which applies the release and fee-hold rules.
drop policy scores_read on scores;
create policy scores_read on scores for select using (
  has_role(school_id, array['owner','principal']) or (has_role(school_id, array['teacher']) and teaches_class(school_id, class_id)));
drop policy scores_insert_teacher on scores;
drop policy scores_update_teacher on scores;
create policy scores_insert_teacher on scores for insert with check (
  has_role(school_id, array['teacher']) and teaches_subject(school_id, class_id, subject) and status in ('draft','submitted') and school_writable(school_id));
create policy scores_update_teacher on scores for update using (
  has_role(school_id, array['teacher']) and teaches_subject(school_id, class_id, subject) and status <> 'approved' and school_writable(school_id))
  with check (status in ('draft','submitted') and teaches_subject(school_id, class_id, subject));

create table report_comments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  session text not null,
  term int not null check (term between 1 and 3),
  teacher_comment text,
  principal_comment text,
  unique (student_id, session, term)
);
alter table report_comments enable row level security;
create policy comments_read on report_comments for select using (
  has_role(school_id, array['owner','principal'])
  or exists (select 1 from students s where s.id = student_id and has_role(school_id, array['teacher']) and teaches_class(school_id, s.class_id)));
-- no write policies: comments are saved through save_comment()

create function save_comment(p_student uuid, p_session text, p_term int, p_kind text, p_text text) returns void language plpgsql security definer set search_path = public as $$
declare st students;
begin
  select * into st from students where id = p_student;
  if st.id is null then raise exception 'not allowed'; end if;
  if not school_writable(st.school_id) then raise exception 'this school is read-only'; end if;
  if length(coalesce(p_text, '')) > 500 then raise exception 'keep the comment under 500 characters'; end if;
  if p_kind = 'teacher' then
    if not (has_role(st.school_id, array['teacher']) and teaches_class(st.school_id, st.class_id)) then raise exception 'not allowed'; end if;
    insert into report_comments (school_id, student_id, session, term, teacher_comment) values (st.school_id, p_student, p_session, p_term, nullif(trim(p_text), ''))
      on conflict (student_id, session, term) do update set teacher_comment = excluded.teacher_comment;
  elsif p_kind = 'principal' then
    if not has_role(st.school_id, array['owner','principal']) then raise exception 'not allowed'; end if;
    insert into report_comments (school_id, student_id, session, term, principal_comment) values (st.school_id, p_student, p_session, p_term, nullif(trim(p_text), ''))
      on conflict (student_id, session, term) do update set principal_comment = excluded.principal_comment;
  else raise exception 'unknown comment type'; end if;
end $$;

-- Principal: approve a class's subject, or send it back to the teacher with a note.
create function review_scores(p_class uuid, p_subject text, p_session text, p_term int, p_action text, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare c classes;
begin
  select * into c from classes where id = p_class;
  if c.id is null or not has_role(c.school_id, array['owner','principal']) then raise exception 'not allowed'; end if;
  if not school_writable(c.school_id) then raise exception 'this school is read-only'; end if;
  if p_action = 'approve' then
    update scores set status = 'approved', review_note = null where class_id = p_class and subject = p_subject and session = p_session and term = p_term and status = 'submitted';
  elsif p_action = 'return' then
    if coalesce(trim(p_note), '') = '' then raise exception 'tell the teacher what to fix'; end if;
    update scores set status = 'draft', review_note = trim(p_note) where class_id = p_class and subject = p_subject and session = p_session and term = p_term and status = 'submitted';
  else raise exception 'unknown action'; end if;
  insert into audit_log (school_id, actor, action, detail) values (c.school_id, auth.uid(), 'scores:' || p_action, jsonb_build_object('class', c.name, 'subject', p_subject, 'term', p_term));
end $$;

create function release_results(p_class uuid, p_session text, p_term int, p_flag boolean) returns void language plpgsql security definer set search_path = public as $$
declare c classes;
begin
  select * into c from classes where id = p_class;
  if c.id is null or not has_role(c.school_id, array['owner','principal']) then raise exception 'not allowed'; end if;
  if not school_writable(c.school_id) then raise exception 'this school is read-only'; end if;
  update scores set released = p_flag where class_id = p_class and session = p_session and term = p_term and status = 'approved';
  insert into audit_log (school_id, actor, action, detail) values (c.school_id, auth.uid(), case when p_flag then 'results:released' else 'results:withdrawn' end, jsonb_build_object('class', c.name, 'term', p_term));
end $$;

create function set_hold_for_fees(sid uuid, p_flag boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role(sid, array['owner','principal']) then raise exception 'not allowed'; end if;
  update schools set hold_results_for_fees = p_flag where id = sid;
end $$;

create function student_balance(p_student uuid, p_session text, p_term int) returns int language sql stable security definer set search_path = public as
$$ select (coalesce((select sum(f.amount) from fee_items f join students s on s.id = p_student join classes c on c.id = s.class_id
                      where f.school_id = s.school_id and f.section = c.section and f.required and f.session = p_session and f.term = p_term), 0)
         - coalesce((select sum(p.amount) from payments p where p.student_id = p_student and p.status = 'confirmed' and p.session = p_session and p.term = p_term), 0))::int $$;

-- The one way a parent or student reads a report card.
create function report_card(p_student uuid, p_session text, p_term int) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare st students; sc schools; cls classes; staff boolean; subj jsonb; pos bigint; n bigint; comm report_comments;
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
  return jsonb_build_object('state', 'ok',
    'school', jsonb_build_object('name', sc.name, 'motto', sc.motto, 'logo_url', sc.logo_url),
    'student', jsonb_build_object('name', st.full_name, 'admission_no', st.admission_no, 'class', cls.name),
    'session', p_session, 'term', p_term, 'grading', sc.grading, 'subjects', subj,
    'position', pos, 'class_size', n, 'teacher_comment', comm.teacher_comment, 'principal_comment', comm.principal_comment);
end $$;

grant execute on function teaches_subject(uuid,uuid,text), save_comment(uuid,text,int,text,text), review_scores(uuid,text,text,int,text,text),
  release_results(uuid,text,int,boolean), set_hold_for_fees(uuid,boolean), report_card(uuid,text,int) to authenticated;
revoke execute on function student_balance(uuid,text,int), scores_validate() from authenticated;
