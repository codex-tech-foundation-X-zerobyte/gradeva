-- Storage limits that are really enforced, pupil documents and photos, and pack requests.
-- Supabase does not enforce storage quotas itself, so the database does: an upload is refused when the school is already
-- at its limit (plan storage plus packs bought), and the file record is refused if the school ends up over it.
-- One file can go over by at most its own size (5 MB). Payment proofs from parents are never blocked, so nobody is stopped from paying.

create function storage_allowance_bytes(sid uuid) returns bigint language sql stable security definer set search_path = public as
$$ select case when is_staff(sid) or is_platform_admin() then
     ((coalesce((select p.storage_gb from schools s join plans p on p.id = s.plan_id where s.id = sid), 1)
     + coalesce((select sum(delta) from credit_ledger where school_id = sid and kind = 'storage' and delta > 0), 0)) * 1073741824)::bigint
   else 0 end $$;

-- Real bytes on disk for this school: payment proofs and pupil files, from the file records Supabase keeps.
create function storage_used_bytes(sid uuid) returns bigint language sql stable security definer set search_path = public as
$$ select case when is_staff(sid) or is_platform_admin() then coalesce((select sum((metadata ->> 'size')::bigint) from storage.objects
   where bucket_id in ('pupil-files', 'payment-proofs') and (storage.foldername(name))[1] = sid::text), 0)::bigint else 0 end $$;

create function storage_status(p_school uuid) returns table (used bigint, allowance bigint, proofs bigint, documents bigint, photos bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not has_role(p_school, array['owner','registrar']) then raise exception 'not allowed'; end if;
  return query select
    storage_used_bytes(p_school), storage_allowance_bytes(p_school),
    coalesce(sum((o.metadata ->> 'size')::bigint) filter (where o.bucket_id = 'payment-proofs'), 0)::bigint,
    coalesce(sum((o.metadata ->> 'size')::bigint) filter (where o.bucket_id = 'pupil-files' and split_part(o.name, '/', 3) not like 'photo-%'), 0)::bigint,
    coalesce(sum((o.metadata ->> 'size')::bigint) filter (where o.bucket_id = 'pupil-files' and split_part(o.name, '/', 3) like 'photo-%'), 0)::bigint
  from storage.objects o where o.bucket_id in ('pupil-files', 'payment-proofs') and (storage.foldername(o.name))[1] = p_school::text;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pupil-files', 'pupil-files', false, 5242880, array['application/pdf','image/jpeg','image/png'])
on conflict (id) do nothing;

-- Paths are  <school id>/<pupil id>/doc-<random>.<ext>  or  photo-<random>.<ext>
create policy pupilfiles_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'pupil-files'
  and has_role(((storage.foldername(name))[1])::uuid, array['owner','registrar'])
  and school_writable(((storage.foldername(name))[1])::uuid)
  and exists (select 1 from students s where s.id = ((storage.foldername(name))[2])::uuid and s.school_id = ((storage.foldername(name))[1])::uuid)
  and storage_used_bytes(((storage.foldername(name))[1])::uuid) < storage_allowance_bytes(((storage.foldername(name))[1])::uuid));
create policy pupilfiles_read on storage.objects for select to authenticated using (
  bucket_id = 'pupil-files' and has_role(((storage.foldername(name))[1])::uuid, array['owner','registrar','principal']));
create policy pupilfiles_delete on storage.objects for delete to authenticated using (
  bucket_id = 'pupil-files' and has_role(((storage.foldername(name))[1])::uuid, array['owner','registrar']) and school_writable(((storage.foldername(name))[1])::uuid));
-- the owner can clear old payment proofs to free space
create policy proofs_delete on storage.objects for delete to authenticated using (
  bucket_id = 'payment-proofs' and has_role(((storage.foldername(name))[1])::uuid, array['owner']) and school_writable(((storage.foldername(name))[1])::uuid));

