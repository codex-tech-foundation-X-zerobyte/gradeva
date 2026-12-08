-- SECURITY FIX. The earlier "revoke ... from public, anon" on future functions did nothing: in Postgres a schema-level
-- default cannot remove the built-in "everyone may run new functions" rule. So every function created after
-- 20261115100300_grants.sql could be called by anyone, signed in or not. Most check the caller inside, but
-- notify_users, next_receipt_no, parent_users, role_users, student_balance and student_due did not.
-- (notify_users let anyone put a fake notification with their own link in any parent's list.)

alter default privileges for role postgres revoke execute on functions from public;   -- the rule that actually works
alter default privileges for role postgres in schema public grant execute on functions to authenticated, service_role;
revoke execute on all functions in schema public from public, anon;

-- Visitors who are not signed in may only run the three lookups used on the sign-in, find-school and register pages.
grant execute on function get_school_public(text), slug_available(text), search_schools(text) to anon, authenticated;

-- Signed-in people: everything the app calls and every helper that row-level security policies use.
grant execute on all functions in schema public to authenticated, service_role;

-- Internal only: run by triggers, by other trusted functions, or by the server with the service key.
revoke execute on function
  confirm_billing(text,int), confirm_paystack(text,int), next_receipt_no(uuid),
  notify_users(uuid,uuid[],text,text,text,text), parent_users(uuid), role_users(uuid,text[]),
  start_trial_if_ready(uuid), student_balance(uuid,text,int), student_due(uuid,text,int)
  from public, anon, authenticated;
revoke execute on function scores_validate(), scores_lock(), schools_guard(), audit_row(), audit_row_any(), students_left_no_class(),
  trg_payment_notify(), trg_scores_notify(), trg_notice_notify(), trg_absent_notify(), trg_ticket_notify()
  from public, anon, authenticated;

-- DEMO SCHOOLS. A demo school is permanently read-only and cannot be turned into a real one by its own users.
alter table schools add column is_demo boolean not null default false;
alter table schools add constraint demo_is_readonly check (not is_demo or status = 'readonly');

create or replace function schools_guard() returns trigger language plpgsql as $$
begin
  if not is_platform_admin() and (
       new.status is distinct from old.status or new.plan_id is distinct from old.plan_id
    or new.trial_ends_at is distinct from old.trial_ends_at or new.approved_at is distinct from old.approved_at
    or new.setup_completed_at is distinct from old.setup_completed_at or new.slug is distinct from old.slug
    or new.owner_id is distinct from old.owner_id
    or new.paid_until is distinct from old.paid_until
    or new.paystack_enabled is distinct from old.paystack_enabled
    or new.paystack_subaccount_enabled is distinct from old.paystack_subaccount_enabled
    or new.paystack_public_key is distinct from old.paystack_public_key
    or new.is_demo is distinct from old.is_demo) then
    if current_user = 'authenticated' then raise exception 'only the platform can change that'; end if;
  end if;
  return new;
end $$;

drop policy schools_update on schools;
create policy schools_update on schools for update using ((has_role(id, array['owner']) and not is_demo) or is_platform_admin());

drop policy tickets_insert on tickets;
create policy tickets_insert on tickets for insert with check (has_role(school_id, array['owner']) and created_by = auth.uid()
  and not exists (select 1 from schools s where s.id = school_id and s.is_demo));
drop policy tmsg_insert on ticket_messages;
create policy tmsg_insert on ticket_messages for insert with check (author = auth.uid() and (
  (from_platform = false and has_role(school_id, array['owner']) and not exists (select 1 from schools s where s.id = school_id and s.is_demo))
  or (from_platform = true and platform_role_in(array['super','support']))));

create or replace function set_hold_for_fees(sid uuid, p_flag boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role(sid, array['owner','principal']) then raise exception 'not allowed'; end if;
  if not school_writable(sid) then raise exception 'this school is read-only'; end if;
  update schools set hold_results_for_fees = p_flag where id = sid;
end $$;
create or replace function complete_setup(sid uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not has_role(sid, array['owner']) then raise exception 'only the proprietor can finish setup'; end if;
  if not school_writable(sid) then raise exception 'this school is read-only'; end if;
  update schools set setup_completed_at = coalesce(setup_completed_at, now()) where id = sid;
  perform start_trial_if_ready(sid);
end $$;
