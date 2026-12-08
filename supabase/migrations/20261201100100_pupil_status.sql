-- Pupils who have left: withdrawn, transferred or graduated. They keep their records (and any unpaid fees) but are not counted as active.

-- A pupil who has left has no class. Enforced here so no screen can break it.
create function students_left_no_class() returns trigger language plpgsql as $$
begin
  if new.status <> 'active' then new.class_id := null; end if;
  return new;
end $$;
create trigger students_left_no_class_t before insert or update on students for each row execute function students_left_no_class();

-- The platform list counts only active pupils.
create or replace function admin_schools()
returns table (id uuid, name text, slug text, state text, type text, status text, plan_id uuid, plan_name text,
               approved_at timestamptz, setup_completed_at timestamptz, trial_ends_at timestamptz, created_at timestamptz,
               owner_email text, student_count bigint, paid_until timestamptz)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not is_platform_admin() then raise exception 'not allowed'; end if;
  return query
    select s.id, s.name, s.slug, s.state, s.type, s.status, s.plan_id, p.name, s.approved_at, s.setup_completed_at,
           s.trial_ends_at, s.created_at, u.email::text,
           (select count(*) from students st where st.school_id = s.id and st.status = 'active'), s.paid_until
      from schools s
      left join plans p on p.id = s.plan_id
      left join auth.users u on u.id = s.owner_id
     order by s.created_at desc;
end $$;

-- Withdraw or transfer an active pupil out of the school.
create function leave_school(p_id uuid, p_status text, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare st students;
begin
  if p_status not in ('withdrawn','transferred') then raise exception 'unknown reason'; end if;
  select * into st from students where id = p_id;
  if st.id is null or not has_role(st.school_id, array['owner','principal','registrar']) then raise exception 'not allowed'; end if;
  if not school_writable(st.school_id) then raise exception 'this school is read-only'; end if;
  if st.status <> 'active' then raise exception 'this pupil has already left'; end if;
  if length(coalesce(p_note, '')) > 300 then raise exception 'keep the note under 300 characters'; end if;
  update students set status = p_status, class_id = null where id = p_id;
  insert into audit_log (school_id, actor, action, detail) values (st.school_id, auth.uid(), 'students:' || p_status, jsonb_build_object('student', p_id, 'note', nullif(trim(p_note), '')));
end $$;

-- Bring a pupil back into a class.
create function reinstate_student(p_id uuid, p_class uuid) returns void language plpgsql security definer set search_path = public as $$
declare st students; c classes;
begin
  select * into st from students where id = p_id;
  if st.id is null or not has_role(st.school_id, array['owner','principal','registrar']) then raise exception 'not allowed'; end if;
  if not school_writable(st.school_id) then raise exception 'this school is read-only'; end if;
  select * into c from classes where id = p_class;
  if c.id is null or c.school_id <> st.school_id then raise exception 'not allowed'; end if;
  update students set status = 'active', class_id = p_class where id = p_id;
  insert into audit_log (school_id, actor, action, detail) values (st.school_id, auth.uid(), 'students:reinstate', jsonb_build_object('student', p_id, 'class', p_class));
end $$;
grant execute on function leave_school(uuid,text,text), reinstate_student(uuid,uuid) to authenticated;
