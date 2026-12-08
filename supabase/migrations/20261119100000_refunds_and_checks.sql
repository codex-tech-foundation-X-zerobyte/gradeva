-- Refunds, manual Paystack checks, and plan-end handling.

alter table payments add column refunded_at timestamptz, add column refund_note text;

-- A Paystack payment is confirmed only by Paystack's own message, never by hand.
create or replace function confirm_payment(pid uuid) returns void language plpgsql security definer set search_path = public as $$
declare p payments;
begin
  select * into p from payments where id = pid;
  if p.id is null or not has_role(p.school_id, array['owner','bursar']) then raise exception 'not allowed'; end if;
  if not school_writable(p.school_id) then raise exception 'this school is read-only'; end if;
  if p.status <> 'awaiting' then raise exception 'this payment is already dealt with'; end if;
  if p.method = 'paystack' then raise exception 'paystack payments are confirmed by paystack'; end if;
  update payments set status = 'confirmed', confirmed_by = auth.uid(), receipt_no = next_receipt_no(p.school_id) where id = pid;
end $$;

-- The platform list now shows when a school's paid period ends.
drop function admin_schools();
create function admin_schools()
returns table (id uuid, name text, slug text, state text, type text, status text, plan_id uuid, plan_name text,
               approved_at timestamptz, setup_completed_at timestamptz, trial_ends_at timestamptz, created_at timestamptz,
               owner_email text, student_count bigint, paid_until timestamptz)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not is_platform_admin() then raise exception 'not allowed'; end if;
  return query
    select s.id, s.name, s.slug, s.state, s.type, s.status, s.plan_id, p.name, s.approved_at, s.setup_completed_at,
           s.trial_ends_at, s.created_at, u.email::text,
           (select count(*) from students st where st.school_id = s.id), s.paid_until
      from schools s
      left join plans p on p.id = s.plan_id
      left join auth.users u on u.id = s.owner_id
     order by s.created_at desc;
end $$;
grant execute on function admin_schools() to authenticated;
