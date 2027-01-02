-- AI layer (design approved 2 Jan 2027): free-first model chain, per-school daily caps,
-- per-teacher fair use, shared lesson/CBT cache, platform usage visibility.
-- Within the daily cap AI is free; past it, the existing credit packs pay (overflow).
-- Report comments are never cached. Cache holds no school or pupil data by construction.

-- Daily AI request cap per plan: 30 / 60 / 120 for the 100 / 250 / 500 pupil plans.
alter table plans add column ai_daily_cap int not null default 30 check (ai_daily_cap >= 0 and ai_daily_cap <= 10000);
update plans set ai_daily_cap = case when student_limit <= 100 then 30 when student_limit <= 250 then 60 else 120 end;

alter table ai_usage add column model text;
alter table ai_usage add column cached boolean not null default false;
create index ai_usage_school_day on ai_usage (school_id, created_at);
create index ai_usage_model_day on ai_usage (model, created_at);

-- Shared cache for lesson notes and CBT sets only. Service role only: no policy, no grants
-- to anon/authenticated, so schools can never read it directly; the edge function serves it.
create table ai_cache (
  cache_key text primary key,
  feature text not null check (feature in ('lesson_plan', 'cbt_questions')),
  payload jsonb not null,
  model text,
  hits int not null default 0 check (hits >= 0),
  created_at timestamptz not null default now()
);
alter table ai_cache enable row level security;
revoke all on table ai_cache from public, anon, authenticated;
grant all on table ai_cache to service_role;

-- "Today" is the Nigerian school day.
create function ai_today_start() returns timestamptz language sql stable set search_path = public as
$$ select date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos' $$;

create function ai_daily_cap(p_school uuid) returns int language sql stable security definer set search_path = public as $$
  select coalesce((select p.ai_daily_cap from schools sc join plans p on p.id = sc.plan_id where sc.id = p_school), 30)
$$;

-- Requests that count against caps: real model calls today, done or freshly reserved. Cache hits never count.
create function ai_used_today(p_school uuid, p_user uuid default null) returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from ai_usage
  where school_id = p_school and not cached and created_at >= ai_today_start()
    and (status = 'done' or created_at > now() - interval '10 minutes')
    and (p_user is null or user_id = p_user)
$$;

-- Enabled no longer needs a price: within the cap it is free. The price only charges overflow packs.
create or replace function ai_status_internal(p_school uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'enabled', coalesce((select value = 'true' from platform_settings where key = 'ai_enabled'), false)
               and module_on(p_school, 'ai'),
    'remaining_kobo', ai_credit_kobo(p_school),
    'price_per_1k', coalesce((select value::numeric from platform_settings where key = 'ai_price_per_1k_tokens'), 0),
    'session', (select current_session from schools where id = p_school),
    'term', (select current_term from schools where id = p_school),
    'daily_cap', ai_daily_cap(p_school),
    'used_today', ai_used_today(p_school),
    'flash_used_today', (select count(*)::int from ai_usage where model like 'gemini-%' and not cached
                          and created_at >= ai_today_start() and (status = 'done' or created_at > now() - interval '10 minutes')))
$$;
revoke all on function ai_status_internal(uuid), ai_daily_cap(uuid), ai_used_today(uuid, uuid), ai_today_start() from public, anon, authenticated;
grant execute on function ai_status_internal(uuid), ai_daily_cap(uuid), ai_used_today(uuid, uuid), ai_today_start() to service_role;

