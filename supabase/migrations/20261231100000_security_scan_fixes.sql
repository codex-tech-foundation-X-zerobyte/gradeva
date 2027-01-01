-- Gradeva security scan 31 Dec 2026 — approved by Samuel and applied live 1 Jan 2027.
-- After applying any section, re-run the app smoke checks (sign-in, pricing
-- page as a visitor, payment-proof upload, scores entry, notifications bell).

begin;

-- ---------------------------------------------------------------------------
-- 1. Excess table grants (defence in depth)
-- Supabase's defaults gave anon and authenticated ALL privileges (including
-- TRUNCATE, REFERENCES, TRIGGER) on 45 public tables. RLS blocks row access,
-- and PostgREST cannot issue TRUNCATE, so this is not exploitable through the
-- API today — but TRUNCATE ignores RLS, so the grant should not exist.
-- Anon only needs to read the public pricing tables (plans, packs); every
-- other public read goes through SECURITY DEFINER RPCs (get_school_public,
-- search_schools, get_apply_info, slug_available, entrance_*).
-- ---------------------------------------------------------------------------
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('revoke truncate, references, trigger on public.%I from anon, authenticated', t.tablename);
    execute format('revoke all on public.%I from anon', t.tablename);
  end loop;
end $$;
grant select on public.plans, public.packs to anon;

-- Future tables created by postgres in public should not re-acquire the excess.
alter default privileges for role postgres in schema public
  revoke truncate, references, trigger on tables from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. payment-proofs upload cap counted the wrong rows
-- proofs_insert's count subquery compared each stored object to itself, so it
-- counted EVERY payment proof on the platform: after 60 proofs in total, no
-- parent anywhere could upload another. Compare against the new object's
-- school/student folders instead (the intended per-pupil cap).
-- ---------------------------------------------------------------------------
drop policy proofs_insert on storage.objects;
create policy proofs_insert on storage.objects for insert to authenticated
with check (
  bucket_id = 'payment-proofs'
  and array_length(storage.foldername(name), 1) = 2
  and is_parent_of(((storage.foldername(name))[2])::uuid)
  and exists (select 1 from students s
              where s.id = ((storage.foldername(objects.name))[2])::uuid
                and s.school_id = ((storage.foldername(objects.name))[1])::uuid)
  and school_writable(((storage.foldername(name))[1])::uuid)
  and (select count(*) from storage.objects o
       where o.bucket_id = 'payment-proofs'
         and (storage.foldername(o.name))[1] = (storage.foldername(objects.name))[1]
         and (storage.foldername(o.name))[2] = (storage.foldername(objects.name))[2]) < 60
);

-- School logos: only while the school is writable (a read-only/expired school
-- should not keep changing its public assets).
drop policy school_assets_insert on storage.objects;
create policy school_assets_insert on storage.objects for insert to authenticated
with check (bucket_id = 'school-assets'
            and has_role(((storage.foldername(name))[1])::uuid, array['owner'])
            and school_writable(((storage.foldername(name))[1])::uuid));
drop policy school_assets_update on storage.objects;
create policy school_assets_update on storage.objects for update to authenticated
using (bucket_id = 'school-assets'
       and has_role(((storage.foldername(name))[1])::uuid, array['owner'])
       and school_writable(((storage.foldername(name))[1])::uuid))
with check (bucket_id = 'school-assets'
            and has_role(((storage.foldername(name))[1])::uuid, array['owner'])
            and school_writable(((storage.foldername(name))[1])::uuid));

-- ---------------------------------------------------------------------------
-- 3. UPDATE policies whose WITH CHECK was weaker than their USING
-- The row could be edited into a state the editor could not have created
-- (e.g. after the school went read-only, or moved between schools where the
-- user holds roles in both). Same-school triggers already block most moves;
-- this closes the read-only gap.
-- ---------------------------------------------------------------------------
alter policy scores_update_principal on public.scores
  with check (has_role(school_id, array['principal','owner']) and school_writable(school_id));
alter policy scores_update_teacher on public.scores
  with check (status in ('draft','submitted')
              and has_role(school_id, array['teacher'])
              and teaches_subject(school_id, class_id, subject)
              and school_writable(school_id));
alter policy cbt_exams_update on public.cbt_exams
  with check (cbt_can_manage(school_id, class_id, subject)
              and state in ('draft','ready')
              and school_writable(school_id));
alter policy lp_update on public.lesson_plans
  with check (user_id = auth.uid()
              and teaches_class(school_id, class_id)
              and status in ('draft','sent')
              and principal_note is null and seen_at is null
              and school_writable(school_id));
alter policy hw_update on public.homework
  with check (school_writable(school_id)
              and (created_by = auth.uid() or has_role(school_id, array['owner','principal'])));

-- ---------------------------------------------------------------------------
-- 4. Notifications: a user may mark their own notification read, nothing else
-- Today notif_update lets the owner rewrite title/body/link of their own
-- notifications (self-deception only, but it also fakes platform messages in
-- screenshots/support disputes). Column-level grant limits it to read_at.
-- ---------------------------------------------------------------------------
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- 5. schools_guard: respect the platform role split on direct updates
-- schools_update lets ANY platform admin (super/billing/support) update a
-- school row, and the guard lets any platform admin change status, plan_id
-- and paid_until — so a support account could activate a school or extend
-- paid_until directly, bypassing activate_school (super/billing only).
-- Money/plan columns now need super or billing; approval/suspension columns
-- need super or support (matching approve_school/reject_school).
-- Service-role and SECURITY DEFINER RPC paths (current_user <> 'authenticated')
-- are unchanged.
-- ---------------------------------------------------------------------------
create or replace function public.schools_guard() returns trigger
language plpgsql
as $function$
begin
  if current_user = 'authenticated' then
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
      raise exception 'only the platform can change that';
    end if;
    if is_platform_admin() and not is_super() then
      if (new.plan_id is distinct from old.plan_id or new.paid_until is distinct from old.paid_until)
         and not platform_role_in(array['billing']) then
        raise exception 'only billing can change the plan or paid-until date';
      end if;
      if (new.approved_at is distinct from old.approved_at
          or (new.status is distinct from old.status and new.status in ('suspended','pending')))
         and not platform_role_in(array['support']) then
        raise exception 'only support can approve or suspend a school';
      end if;
    end if;
  end if;
  return new;
end $function$;

commit;
