-- Staff need names on screen (for example when assigning teachers to classes).
alter table members add column full_name text;

create or replace function register_school(p_name text, p_slug text, p_type text, p_state text)
returns uuid language plpgsql security definer set search_path = public, auth as $$
declare sid uuid;
begin
  if auth.uid() is null then raise exception 'sign in first'; end if;
  if not slug_available(p_slug) then raise exception 'that school link is not available'; end if;
  insert into schools (name, slug, type, state, owner_id) values (trim(p_name), p_slug, p_type, trim(p_state), auth.uid())
    returning id into sid;
  insert into members (school_id, user_id, role, full_name)
    values (sid, auth.uid(), 'owner', (select raw_user_meta_data ->> 'full_name' from auth.users where id = auth.uid()));
  return sid;
end $$;
