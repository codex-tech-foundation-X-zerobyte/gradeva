-- Explicit permissions, so the app works however the project's "expose new tables" setting is configured.
-- Row Level Security (migration 1 to 3) still decides which rows each person can touch.

grant usage on schema public to anon, authenticated;

-- Anyone, including visitors who are not logged in, may read the plans (the public pricing).
grant select on plans to anon, authenticated;

-- Signed-in people get table access; the policies filter every row.
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke insert, update, delete on audit_log from authenticated;   -- written by triggers and functions only
-- (plans: the plans_write policy limits changes to the super admin)
grant usage, select on all sequences in schema public to authenticated;

-- Functions: nothing runs for a visitor except the two public lookups used on the sign-in and register pages.
revoke execute on all functions in schema public from public, anon;
grant execute on function get_school_public(text), slug_available(text) to anon, authenticated;
grant execute on all functions in schema public to authenticated;
-- These only run inside other trusted functions or as triggers.
revoke execute on function start_trial_if_ready(uuid), audit_row(), scores_lock(), schools_guard() from authenticated;

-- Future tables and functions get the same treatment automatically.
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;
