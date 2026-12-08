-- AI helper (report card comments, lesson plan drafts, test questions). Off until the super admin switches it on and sets a price.
-- The AI key is a Supabase secret used by the ai-assist edge function. It is never in the app or the database.

insert into platform_settings values ('ai_enabled', 'false'), ('ai_price_per_1k_tokens', '0');
alter table platform_settings add constraint ps_ai_ok check (
  (key <> 'ai_enabled' or value in ('true','false'))
  and (key <> 'ai_price_per_1k_tokens' or value ~ '^[0-9]{1,5}(\.[0-9]{1,4})?$'));

-- One row per AI request. Written only by the edge function (service key); the proprietor can read their school's rows.
create table ai_usage (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  user_id uuid not null references auth.users(id),
  feature text not null check (feature in ('report_comment','lesson_plan','cbt_questions')),
  session text, term int,
  tokens_in int not null default 0 check (tokens_in >= 0), tokens_out int not null default 0 check (tokens_out >= 0),
  cost_kobo bigint not null check (cost_kobo >= 0),
  created_at timestamptz not null default now()
);
create index ai_usage_school on ai_usage (school_id, session, term);
create index ai_usage_user_time on ai_usage (user_id, created_at);
alter table ai_usage enable row level security;
create policy ai_usage_read on ai_usage for select using (is_super() or has_role(school_id, array['owner']));
grant select on ai_usage to authenticated;

-- Plan credit is per term and resets each term; packs never expire. A term's use comes out of plan credit first, then out of packs.
-- remaining = (plan credit - this term's use, if positive) + (packs bought - all use that went past plan credit in any term).
create function ai_credit_kobo(p_school uuid) returns bigint language sql stable security definer set search_path = public as $$
  with s as (select sc.current_session as ses, sc.current_term as trm, coalesce(p.ai_credit_naira, 0)::bigint * 100 as plan_k
               from schools sc left join plans p on p.id = sc.plan_id where sc.id = p_school),
  per_term as (select u.session, u.term, sum(u.cost_kobo) as used from ai_usage u where u.school_id = p_school group by u.session, u.term),
  packs as (select coalesce(sum(delta), 0)::bigint * 100 as k from credit_ledger where school_id = p_school and kind = 'ai')
  select greatest(0, (select plan_k from s) - coalesce((select used from per_term t, s where t.session is not distinct from s.ses and t.term is not distinct from s.trm), 0))
       + greatest(0, (select k from packs) - coalesce((select sum(greatest(0, t.used - (select plan_k from s))) from per_term t), 0))
$$;

-- For the edge function (service key only): everything it needs in one call.
create function ai_status_internal(p_school uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'enabled', coalesce((select value = 'true' from platform_settings where key = 'ai_enabled'), false)
               and coalesce((select value::numeric from platform_settings where key = 'ai_price_per_1k_tokens'), 0) > 0
               and module_on(p_school, 'ai'),
    'remaining_kobo', ai_credit_kobo(p_school),
    'price_per_1k', coalesce((select value::numeric from platform_settings where key = 'ai_price_per_1k_tokens'), 0),
    'session', (select current_session from schools where id = p_school), 'term', (select current_term from schools where id = p_school))
$$;
revoke all on function ai_credit_kobo(uuid), ai_status_internal(uuid) from public, anon, authenticated;
grant execute on function ai_credit_kobo(uuid), ai_status_internal(uuid) to service_role;

-- For the apps: is AI available to this school, and how much is left. Staff only.
create function ai_status(p_school uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not is_staff(p_school) then raise exception 'not allowed'; end if;
  r := ai_status_internal(p_school);
  return jsonb_build_object('enabled', r->'enabled', 'remaining_kobo', r->'remaining_kobo');
end $$;
grant execute on function ai_status(uuid) to authenticated;

alter table school_modules drop constraint school_modules_module_check;
alter table school_modules add constraint school_modules_module_check check (module in ('admissions','timetable','homework','staff_attendance','birthdays','staff_leave','lesson_plans','cbt','ai'));
