// "Check with Paystack": for a payment that is still waiting because the webhook did not arrive.
// Deploy: supabase functions deploy paystack-verify
import { clients, cors, json, logError, schoolSecret, settle } from '../_shared/paystack.ts';
import { settlesWithPlatform } from '../_shared/subaccount.ts';

const MESSAGE: Record<string, string> = {
  confirmed: 'Paid. The receipt has been issued.', paid: 'Paid. The plan is now active.', already: 'This payment was already recorded.',
  not_paid: 'Paystack says this payment has not been completed.', wrong_currency: 'Paystack received this payment in a currency other than naira. Please check in Paystack.', amount_mismatch: 'The amount Paystack received is less than expected. Please check in Paystack.',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { caller, admin } = clients(req);
    const { data: u } = await caller.auth.getUser();
    if (!u.user) return json({ error: 'Please log in again.' }, 401);
    const b = await req.json();

    if (b.kind === 'billing') {
      const { data: bp } = await admin.from('billing_payments').select('school_id,reference').eq('id', b.id).maybeSingle();
      if (!bp) return json({ error: 'Payment not found.' }, 404);
      const platform = (await caller.rpc('is_platform_admin')).data === true;
      const owner = (await caller.rpc('has_role', { sid: bp.school_id, roles: ['owner'] })).data === true;
      if (!platform && !owner) return json({ error: 'Not allowed.' }, 403);
      const secret = Deno.env.get('PLATFORM_PAYSTACK_SECRET');
      if (!secret) return json({ error: 'Billing is not switched on yet.' }, 503);
      const r = await settle(admin, true, bp.reference, secret);
      return json({ result: r, message: MESSAGE[r] ?? 'Could not check right now. Please try again.' });
    }

    const { data: p } = await admin.from('payments').select('school_id,reference,method').eq('id', b.id).maybeSingle();
    if (!p || p.method !== 'paystack' || !p.reference) return json({ error: 'Payment not found.' }, 404);
    if ((await caller.rpc('has_role', { sid: p.school_id, roles: ['owner', 'bursar'] })).data !== true) return json({ error: 'Not allowed.' }, 403);
    const secret = settlesWithPlatform(p.reference) ? Deno.env.get('PLATFORM_PAYSTACK_SECRET') : await schoolSecret(admin, p.school_id);
    if (!secret) return json({ error: settlesWithPlatform(p.reference) ? 'Online payment through Gradeva is not switched on yet.' : 'No Paystack key saved for this school.' }, 400);
    const r = await settle(admin, false, p.reference, secret);
    return json({ result: r, message: MESSAGE[r] ?? 'Could not check right now. Please try again.' });
  } catch (e) {
    logError('paystack-verify', e);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});
