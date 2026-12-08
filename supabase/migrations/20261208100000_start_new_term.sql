-- Moving a school to the next term, safely, and copying last term's fee structure into the new term.
-- start_new_term only ever moves ONE step forward (term 1 to 2, 2 to 3, 3 to term 1 of the next session).
-- The caller says which term it expects to start; if someone else already moved the term, it is refused instead of skipping a term.

create function next_term_after(p_session text, p_term int) returns table (session text, term int) language plpgsql immutable as $$
declare m text[];
begin
  m := regexp_match(p_session, '^(\d{4})/(\d{4})$');
  if m is null or m[2]::int <> m[1]::int + 1 then raise exception 'the session must look like 2026/2027'; end if;
  if p_term < 1 or p_term > 3 then raise exception 'the term must be 1, 2 or 3'; end if;
  if p_term < 3 then return query select p_session, p_term + 1; return; end if;
  return query select (m[1]::int + 1)::text || '/' || (m[2]::int + 1)::text, 1;
end $$;

create function previous_term_before(p_session text, p_term int) returns table (session text, term int) language plpgsql immutable as $$
declare m text[];
begin
  m := regexp_match(p_session, '^(\d{4})/(\d{4})$');
  if m is null or m[2]::int <> m[1]::int + 1 then raise exception 'the session must look like 2026/2027'; end if;
  if p_term > 1 then return query select p_session, p_term - 1; return; end if;
  return query select (m[1]::int - 1)::text || '/' || (m[2]::int - 1)::text, 3;
end $$;

create function start_new_term(p_school uuid, p_session text, p_term int, p_starts date, p_ends date) returns void
language plpgsql security definer set search_path = public as $$
declare cur_s text; cur_t int; nxt record;
begin
  if not has_role(p_school, array['owner']) then raise exception 'only the proprietor can start a new term'; end if;
  if not school_writable(p_school) then raise exception 'this school is read-only'; end if;
  select current_session, current_term into cur_s, cur_t from schools where id = p_school for update;
  if cur_s is null or cur_t is null then raise exception 'set the current session and term first (School settings, Term and classes)'; end if;
  select * into nxt from next_term_after(cur_s, cur_t);
  if nxt.session <> p_session or nxt.term <> p_term then raise exception 'the term has already changed, reload the page and check'; end if;
  if p_starts is not null and p_ends is not null and p_ends < p_starts then raise exception 'the term cannot end before it starts'; end if;
  update schools set current_session = p_session, current_term = p_term, term_starts = p_starts, term_ends = p_ends where id = p_school;
end $$;
grant execute on function start_new_term(uuid, text, int, date, date) to authenticated;

-- Copies the fee items of the term before the current one into the current term. Items that already exist are left alone. Returns how many were copied.
create function copy_fees_from_previous(p_school uuid) returns int language plpgsql security definer set search_path = public as $$
declare cur_s text; cur_t int; prev record; n int;
begin
  if not has_role(p_school, array['owner','bursar']) then raise exception 'only the proprietor or bursar can copy fees'; end if;
  if not school_writable(p_school) then raise exception 'this school is read-only'; end if;
  select current_session, current_term into cur_s, cur_t from schools where id = p_school;
  if cur_s is null or cur_t is null then raise exception 'set the current session and term first'; end if;
  select * into prev from previous_term_before(cur_s, cur_t);
  insert into fee_items (school_id, name, section, amount, session, term, required)
    select school_id, name, section, amount, cur_s, cur_t, required from fee_items where school_id = p_school and session = prev.session and term = prev.term
    on conflict (school_id, session, term, name, section) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function copy_fees_from_previous(uuid) to authenticated;
