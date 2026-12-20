-- The attendance overview shows, for the last N days: how many present, late and absent marks each class has, and which pupils were absent 3 or more times.
-- Working that out here means the phone receives a few dozen rows instead of every mark (about 15 thousand for 700 pupils over 30 days, in 16 requests).
--
-- security invoker: the caller's own row-level security applies, so each person still sees exactly the marks they are allowed to see
-- (a teacher only their classes, a parent only their children, another school's marks nobody). Passing someone else's school id returns nothing.
-- "Often absent" lists pupils still in school; a pupil who has left no longer belongs on a list someone acts on.
-- Days count back from today in Lagos, the same day the register uses.

create index if not exists attendance_school_day on attendance (school_id, day);

create function attendance_overview(p_school uuid, p_days int default 30) returns jsonb
language sql stable security invoker set search_path = public as $$
  with since as (select (now() at time zone 'Africa/Lagos')::date - least(greatest(coalesce(p_days, 30), 1), 400) as d),
  marks as (select a.student_id, a.class_id, a.status from attendance a, since where a.school_id = p_school and a.day >= since.d)
  select jsonb_build_object(
    'classes', coalesce((
      select jsonb_agg(jsonb_build_object('class_id', c.class_id, 'present', c.present, 'late', c.late, 'absent', c.absent) order by c.class_id)
      from (select class_id, count(*) filter (where status = 'present') as present, count(*) filter (where status = 'late') as late, count(*) filter (where status = 'absent') as absent
            from marks group by class_id) c), '[]'::jsonb),
    'often', coalesce((
      select jsonb_agg(jsonb_build_object('student_id', o.student_id, 'full_name', o.full_name, 'class_id', o.class_id, 'days', o.n) order by o.n desc, o.full_name, o.student_id)
      from (select s.id as student_id, s.full_name, s.class_id, count(*) as n
            from marks m join students s on s.id = m.student_id
            where m.status = 'absent' and s.status = 'active'
            group by s.id, s.full_name, s.class_id having count(*) >= 3) o), '[]'::jsonb)
  );
$$;
grant execute on function attendance_overview(uuid, int) to authenticated;
