-- Paystack: parents pay school fees (each school's own Paystack account) and schools pay Gradeva (the platform's account).

alter table payments drop constraint payments_method_check;
alter table payments add constraint payments_method_check check (method in ('transfer','cash','pos','paystack'));
alter table payments add column reference text unique;

alter table schools add column paystack_public_key text, add column paystack_enabled boolean not null default false, add column paid_until timestamptz;

-- The secret key lives here and nowhere else. RLS on with no policy: only server functions using the service key can read it.
create table school_secrets (school_id uuid primary key references schools(id) on delete cascade, paystack_secret text not null);
alter table school_secrets enable row level security;
revoke all on school_secrets from anon, authenticated;

create table billing_payments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  plan_id uuid not null references plans(id),
  period text not null check (period in ('term','year')),
  amount int not null check (amount > 0),
  reference text not null unique,
  status text not null default 'awaiting' check (status in ('awaiting','paid')),
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
alter table billing_payments enable row level security;
create policy billing_read on billing_payments for select using (has_role(school_id, array['owner']) or is_platform_admin());

-- A school that paid for a period stays writable until that period ends.
create or replace function school_writable(sid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from schools s where s.id = sid
     and (s.status = 'pending'
          or (s.status = 'active' and (s.paid_until is null or s.paid_until > now()))
          or (s.status = 'trial' and s.trial_ends_at > now()))) $$;

-- Called only by the webhook function (service key). Safe to call twice.
create function confirm_paystack(p_ref text, p_paid int) returns text language plpgsql security definer set search_path = public as $$
declare p payments;
begin
  select * into p from payments where reference = p_ref for update;
  if p.id is null then return 'unknown'; end if;
  if p.status = 'confirmed' then return 'already'; end if;
  if p_paid < p.amount then return 'amount_mismatch'; end if;
  update payments set status = 'confirmed', receipt_no = next_receipt_no(p.school_id) where id = p.id;
  return 'confirmed';
end $$;

create function confirm_billing(p_ref text, p_paid int) returns text language plpgsql security definer set search_path = public as $$
declare b billing_payments; s schools;
begin
  select * into b from billing_payments where reference = p_ref for update;
  if b.id is null then return 'unknown'; end if;
  if b.status = 'paid' then return 'already'; end if;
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

-- Parents and staff also learn whether online payment is switched on.
create or replace function get_payment_info(sid uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_staff(sid) or is_family(sid)) then raise exception 'not allowed'; end if;
  return (select jsonb_build_object('name', s.name, 'current_session', s.current_session, 'current_term', s.current_term,
            'payment_methods', s.payment_methods, 'paystack_enabled', s.paystack_enabled)
            from schools s where s.id = sid);
end $$;
