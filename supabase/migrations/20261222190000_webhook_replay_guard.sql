-- Webhook replay guard (security audit 2026-12-22): Paystack signatures carry
-- no timestamp, so a genuine charge.success can be resent. Re-verifying with
-- Paystack still says "success" after a refund, so confirming must only ever
-- move a payment out of 'awaiting'. Before this, confirm_paystack guarded
-- only 'confirmed', so replaying a webhook after a full refund/reversal
-- re-confirmed the payment and issued a fresh receipt.

create or replace function confirm_paystack(p_ref text, p_paid int) returns text language plpgsql security definer set search_path = public as $$
declare p payments;
begin
  select * into p from payments where reference = p_ref for update;
  if p.id is null then return 'unknown'; end if;
  if p.status <> 'awaiting' then return 'already'; end if; -- confirmed or reversed: never settle twice
  if p_paid < p.amount then return 'amount_mismatch'; end if;
  update payments set status = 'confirmed', receipt_no = next_receipt_no(p.school_id) where id = p.id;
  return 'confirmed';
end $$;

create or replace function confirm_billing(p_ref text, p_paid int) returns text language plpgsql security definer set search_path = public as $$
declare b billing_payments; s schools;
begin
  select * into b from billing_payments where reference = p_ref for update;
  if b.id is null then return 'unknown'; end if;
  if b.status <> 'awaiting' then return 'already'; end if; -- paid: paid_until must not extend twice
  if p_paid < b.amount then return 'amount_mismatch'; end if;
  select * into s from schools where id = b.school_id;
  update billing_payments set status = 'paid', paid_at = now() where id = b.id;
  update schools set status = 'active', plan_id = b.plan_id, approved_at = coalesce(approved_at, now()),
    paid_until = greatest(coalesce(paid_until, now()), now()) + (case b.period when 'year' then interval '1 year' else interval '4 months' end)
    where id = b.school_id;
  insert into audit_log (school_id, action, detail) values (b.school_id, 'school:paid', jsonb_build_object('plan_id', b.plan_id, 'period', b.period, 'ref', p_ref));
  return 'paid';
end $$;

revoke execute on function confirm_paystack(text,int), confirm_billing(text,int) from public, anon, authenticated;
grant execute on function confirm_paystack(text,int), confirm_billing(text,int) to service_role;
