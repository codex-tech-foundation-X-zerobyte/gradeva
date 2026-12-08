-- Security review fixes.

-- 1. A school owner could edit their own plan end date or Paystack switch straight through the API (the owner update policy allows any column).
--    Only the platform, or our own server functions, may change them.
create or replace function schools_guard() returns trigger language plpgsql as $$
begin
  if not is_platform_admin() and (
       new.status is distinct from old.status or new.plan_id is distinct from old.plan_id
    or new.trial_ends_at is distinct from old.trial_ends_at or new.approved_at is distinct from old.approved_at
    or new.setup_completed_at is distinct from old.setup_completed_at or new.slug is distinct from old.slug
    or new.owner_id is distinct from old.owner_id
    or new.paid_until is distinct from old.paid_until
    or new.paystack_enabled is distinct from old.paystack_enabled
    or new.paystack_public_key is distinct from old.paystack_public_key) then
    -- owners may change name, state, logo and colours only; trusted functions run as definer and are exempt
    if current_user = 'authenticated' then raise exception 'only the platform can change that'; end if;
  end if;
  return new;
end $$;

-- 2. Payments (and so receipts) could be written straight into the table by a bursar, including fake "paystack" payments.
--    Every real change already goes through a function (record_payment, submit_payment_proof, confirm_payment, reverse_payment,
--    and the Paystack functions), so the direct write paths are removed. Reading is unchanged.
drop policy if exists pay_insert_office on payments;
drop policy if exists pay_insert_parent on payments;
drop policy if exists pay_update on payments;
