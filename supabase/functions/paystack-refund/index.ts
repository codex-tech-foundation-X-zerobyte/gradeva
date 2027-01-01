// The bursar or proprietor refunds a Paystack payment, in full or in part. Paystack is asked first. A full refund reverses the payment in Gradeva;
// a part refund lowers the payment's amount and keeps the receipt.
// Deploy: supabase functions deploy paystack-refund
import { clients, cors, json, logError, paystack, schoolSecret } from '../_shared/paystack.ts';
import { settlesWithPlatform } from '../_shared/subaccount.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { caller, admin } = clients(req);
    const { data: u } = await caller.auth.getUser();
    if (!u.user) return json({ error: 'Please log in again.' }, 401);
    const b = await req.json();
    const reason = String(b.reason ?? '').trim();
    if (reason.length < 5) return json({ error: 'Please give a reason of at least 5 letters.' }, 400);

    const { data: p } = await admin.from('payments').select('id,school_id,reference,method,status,amount,refunded_at,refunded_amount,refund_note').eq('id', b.payment_id).maybeSingle();
    if (!p || p.method !== 'paystack' || !p.reference) return json({ error: 'Payment not found.' }, 404);
    if ((await caller.rpc('has_role', { sid: p.school_id, roles: ['owner', 'bursar'] })).data !== true) return json({ error: 'Not allowed.' }, 403);
    if ((await caller.rpc('school_writable', { sid: p.school_id })).data !== true) return json({ error: 'This school is read-only.' }, 403);
    if (p.status !== 'confirmed' || p.refunded_at) return json({ error: 'Only a confirmed payment that was not refunded can be refunded.' }, 400);

    // payments made through Gradeva's own Paystack account (GS-) are refunded with that account's key, the school's own with the school's key
    const secret = settlesWithPlatform(p.reference) ? Deno.env.get('PLATFORM_PAYSTACK_SECRET') : await schoolSecret(admin, p.school_id);
    if (!secret) return json({ error: settlesWithPlatform(p.reference) ? 'Refunds through Gradeva are not switched on yet.' : 'No Paystack key saved for this school.' }, 400);

    const amount = b.amount === undefined || b.amount === null ? p.amount : Number(b.amount);
    if (!Number.isInteger(amount) || amount < 1 || amount > p.amount) return json({ error: `Enter an amount from ₦1 to ₦${p.amount}.` }, 400);
    const full = amount === p.amount;

    // Claim the refund in the database BEFORE asking Paystack, with a
    // conditional update that only succeeds if the row is still exactly as we
    // read it. Two refund taps at the same moment cannot both pass: the second
    // claim matches no row and stops here, so Paystack is never asked twice.
    const claim = await admin.from('payments').update(full ? { refunded_at: new Date().toISOString(), refunded_amount: p.refunded_amount + amount, refund_note: reason }
      : { amount: p.amount - amount, refunded_amount: p.refunded_amount + amount, refund_note: reason })
      .eq('id', p.id).eq('amount', p.amount).is('refunded_at', null).select('id');
    if (claim.error || !claim.data?.length) return json({ error: 'This payment is already being refunded. Please check it again in a moment.' }, 409);

    const r = await paystack(secret, '/refund', { transaction: p.reference, amount: amount * 100, merchant_note: reason });
    if (!r.status) {
      // Paystack refused: put the row back exactly as it was.
      await admin.from('payments').update({ amount: p.amount, refunded_at: null, refunded_amount: p.refunded_amount, refund_note: p.refund_note }).eq('id', p.id);
      return json({ error: `Paystack did not start the refund: ${r.message}` }, 502);
    }

    const note = `${full ? 'Refunded' : `Part refund of ₦${amount}`} on Paystack: ${reason}`;
    await admin.from('audit_log').insert({ school_id: p.school_id, actor: u.user.id, action: 'payment:refund', detail: { payment_id: p.id, amount, full, reason } });
    if (full) {
      const rev = await caller.rpc('reverse_payment', { pid: p.id, p_reason: note });
      if (rev.error) return json({ error: 'Paystack started the refund but the payment could not be reversed here. Please reverse it by hand.' }, 500);
    }
    return json({ ok: true, full });
  } catch (e) {
    logError('paystack-refund', e);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});