create or replace function ai_status(p_school uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb; cap int; used int; tused int;
begin
  if not is_staff(p_school) then raise exception 'not allowed'; end if;
  r := ai_status_internal(p_school);
  cap := (r->>'daily_cap')::int; used := (r->>'used_today')::int; tused := ai_used_today(p_school, auth.uid());
  return jsonb_build_object(
    'enabled', r->'enabled', 'remaining_kobo', r->'remaining_kobo',
    'daily_cap', cap, 'used_today', used, 'remaining_today', greatest(0, cap - used),
    'teacher_cap', greatest(1, ceil(cap * 0.4)::int), 'teacher_used_today', tused,
    'resting', used >= cap and (r->>'remaining_kobo')::bigint <= 0);
end $$;
grant execute on function ai_status(uuid) to authenticated;

-- Reserve one request. Free inside the school cap (and the teacher's 40% fair-use share);
-- past that, credit packs pay the worst-case cost, reserved under the school lock as before.
-- Returns {id, overflow}. Cache hits are logged separately and never reach here.
drop function if exists ai_reserve(uuid, uuid, text, bigint, int);
create function ai_reserve(p_school uuid, p_user uuid, p_feature text, p_worst_kobo bigint, p_per_minute int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare rid uuid; ses text; trm int; cap int; used int; tused int; tcap int; overflow boolean := false;
begin
  select s.current_session, s.current_term into ses, trm from schools s where s.id = p_school for update;
  if not found then raise exception 'school not found'; end if;
  if (select count(*) from ai_usage where user_id = p_user and created_at > now() - interval '1 minute') >= p_per_minute then
    raise exception 'rate_limited';
  end if;
  cap := ai_daily_cap(p_school); used := ai_used_today(p_school); tused := ai_used_today(p_school, p_user);
  tcap := greatest(1, ceil(cap * 0.4)::int);
  if used >= cap or tused >= tcap then
    if p_worst_kobo > 0 and ai_credit_kobo(p_school) >= p_worst_kobo then
      overflow := true;
    elsif tused >= tcap and used < cap then
      raise exception 'teacher_cap';
    else
      raise exception 'daily_cap';
    end if;
  end if;
  insert into ai_usage (school_id, user_id, feature, session, term, cost_kobo, status)
  values (p_school, p_user, p_feature, ses, trm, case when overflow then greatest(0, p_worst_kobo) else 0 end, 'reserved')
  returning ai_usage.id into rid;
  return jsonb_build_object('id', rid, 'overflow', overflow);
end $$;
revoke all on function ai_reserve(uuid, uuid, text, bigint, int) from public, anon, authenticated;
grant execute on function ai_reserve(uuid, uuid, text, bigint, int) to service_role;

drop function if exists ai_settle(uuid, int, int, bigint);
create function ai_settle(p_id uuid, p_in int, p_out int, p_cost bigint, p_model text default null)
returns void language sql security definer set search_path = public as
$$ update ai_usage set tokens_in = greatest(0, p_in), tokens_out = greatest(0, p_out),
     cost_kobo = greatest(0, p_cost), model = p_model, status = 'done'
   where id = p_id and status = 'reserved' $$;
revoke all on function ai_settle(uuid, int, int, bigint, text) from public, anon, authenticated;
grant execute on function ai_settle(uuid, int, int, bigint, text) to service_role;

-- A cache hit: logged for visibility, costs nothing, counts against no cap.
create function ai_log_cached(p_school uuid, p_user uuid, p_feature text, p_model text)
returns void language plpgsql security definer set search_path = public as $$
declare ses text; trm int;
begin
  select current_session, current_term into ses, trm from schools where id = p_school;
  insert into ai_usage (school_id, user_id, feature, session, term, cost_kobo, status, model, cached)
  values (p_school, p_user, p_feature, ses, trm, 0, 'done', p_model, true);
end $$;
revoke all on function ai_log_cached(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function ai_log_cached(uuid, uuid, text, text) to service_role;

-- Platform admin: today's AI use by model against the free quotas, per school, with alert levels.
create function ai_platform_usage() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not is_super() then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'flash_used', (select count(*) from ai_usage where model like 'gemini-%' and not cached and status = 'done' and created_at >= ai_today_start()),
    'flash_free', 500,
    'gemma_used', (select count(*) from ai_usage where model like 'gemma-%' and not cached and status = 'done' and created_at >= ai_today_start()),
    'gemma_free', 14400,
    'groq_used', (select count(*) from ai_usage where model like 'openai/%' and not cached and status = 'done' and created_at >= ai_today_start()),
    'groq_free', 100,
    'cached_today', (select count(*) from ai_usage where cached and created_at >= ai_today_start()),
    'cache_entries', (select count(*) from ai_cache),
    'schools', coalesce((select jsonb_agg(row_to_json(x) order by x.used desc) from (
        select sc.name, sc.slug, ai_daily_cap(sc.id) as daily_cap, ai_used_today(sc.id) as used,
               (select count(*) from ai_usage u where u.school_id = sc.id and u.cached and u.created_at >= ai_today_start()) as cached
        from schools sc) x), '[]'::jsonb));
end $$;
revoke all on function ai_platform_usage() from public, anon;
grant execute on function ai_platform_usage() to authenticated;

-- Manual cache purge from the platform admin.
create function ai_cache_purge() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_super() then raise exception 'not allowed'; end if;
  delete from ai_cache; get diagnostics n = row_count; return n;
end $$;
revoke all on function ai_cache_purge() from public, anon;
grant execute on function ai_cache_purge() to authenticated;
