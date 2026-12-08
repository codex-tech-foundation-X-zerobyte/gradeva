-- Setup wizard support: school settings, subjects, logo storage.

alter table schools
  add column motto text,
  add column current_session text,
  add column current_term int check (current_term between 1 and 3),
  add column term_starts date,
  add column term_ends date,
  add column setup_step int not null default 1 check (setup_step between 1 and 9),
  add column grading jsonb not null default '{"ca":40,"exam":60,"pass":40,"bands":[{"grade":"A","min":70,"remark":"Excellent"},{"grade":"B","min":60,"remark":"Very good"},{"grade":"C","min":50,"remark":"Good"},{"grade":"D","min":45,"remark":"Fair"},{"grade":"E","min":40,"remark":"Pass"},{"grade":"F","min":0,"remark":"Fail"}]}',
  add column payment_methods jsonb not null default '{"transfer":{"enabled":true,"accounts":[]},"cash":{"enabled":true},"pos":{"enabled":false},"note":""}';

create table subjects (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  section text not null check (section in ('nursery','primary','jss','ss')),
  name text not null,
  compulsory boolean not null default true,
  unique (school_id, section, name)
);
alter table subjects enable row level security;
create policy subjects_read on subjects for select using (is_staff(school_id) or is_family(school_id));
create policy subjects_write on subjects for all using (has_role(school_id, array['owner','principal','registrar']) and school_writable(school_id))
  with check (has_role(school_id, array['owner','principal','registrar']) and school_writable(school_id));

-- School logos live in a public bucket, one folder per school. Only that school's proprietor can upload.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('school-assets', 'school-assets', true, 1048576, array['image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;

create policy school_assets_read on storage.objects for select using (bucket_id = 'school-assets');
create policy school_assets_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'school-assets' and has_role(((storage.foldername(name))[1])::uuid, array['owner']));
create policy school_assets_update on storage.objects for update to authenticated
  using (bucket_id = 'school-assets' and has_role(((storage.foldername(name))[1])::uuid, array['owner']));
