-- Terms whose results the school has released for one pupil, newest first. Parents and students only see their own.
create function released_terms(p_student uuid) returns table (session text, term int) language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_parent_of(p_student) or is_student(p_student)) then raise exception 'not allowed'; end if;
  return query select distinct s.session, s.term from scores s
    where s.student_id = p_student and s.status = 'approved' and s.released order by s.session desc, s.term desc;
end $$;
grant execute on function released_terms(uuid) to authenticated;
