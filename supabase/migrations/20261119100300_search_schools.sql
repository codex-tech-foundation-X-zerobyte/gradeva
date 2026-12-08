-- Anyone can look a school up by name to reach its login. Only public details come back, and never suspended schools.
create function search_schools(p_q text) returns table (name text, slug text, state text) language sql stable security definer set search_path = public as $$
  select s.name, s.slug, s.state from schools s
   where length(trim(p_q)) >= 2 and s.status <> 'suspended' and s.name ilike '%' || replace(replace(trim(p_q), '%', ''), '_', '') || '%'
   order by s.name limit 8
$$;
grant execute on function search_schools(text) to anon, authenticated;
