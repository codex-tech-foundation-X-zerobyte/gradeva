-- Plans carry AI credit and storage. Packs are bought on top and never expire.
-- Everything here is edited by the super admin; nothing is fixed in code.
alter table plans
  add column ai_credit_naira int not null default 0 check (ai_credit_naira >= 0),
  add column storage_gb int not null default 1 check (storage_gb >= 0);

-- Packs a school can buy when its plan credit or storage runs out.
create table packs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('ai','storage')),
  name text not null,
  amount int not null check (amount > 0),          -- naira of AI credit, or GB of storage
  price_naira int not null check (price_naira >= 0),
  active boolean not null default true,
  sort int not null default 0
);
alter table packs enable row level security;
create policy packs_read on packs for select using (true);
create policy packs_write on packs for all using (is_super()) with check (is_super());
grant select on packs to anon, authenticated;
grant insert, update, delete on packs to authenticated;

-- What each school bought or used. Plan credit and storage are read from the plan; this holds packs and usage.
create table credit_ledger (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  kind text not null check (kind in ('ai','storage')),
  delta int not null,                               -- positive: pack bought. negative: used.
  reason text not null,
  created_at timestamptz not null default now()
);
create index credit_ledger_school on credit_ledger (school_id, kind);
alter table credit_ledger enable row level security;
create policy ledger_read on credit_ledger for select using (is_super() or school_id in (select school_id from members where user_id = auth.uid() and role = 'owner'));
grant select on credit_ledger to authenticated;

-- Our share of each Paystack payment, in percent. Edited on the admin page. The school pays Paystack's own fee.
insert into platform_settings values ('paystack_commission_percent', '0');
alter table platform_settings add constraint ps_commission_ok
  check (key <> 'paystack_commission_percent' or value ~ '^(100(\.0{1,2})?|[0-9]{1,2}(\.[0-9]{1,2})?)$');

-- Payment methods are optional per school: own Paystack, a Paystack subaccount, or its own bank account (offline).
alter table schools add column paystack_subaccount_enabled boolean not null default false;

insert into packs (kind, name, amount, price_naira, sort) values
  ('ai', 'AI pack 1', 5000, 0, 1), ('ai', 'AI pack 2', 20000, 0, 2), ('storage', 'Storage pack 1', 5, 0, 3);

-- A subaccount moves real money, so only the platform can switch it on (after the bank account is checked), like own Paystack keys.
create or replace function schools_guard() returns trigger language plpgsql as $$
begin
  if not is_platform_admin() and (
       new.status is distinct from old.status or new.plan_id is distinct from old.plan_id
    or new.trial_ends_at is distinct from old.trial_ends_at or new.approved_at is distinct from old.approved_at
    or new.setup_completed_at is distinct from old.setup_completed_at or new.slug is distinct from old.slug
    or new.owner_id is distinct from old.owner_id
    or new.paid_until is distinct from old.paid_until
    or new.paystack_enabled is distinct from old.paystack_enabled
    or new.paystack_subaccount_enabled is distinct from old.paystack_subaccount_enabled
    or new.paystack_public_key is distinct from old.paystack_public_key) then
    if current_user = 'authenticated' then raise exception 'only the platform can change that'; end if;
  end if;
  return new;
end $$;
