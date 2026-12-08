-- Platform admin: school list, approvals, activation, trial extension, all audited.

create function platform_role_in(roles text[]) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from platform_admins where user_id = auth.uid() and role = any (roles)) $$;

create function admin_schools()
returns table (id uuid, name text, slug text, state text, type text, status text, plan_id uuid, plan_name text,
               approved_at timestamptz, setup_completed_at timestamptz, trial_ends_at timestamptz, created_at timestamptz,
               owner_email text, student_count bigint)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not is_platform_admin() then raise exception 'not allowed'; end if;
  return query
    select s.id, s.name, s.slug, s.state, s.type, s.status, s.plan_id, p.name, s.approved_at, s.setup_completed_at,
           s.trial_ends_at, s.created_at, u.email::text,
           (select count(*) from students st where st.school_id = s.id)
      from schools s
      left join plans p on p.id = s.plan_id
      left join auth.users u on u.id = s.owner_id
     order by s.created_at desc;
end $$;

-- Approving needs the super admin or support. (Replaces the version in 0001, which allowed any platform admin.)
create or replace function approve_school(sid uuid, p_plan uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not platform_role_in(array['super','support']) then raise exception 'not allowed'; end if;
  update schools set approved_at = coalesce(approved_at, now()), plan_id = p_plan where id = sid;
  insert into audit_log (school_id, actor, action, detail) values (sid, auth.uid(), 'school:approved', jsonb_build_object('plan_id', p_plan));
  perform start_trial_if_ready(sid);
end $$;

create function reject_school(sid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not platform_role_in(array['super','support']) then raise exception 'not allowed'; end if;
  update schools set status = 'suspended' where id = sid;
  insert into audit_log (school_id, actor, action) values (sid, auth.uid(), 'school:suspended');
end $$;

-- Marks a school as paid and active on its plan.
create function activate_school(sid uuid, p_plan uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not platform_role_in(array['super','billing']) then raise exception 'not allowed'; end if;
  update schools set status = 'active', plan_id = p_plan where id = sid and approved_at is not null;
  if not found then raise exception 'approve the school first'; end if;
  insert into audit_log (school_id, actor, action, detail) values (sid, auth.uid(), 'school:activated', jsonb_build_object('plan_id', p_plan));
end $$;

create function extend_trial(sid uuid, p_days int) returns void language plpgsql security definer set search_path = public as $$
begin
  if not platform_role_in(array['super','billing','support']) then raise exception 'not allowed'; end if;
  if p_days < 1 or p_days > 90 then raise exception 'choose between 1 and 90 days'; end if;
  update schools
     set status = case when status in ('readonly','trial') then 'trial' else status end,
         trial_ends_at = greatest(now(), coalesce(trial_ends_at, now())) + make_interval(days => p_days)
   where id = sid and approved_at is not null;
  if not found then raise exception 'approve the school first'; end if;
  insert into audit_log (school_id, actor, action, detail) values (sid, auth.uid(), 'school:trial_extended', jsonb_build_object('days', p_days));
end $$;
