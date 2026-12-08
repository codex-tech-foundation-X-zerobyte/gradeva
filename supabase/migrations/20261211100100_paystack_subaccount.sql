-- Paystack subaccount flow: parents pay one Gradeva Paystack account and Paystack settles to the school's bank.
-- Built but OFF: the platform flag below stays 'false' until the owner's CAC registration is done and he switches it on.

insert into platform_settings values ('paystack_subaccounts_on', 'false');
alter table platform_settings add constraint ps_subaccounts_ok check (key <> 'paystack_subaccounts_on' or value in ('true','false'));

create table payout_accounts (
  school_id uuid primary key references schools(id) on delete cascade,
  bank_code text not null check (bank_code ~ '^[0-9]{3,6}$'),
  bank_name text not null check (length(trim(bank_name)) between 2 and 80),
  account_number text not null check (account_number ~ '^[0-9]{10}$'),
  account_name text not null check (length(trim(account_name)) between 2 and 120),
  status text not null default 'requested' check (status in ('requested','active','rejected')),
  subaccount_code text,
  reject_reason text,
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  check (status <> 'active' or subaccount_code is not null)
);
alter table payout_accounts enable row level security;
-- Only the proprietor and the platform can read bank details. Nobody writes directly: requests go through request_payout_account, decisions through the edge function.
create policy payout_read on payout_accounts for select using (is_super() or has_role(school_id, array['owner']));
grant select on payout_accounts to authenticated;
create trigger audit_payout_accounts after insert or update on payout_accounts for each row execute function audit_row();

-- Is the feature open at all? Signed-in staff can ask; the apps show a "coming soon" card when it is not.
create function subaccounts_open() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select value = 'true' from platform_settings where key = 'paystack_subaccounts_on'), false) $$;
grant execute on function subaccounts_open() to authenticated;

create function request_payout_account(p_school uuid, p_bank_code text, p_bank_name text, p_account_number text, p_account_name text) returns void
language plpgsql security definer set search_path = public as $$
declare cur payout_accounts;
begin
  if not has_role(p_school, array['owner']) then raise exception 'only the proprietor can do that'; end if;
  if not school_writable(p_school) then raise exception 'this school is read-only'; end if;
  if not subaccounts_open() then raise exception 'subaccounts are not open yet'; end if;
  select * into cur from payout_accounts where school_id = p_school;
  if cur.status = 'active' then raise exception 'a payout account is already active: contact support to change it'; end if;
  insert into payout_accounts (school_id, bank_code, bank_name, account_number, account_name, status, requested_at)
    values (p_school, trim(p_bank_code), trim(p_bank_name), trim(p_account_number), trim(p_account_name), 'requested', now())
  on conflict (school_id) do update set bank_code = excluded.bank_code, bank_name = excluded.bank_name, account_number = excluded.account_number,
    account_name = excluded.account_name, status = 'requested', reject_reason = null, decided_at = null, requested_at = now();
end $$;
grant execute on function request_payout_account(uuid, text, text, text, text) to authenticated;

-- Called only by the paystack-subaccount edge function after it has checked the caller is the super admin and has talked to Paystack.
create function finish_payout_account(p_school uuid, p_grant boolean, p_code text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_grant and coalesce(trim(p_code), '') = '' then raise exception 'a subaccount code is needed'; end if;
  if not p_grant and coalesce(trim(p_reason), '') = '' then raise exception 'give a reason'; end if;
  update payout_accounts set status = case when p_grant then 'active' else 'rejected' end, subaccount_code = case when p_grant then trim(p_code) else null end,
    reject_reason = case when p_grant then null else left(trim(p_reason), 300) end, decided_at = now()
   where school_id = p_school and status = 'requested';
  if not found then raise exception 'there is no waiting request for this school'; end if;
  update schools set paystack_subaccount_enabled = p_grant where id = p_school;
end $$;
revoke all on function finish_payout_account(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function finish_payout_account(uuid, boolean, text, text) to service_role;
