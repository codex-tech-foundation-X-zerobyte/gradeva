\set S '10000000-0000-0000-0000-000000000001'
\set OWN '00000000-0000-0000-0000-0000000000d1'
\set TCH '00000000-0000-0000-0000-0000000000d2'
\echo === 1 the flag is OFF by default: the proprietor cannot request a payout account yet
set role authenticated; select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select subaccounts_open() as open_by_default;
select request_payout_account(:'S','058','GTBank','0123456789','Alpha School');
reset role;
\echo === 2 flag on: the proprietor requests. A teacher cannot. A bad account number or bank code is refused by the database
update platform_settings set value = 'true' where key = 'paystack_subaccounts_on';
set role authenticated; select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select request_payout_account(:'S','058','GTBank','0123456789','Alpha School');
select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select request_payout_account(:'S','058','GTBank','12345','Alpha School');
select request_payout_account(:'S','ABC','GTBank','0123456789','Alpha School');
select request_payout_account(:'S','058','GTBank','0123456789','Alpha School');
select status, account_number from payout_accounts;
\echo === 3 the proprietor cannot approve their own request or switch the school flag; nobody signed in can run finish_payout_account
select finish_payout_account(:'S', true, 'ACCT_x', null);
update schools set paystack_subaccount_enabled = true where id = :'S';
reset role;
select paystack_subaccount_enabled as still_off from schools where id = :'S';
\echo === 4 only the proprietor reads the bank details; a teacher sees nothing
set role authenticated; select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select count(*) as owner_sees from payout_accounts;
select set_config('request.jwt.claim.sub',:'TCH',false) \gset
select count(*) as teacher_sees_none from payout_accounts;
reset role;
\echo === 5 the edge function (service role) approves: the account goes active with its code and the school flag turns on. A second approval is refused
set role service_role; select finish_payout_account(:'S', true, 'ACCT_abc123', null); reset role;
select status, subaccount_code from payout_accounts; select paystack_subaccount_enabled as now_on from schools where id = :'S';
set role service_role; select finish_payout_account(:'S', true, 'ACCT_zzz', null); reset role;
\echo === 6 an active account cannot be replaced by a new request (contact support); rejecting needs a reason
set role authenticated; select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select request_payout_account(:'S','044','Access','0987654321','Alpha School');
reset role;
update payout_accounts set status = 'requested', subaccount_code = null where school_id = :'S'; update schools set paystack_subaccount_enabled = false where id = :'S';
set role service_role; select finish_payout_account(:'S', false, null, ''); select finish_payout_account(:'S', false, null, 'Name does not match'); reset role;
select status, reject_reason from payout_accounts; select paystack_subaccount_enabled as off_after_reject from schools where id = :'S';
\echo === 7 after a rejection the proprietor can ask again, and the old reason is cleared
set role authenticated; select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select request_payout_account(:'S','044','Access','0987654321','Alpha School'); reset role;
select status, reject_reason, bank_name from payout_accounts;
\echo === 8 a request is refused when the school is read-only (trial ended)
update schools set trial_ends_at = now() - interval '1 day' where id = :'S';
set role authenticated; select set_config('request.jwt.claim.sub',:'OWN',false) \gset
select request_payout_account(:'S','044','Access','0987654321','Alpha School'); reset role;
