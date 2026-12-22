import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { reportMonitor } from './monitor.ts';

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export const clients = (req: Request) => {
  const url = Deno.env.get('SUPABASE_URL')!;
  return {
    caller: createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } }),
    admin: createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!),
  };
};

export async function paystack(secret: string, path: string, body?: unknown) {
  const r = await fetch(`https://api.paystack.co${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return (await r.json()) as { status: boolean; message: string; data: Record<string, unknown> };
}

export async function hmacSha512(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

export const newRef = (prefix: string) => `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

type Admin = ReturnType<typeof createClient>;

/** Asks Paystack whether the reference was paid, then records it. Safe to run twice. Used by the webhook and the manual check. */
export async function settle(admin: Admin, billing: boolean, ref: string, secret: string): Promise<string> {
  const v = await paystack(secret, `/transaction/verify/${encodeURIComponent(ref)}`);
  if (!v.status) return 'paystack_error';
  if (v.data.status !== 'success') return 'not_paid';
  // The amount is only meaningful for this reference in naira: a verified
  // transaction for another reference or currency must never settle this one.
  if ((v.data.reference !== undefined && v.data.reference !== ref)
    || (v.data.currency !== undefined && v.data.currency !== 'NGN')
    || !(Number(v.data.amount) > 0)) return 'amount_mismatch';
  const { data, error } = await admin.rpc(billing ? 'confirm_billing' : 'confirm_paystack', { p_ref: ref, p_paid: Math.floor(Number(v.data.amount) / 100) });
  // Tell the ADITH Super Dashboard about Gradeva plan money (billing only, never school fees).
  // 'paid' comes back only on first recording, and the event id makes retries safe.
  if (!error && billing && String(data) === 'paid') {
    await reportMonitor([{ type: 'revenue', id: `rev-${ref}`, amount_kobo: Number(v.data.amount) }]);
  }
  return error ? 'error' : String(data);
}
