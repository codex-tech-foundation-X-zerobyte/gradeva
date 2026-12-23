// Paystack subaccounts for schools. Uses Gradeva's own Paystack account (secret PLATFORM_PAYSTACK_SECRET).
// Deploy: supabase functions deploy paystack-subaccount
// Actions: banks (the proprietor picks a bank), approve and reject (super admin only).
// Off until the super admin sets the "paystack_subaccounts_on" setting to true.
import { clients, cors, json, logError, paystack } from '../_shared/paystack.ts';
import { namesLookAlike, validAccountNumber } from '../_shared/subaccount.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { caller, admin } = clients(req);
    const { data: u } = await caller.auth.getUser();
    if (!u.user) return json({ error: 'Please log in again.' }, 401);
    const secret = Deno.env.get('PLATFORM_PAYSTACK_SECRET');
    if (!secret || (await caller.rpc('subaccounts_open')).data !== true) return json({ error: 'Payout accounts are not open yet.' }, 503);
    const b = await req.json();

    if (b.action === 'banks') {
      // the list costs a call on Gradeva's Paystack account, so only proprietors (who need it) and the platform team may ask
      const owns = ((await caller.from('members').select('school_id').eq('role', 'owner').eq('active', true).limit(1)).data ?? []).length > 0;
      if (!owns && (await caller.rpc('is_super')).data !== true) return json({ error: 'Only a proprietor can do that.' }, 403);
      const r = await paystack(secret, '/bank?country=nigeria&perPage=200&use_cursor=false');
      if (!r.status || !Array.isArray(r.data)) return json({ error: 'Could not load the list of banks. Try again.' }, 502);
      return json({ banks: (r.data as unknown as { name: string; code: string; active?: boolean }[]).filter((x) => x.active !== false).map((x) => ({ name: x.name, code: x.code })) });
    }

    if (!(await caller.rpc('is_super')).data) return json({ error: 'Only the platform team can do that.' }, 403);
    const sid = String(b.school_id ?? '');
    const { data: acct } = await admin.from('payout_accounts').select('*').eq('school_id', sid).eq('status', 'requested').maybeSingle();
    if (!acct) return json({ error: 'There is no waiting request for this school.' }, 404);

    if (b.action === 'reject') {
      const { error } = await admin.rpc('finish_payout_account', { p_school: sid, p_grant: false, p_code: null, p_reason: String(b.reason ?? '') });
      return error ? json({ error: 'Give a reason for rejecting.' }, 400) : json({ ok: true });
    }
    if (b.action !== 'approve') return json({ error: 'Unknown action.' }, 400);
    if (!validAccountNumber(acct.account_number)) return json({ error: 'The account number is not valid.' }, 400);
    if (!/^[0-9]{3,6}$/.test(String(acct.bank_code))) return json({ error: 'The bank is not valid. Ask the school to choose it again.' }, 400);

    // 1. ask the bank who owns the account. If the name does not look like the school, a person must confirm with override.
    const res = await paystack(secret, `/bank/resolve?account_number=${acct.account_number}&bank_code=${acct.bank_code}`);
    if (!res.status) return json({ error: 'The bank could not confirm this account. Check the account number and bank.' }, 400);
    const bankName = String(res.data.account_name ?? '');
    const { data: school } = await admin.from('schools').select('name').eq('id', sid).single();
    if (!b.override && !(namesLookAlike(bankName, acct.account_name) || namesLookAlike(bankName, school?.name ?? ''))) {
      return json({ error: `The bank says this account belongs to "${bankName}", which does not look like "${acct.account_name}" or the school. Check with the school, then approve again with Override if it is right.`, bank_name: bankName }, 409);
    }
    // 2. create the subaccount. The percentage is our share; the commission on each payment is set again at payment time from the admin page.
    const pct = Number((await admin.from('platform_settings').select('value').eq('key', 'paystack_commission_percent').maybeSingle()).data?.value ?? 0);
    const made = await paystack(secret, '/subaccount', { business_name: school?.name ?? acct.account_name, settlement_bank: acct.bank_code, account_number: acct.account_number, percentage_charge: pct });
    const code = String(made.data?.subaccount_code ?? '');
    if (!made.status || !code) return json({ error: 'Paystack could not create the subaccount. Nothing was changed.' }, 502);
    const { error } = await admin.rpc('finish_payout_account', { p_school: sid, p_grant: true, p_code: code, p_reason: null });
    if (error) return json({ error: 'The subaccount was created at Paystack but could not be saved. Contact the developer with this code: ' + code }, 500);
    return json({ ok: true, bank_name: bankName });
  } catch (e) {
    logError('paystack-subaccount', e);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});
