// A parent starts a Paystack payment for one child. We record it as waiting, then Paystack's webhook confirms it.
// Deploy: supabase functions deploy paystack-pay      Secret: LOGIN_DOMAIN (used for Paystack's required email)
import { clients, cors, json, newRef, paystack } from '../_shared/paystack.ts';
import { checkAmount, checkAmountWithPending, PENDING_WINDOW_MINUTES } from '../_shared/limits.ts';
import { commissionKobo, SUB_PREFIX } from '../_shared/subaccount.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { caller, admin } = clients(req);
    const { data: u } = await caller.auth.getUser();
    if (!u.user) return json({ error: 'Please log in again.' }, 401);
    const b = await req.json();
    const amount = Number(b.amount);
    if (checkAmount(amount, Number.MAX_SAFE_INTEGER) !== null) return json({ error: 'Enter an amount of at least ₦100.' }, 400);

    const { data: st } = await caller.from('students').select('id,school_id,full_name').eq('id', b.student_id).maybeSingle();
    if (!st) return json({ error: 'Child not found.' }, 404);
    if ((await caller.rpc('is_family', { sid: st.school_id })).data !== true) return json({ error: 'Only a parent can pay here.' }, 403);
    if ((await caller.rpc('school_writable', { sid: st.school_id })).data !== true) return json({ error: 'This school cannot take payments right now.' }, 403);

    const { data: school } = await admin.from('schools').select('paystack_enabled,paystack_subaccount_enabled,current_session,current_term').eq('id', st.school_id).single();
    const { data: sec } = await admin.from('school_secrets').select('paystack_secret').eq('school_id', st.school_id).maybeSingle();
    // The school's own Paystack comes first. Otherwise a subaccount, if the platform has opened them and this school's account was approved.
    const ownKeys = Boolean(school?.paystack_enabled && sec);
    let subCode: string | null = null; let secret = sec?.paystack_secret ?? '';
    if (!ownKeys && school?.paystack_subaccount_enabled && (await admin.rpc('subaccounts_open')).data === true) {
      const { data: pa } = await admin.from('payout_accounts').select('subaccount_code').eq('school_id', st.school_id).eq('status', 'active').maybeSingle();
      secret = Deno.env.get('PLATFORM_PAYSTACK_SECRET') ?? ''; subCode = secret ? (pa?.subaccount_code ?? null) : null;
    }
    if (!ownKeys && !subCode) return json({ error: 'This school has not switched on online payment.' }, 400);

    // never take more than the pupil owes this term (the same formula the apps use: issued invoice, discounts, balance brought forward, confirmed payments)
    const { data: owed, error: owedErr } = await admin.rpc('student_balance', { p_student: st.id, p_session: school.current_session, p_term: school.current_term });
    if (owedErr || typeof owed !== 'number') return json({ error: 'Could not check the balance. Please try again.' }, 500);
    // online payments the parent started but has not finished also count, so two of them cannot together go past the balance
    const since = new Date(Date.now() - PENDING_WINDOW_MINUTES * 60_000).toISOString();
    const { data: waiting } = await admin.from('payments').select('amount').eq('student_id', st.id).eq('method', 'paystack').eq('status', 'awaiting').eq('session', school.current_session).eq('term', school.current_term).gte('created_at', since);
    const pending = ((waiting ?? []) as { amount: number }[]).reduce((t, x) => t + Number(x.amount), 0);
    const tooMuch = checkAmountWithPending(amount, owed, pending);
    if (tooMuch) return json({ error: tooMuch }, 400);

    const reference = newRef(subCode ? SUB_PREFIX : 'GF');
    const ins = await admin.from('payments').insert({ school_id: st.school_id, student_id: st.id, amount, method: 'paystack', status: 'awaiting',
      reference, session: school.current_session, term: school.current_term, created_by: u.user.id });
    if (ins.error) return json({ error: 'Could not start the payment.' }, 500);

    const domain = Deno.env.get('LOGIN_DOMAIN') ?? 'example.com';
    // Subaccount payments: the school pays Paystack's fee (bearer: subaccount) and Gradeva keeps its percentage, set on the admin page.
    const pct = subCode ? Number((await admin.from('platform_settings').select('value').eq('key', 'paystack_commission_percent').maybeSingle()).data?.value ?? 0) : 0;
    const split = subCode ? { subaccount: subCode, bearer: 'subaccount', transaction_charge: commissionKobo(amount, pct) } : {};
    const init = await paystack(secret, '/transaction/initialize', {
      email: `parent-${st.id.slice(0, 8)}@${domain}`, amount: amount * 100, reference, currency: 'NGN',
      callback_url: String(b.return_url ?? ''), metadata: { student_id: st.id, school_id: st.school_id }, ...split,
    });
    if (!init.status) return json({ error: 'Paystack could not start this payment. Please try again.' }, 502);
    return json({ url: init.data.authorization_url, reference });
  } catch (_e) {
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});
