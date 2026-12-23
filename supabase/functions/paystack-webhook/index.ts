// Paystack tells us a payment succeeded. We check the signature, ask Paystack to confirm, then record it. Safe to receive twice.
// Deploy: supabase functions deploy paystack-webhook --no-verify-jwt     (Paystack cannot send a login token)
// Put this function's URL in the Paystack dashboard under Settings, API Keys and Webhooks (the school's own account for fees; Gradeva's account for billing).
import { clients, hmacSha512, logError, schoolSecret, settle } from '../_shared/paystack.ts';
import { safeEqual } from '../_shared/crypto.ts';
import { settlesWithPlatform } from '../_shared/subaccount.ts';

const ok = () => new Response('ok', { status: 200 });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  const raw = await req.text();
  if (raw.length > 200_000) return new Response('too large', { status: 413 });
  const signature = req.headers.get('x-paystack-signature') ?? '';
  let event: { event?: string; data?: { reference?: string } };
  try { event = JSON.parse(raw); } catch { return new Response('bad request', { status: 400 }); }
  const ref = event.data?.reference;
  if (event.event !== 'charge.success' || !ref) return ok();

  const { admin } = clients(req);
  let secret: string | null = null;
  const billing = ref.startsWith('GB-');
  if (settlesWithPlatform(ref)) secret = Deno.env.get('PLATFORM_PAYSTACK_SECRET') ?? null; // billing (GB-) and subaccount fee payments (GS-) are on Gradeva's own Paystack account
  else {
    const { data: p } = await admin.from('payments').select('school_id').eq('reference', ref).maybeSingle();
    if (p) secret = await schoolSecret(admin, p.school_id);
  }
  if (!secret) return ok(); // unknown reference: nothing to do, and no reason to make Paystack retry
  if (!safeEqual(await hmacSha512(secret, raw), signature)) return new Response('bad signature', { status: 401 });

  // Never trust the message alone: settle() asks Paystack itself.
  try {
    const result = await settle(admin, billing, ref, secret);
    if (!['confirmed', 'paid', 'already'].includes(result)) logError('webhook', `${ref}: ${result}`);
    return result === 'error' || result === 'paystack_error' ? new Response('try again', { status: 500 }) : ok();
  } catch (e) { logError('webhook', e); return new Response('try again', { status: 500 }); }
});
