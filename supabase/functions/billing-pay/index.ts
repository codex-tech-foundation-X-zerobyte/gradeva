// A school owner pays Gradeva for a plan, using the PLATFORM's Paystack account.
// Deploy: supabase functions deploy billing-pay      Secrets: PLATFORM_PAYSTACK_SECRET, LOGIN_DOMAIN
import { clients, cors, json, logError, newRef, paystack } from '../_shared/paystack.ts';
import { safeReturnUrl } from '../_shared/urls.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const secret = Deno.env.get('PLATFORM_PAYSTACK_SECRET');
    if (!secret) return json({ error: 'Billing is not switched on yet.' }, 503);
    const { caller, admin } = clients(req);
    const { data: u } = await caller.auth.getUser();
    if (!u.user) return json({ error: 'Please log in again.' }, 401);
    const b = await req.json();
    const sid: string = b.school_id;
    if ((await caller.rpc('has_role', { sid, roles: ['owner'] })).data !== true) return json({ error: 'Only the proprietor can pay.' }, 403);
    if (!['term', 'year'].includes(b.period)) return json({ error: 'Choose per term or per year.' }, 400);

    const { data: plan } = await admin.from('plans').select('id,name,price_term,price_year,active').eq('id', b.plan_id).maybeSingle();
    if (!plan?.active) return json({ error: 'That plan is not available.' }, 400);
    const amount = b.period === 'year' ? plan.price_year : plan.price_term;
    const { count } = await admin.from('students').select('id', { count: 'exact', head: true }).eq('school_id', sid);
    const { data: limit } = await admin.from('plans').select('student_limit').eq('id', plan.id).single();
    if ((count ?? 0) > (limit?.student_limit ?? 0)) return json({ error: `You have more pupils than the ${plan.name} plan allows. Choose a bigger plan.` }, 400);

    const returnUrl = safeReturnUrl(b.return_url, req.headers.get('origin'), Deno.env.get('ALLOWED_ORIGIN_SUFFIX') ?? '');
    const reference = newRef('GB');
    const ins = await admin.from('billing_payments').insert({ school_id: sid, plan_id: plan.id, period: b.period, amount, reference });
    if (ins.error) return json({ error: 'Could not start the payment.' }, 500);
    const init = await paystack(secret, '/transaction/initialize', {
      email: u.user.email ?? `owner-${sid.slice(0, 8)}@${Deno.env.get('LOGIN_DOMAIN') ?? 'example.com'}`, amount: amount * 100, reference, currency: 'NGN',
      ...(returnUrl ? { callback_url: returnUrl } : {}), metadata: { school_id: sid, plan_id: plan.id, period: b.period },
    });
    if (!init.status) return json({ error: 'Paystack could not start this payment. Please try again.' }, 502);
    return json({ url: init.data.authorization_url, reference });
  } catch (e) {
    logError('billing-pay', e);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});
