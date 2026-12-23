alter default privileges for role postgres grant execute on functions to public;
drop schema if exists public cascade; create schema public; grant all on schema public to public;
drop schema if exists auth cascade; drop schema if exists storage cascade; drop schema if exists extensions cascade;
create schema auth; create schema extensions; create schema storage;
do $$ begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema public,auth,extensions,storage to anon,authenticated,service_role;
create table auth.users(id uuid primary key default gen_random_uuid(), email text, phone text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}', encrypted_password text, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role',true),''),'anon') $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]); create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text,owner uuid,metadata jsonb default '{}');
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
grant execute on all functions in schema auth, storage, extensions to public;

grant select,insert,delete on storage.objects to authenticated;

-- Stand-ins for pgcrypto, which real Supabase has and the throwaway test Postgres does not. TEST ONLY: they are not secure, they just behave the same way
-- (a salted one-way hash that can be checked again, random bytes, sha256).
create or replace function public.gen_random_bytes(n int) returns bytea language sql volatile as
$$ select decode(substr(md5(random()::text || clock_timestamp()::text) || md5(random()::text || n::text) || md5(clock_timestamp()::text || random()::text), 1, n * 2), 'hex') $$;
create or replace function public.gen_salt(t text, i int default 8) returns text language sql volatile as $$ select 'salt' || substr(md5(random()::text || clock_timestamp()::text), 1, 32) $$;
create or replace function public.crypt(pw text, salt text) returns text language sql immutable as $$ select substr(salt, 1, 36) || md5(substr(salt, 1, 36) || pw) $$;
create or replace function public.digest(t text, algo text) returns bytea language sql immutable as $$ select sha256(convert_to(t, 'UTF8')) $$;
