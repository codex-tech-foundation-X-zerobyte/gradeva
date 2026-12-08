-- Registering twice (a retry after a half-finished sign-up) must not fail: if the caller already owns this school, hand it back.
create or replace function register_school(p_name text, p_slug text, p_type text, p_state text)
returns uuid language plpgsql security definer set search_path = public, auth as $$
declare sid uuid; nm text;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  select raw_user_meta_data ->> 'full_name' into nm from auth.users where id = auth.uid();
  select id into sid from schools where slug = p_slug and owner_id = auth.uid();
  if sid is not null then
    insert into members (school_id, user_id, role, full_name) values (sid, auth.uid(), 'owner', nm) on conflict do nothing;
    return sid;
  end if;
  if not slug_available(p_slug) then raise exception 'that school link is not available'; end if;
  insert into schools (name, slug, type, state, owner_id) values (trim(p_name), p_slug, p_type, trim(p_state), auth.uid())
    returning id into sid;
  insert into members (school_id, user_id, role, full_name) values (sid, auth.uid(), 'owner', nm);
  return sid;
end $$;
grant execute on function register_school(text,text,text,text) to authenticated;
