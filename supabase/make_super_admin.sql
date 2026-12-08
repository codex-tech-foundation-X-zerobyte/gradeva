-- Run ONCE in the Supabase SQL editor (it runs with full rights, which is how the first super admin must be made).
-- 1. In Supabase: Authentication > Users > Add user. Enter your email and a strong password, tick "Auto Confirm User".
-- 2. Put the same email below and run this.
insert into platform_admins (user_id, role)
select id, 'super' from auth.users where email = 'YOU@EXAMPLE.COM'
on conflict (user_id) do update set role = 'super';
-- Then log in at /admin/login on the platform site (not on a school link).