create table pupil_documents (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  student_id uuid not null references students(id) on delete cascade,
  kind text not null check (kind in ('birth_certificate','report_card','immunisation','medical','other','photo')),
  file_name text not null check (length(trim(file_name)) between 1 and 120),
  path text not null unique,
  size_bytes bigint not null default 0,
  created_by uuid not null references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index pupil_documents_student on pupil_documents (student_id);
create unique index pupil_one_photo on pupil_documents (student_id) where kind = 'photo';

create function pupil_documents_check() returns trigger language plpgsql security definer set search_path = public as $$
declare real_size bigint;
begin
  if not exists (select 1 from students s where s.id = new.student_id and s.school_id = new.school_id) then raise exception 'that pupil is not in this school'; end if;
  if new.path not like new.school_id::text || '/' || new.student_id::text || '/%' then raise exception 'that file is not stored in this pupil''s folder'; end if;
  select (metadata ->> 'size')::bigint into real_size from storage.objects where bucket_id = 'pupil-files' and name = new.path;
  if real_size is null then raise exception 'upload the file first'; end if;
  new.size_bytes := real_size;   -- the real size, whatever the app said
  if new.kind = 'photo' and (real_size > 2097152 or new.path not like '%/photo-%') then raise exception 'a photo must be a photo-named file of 2 MB or less'; end if;
  if new.kind <> 'photo' and new.path like '%/photo-%' then raise exception 'that file is stored as a photo'; end if;
  if storage_used_bytes(new.school_id) > storage_allowance_bytes(new.school_id) then raise exception 'storage is full: delete files or buy a storage pack'; end if;
  return new;
end $$;
create trigger pupil_documents_check_t before insert on pupil_documents for each row execute function pupil_documents_check();
revoke execute on function pupil_documents_check() from public, anon, authenticated;

alter table pupil_documents enable row level security;
create policy pd_read on pupil_documents for select using (has_role(school_id, array['owner','registrar','principal']));
create policy pd_insert on pupil_documents for insert with check (has_role(school_id, array['owner','registrar']) and school_writable(school_id));
create policy pd_delete on pupil_documents for delete using (has_role(school_id, array['owner','registrar']) and school_writable(school_id));
grant select, insert, delete on pupil_documents to authenticated;
create trigger audit_pupil_documents after insert or delete on pupil_documents for each row execute function audit_row_any();

-- A school asks for a pack; the platform confirms it by hand (after payment) and the pack is added to the school.
create table pack_requests (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  pack_id uuid not null references packs(id),
  status text not null default 'requested' check (status in ('requested','granted','declined')),
  requested_by uuid not null references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index pack_one_open on pack_requests (school_id, pack_id) where status = 'requested';
alter table pack_requests enable row level security;
create policy pr_read on pack_requests for select using (has_role(school_id, array['owner']) or is_platform_admin());
create policy pr_insert on pack_requests for insert with check (has_role(school_id, array['owner']) and school_writable(school_id) and status = 'requested' and requested_by = auth.uid()
  and exists (select 1 from packs p where p.id = pack_id and p.active));
grant select, insert on pack_requests to authenticated;

create function decide_pack_request(p_request uuid, p_grant boolean) returns void language plpgsql security definer set search_path = public as $$
declare r pack_requests; p packs;
begin
  if not is_super() then raise exception 'only the platform can do that'; end if;
  select * into r from pack_requests where id = p_request and status = 'requested' for update;
  if r.id is null then raise exception 'that request is not waiting'; end if;
  if p_grant then
    select * into p from packs where id = r.pack_id;
    insert into credit_ledger (school_id, kind, delta, reason) values (r.school_id, p.kind, p.amount, 'Pack: ' || p.name);
  end if;
  update pack_requests set status = case when p_grant then 'granted' else 'declined' end, decided_at = now() where id = r.id;
end $$;
grant execute on function decide_pack_request(uuid, boolean) to authenticated;
create trigger audit_pack_requests after insert or update on pack_requests for each row execute function audit_row();
