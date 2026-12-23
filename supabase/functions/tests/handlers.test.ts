// Runs the real edge function handlers with Paystack, Turnstile and the database API faked.  Run:  npm run functions:test
// (needs Deno: https://deno.com).  These check the security rules in the code that handles money and the public form.
import { encryptSecret, decryptSecret } from '../_shared/crypto.ts';
import { hmacSha512 } from '../_shared/paystack.ts';

function assertEquals(got: unknown, want: unknown) {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`expected ${JSON.stringify(want)} but got ${JSON.stringify(got)}`);
}
const KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
Deno.env.set('SUPABASE_URL', 'https://fake.supabase.co'); Deno.env.set('SUPABASE_ANON_KEY', 'anon'); Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service');
Deno.env.set('SECRETS_ENCRYPTION_KEY', KEY);

type Handler = (r: Request) => Promise<Response> | Response;
async function load(path: string): Promise<Handler> {
  let h: Handler | undefined;
  const real = Deno.serve; // deno-lint-ignore no-explicit-any
  (Deno as any).serve = (fn: Handler) => { h = fn; return { finished: Promise.resolve() }; };
  await import(`${path}?${crypto.randomUUID()}`);
  (Deno as any).serve = real; // deno-lint-ignore no-explicit-any
  return h!;
}

type Call = { method: string; url: string; body: string };
function fakeNetwork(routes: (c: Call) => unknown | undefined) {
  const calls: Call[] = []; const real = globalThis.fetch;
  globalThis.fetch = (async (input: Request | URL | string, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const c = { method: req.method, url: req.url, body: await req.text() }; calls.push(c);
    const out = routes(c);
    return new Response(JSON.stringify(out ?? null), { status: out === undefined ? 404 : 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = real; } };
}

Deno.test('crypto: a stored secret round-trips, is bound to its school, and tampering fails', async () => {
  const stored = await encryptSecret('sk_live_abc', KEY, 'school-1');
  assertEquals(stored.startsWith('enc:v1:'), true); assertEquals(stored.includes('sk_live'), false);
  assertEquals(await decryptSecret(stored, KEY, 'school-1'), 'sk_live_abc');
  let failed = false; try { await decryptSecret(stored, KEY, 'school-2'); } catch { failed = true; } assertEquals(failed, true);
  assertEquals(await decryptSecret('sk_old_plain', KEY, 'school-1'), 'sk_old_plain');   // older plain rows still read
});

Deno.test('webhook: bad signature is refused before Paystack is asked anything; a good one is verified with Paystack and recorded', async () => {
  const handler = await load('../paystack-webhook/index.ts');
  const enc = await encryptSecret('sk_test_school', KEY, 's1');
  const net = fakeNetwork((c) => {
    if (c.url.includes('/rest/v1/payments')) return { school_id: 's1' };
    if (c.url.includes('/rest/v1/school_secrets')) return c.method === 'GET' ? { paystack_secret: enc } : [];
    if (c.url.includes('api.paystack.co/transaction/verify/GF-1')) return { status: true, data: { status: 'success', amount: 5_000_000, currency: 'NGN' } };
    if (c.url.includes('/rpc/confirm_paystack')) return 'confirmed';
  });
  try {
    const body = JSON.stringify({ event: 'charge.success', data: { reference: 'GF-1' } });
    const bad = await handler(new Request('https://f/x', { method: 'POST', body, headers: { 'x-paystack-signature': 'deadbeef' } }));
    assertEquals(bad.status, 401);
    assertEquals(net.calls.some((c) => c.url.includes('api.paystack.co')), false);
    const sig = await hmacSha512('sk_test_school', body);
    const good = await handler(new Request('https://f/x', { method: 'POST', body, headers: { 'x-paystack-signature': sig } }));
    assertEquals(good.status, 200);
    const rpc = net.calls.find((c) => c.url.includes('/rpc/confirm_paystack'))!;
    assertEquals(JSON.parse(rpc.body), { p_ref: 'GF-1', p_paid: 50000 });   // naira, from Paystack's kobo, not from the message
    // the same signature on another event type does nothing
    const other = JSON.stringify({ event: 'transfer.success', data: { reference: 'GF-1' } });
    assertEquals((await handler(new Request('https://f/x', { method: 'POST', body: other }))).status, 200);
  } finally { net.restore(); }
});

Deno.test('webhook: a payment that Paystack says was not successful is not recorded', async () => {
  const handler = await load('../paystack-webhook/index.ts');
  const enc = await encryptSecret('sk_test_school', KEY, 's1');
  const net = fakeNetwork((c) => {
    if (c.url.includes('/rest/v1/payments')) return { school_id: 's1' };
    if (c.url.includes('/rest/v1/school_secrets')) return { paystack_secret: enc };
    if (c.url.includes('api.paystack.co/transaction/verify')) return { status: true, data: { status: 'abandoned', amount: 5_000_000, currency: 'NGN' } };
  });
  try {
    const body = JSON.stringify({ event: 'charge.success', data: { reference: 'GF-2' } });
    const r = await handler(new Request('https://f/x', { method: 'POST', body, headers: { 'x-paystack-signature': await hmacSha512('sk_test_school', body) } }));
    assertEquals(r.status, 200);
    assertEquals(net.calls.some((c) => c.url.includes('/rpc/confirm')), false);
  } finally { net.restore(); }
});

Deno.test('webhook: a payment in another currency is not recorded', async () => {
  const handler = await load('../paystack-webhook/index.ts');
  const enc = await encryptSecret('sk_test_school', KEY, 's1');
  const net = fakeNetwork((c) => {
    if (c.url.includes('/rest/v1/payments')) return { school_id: 's1' };
    if (c.url.includes('/rest/v1/school_secrets')) return { paystack_secret: enc };
    if (c.url.includes('api.paystack.co/transaction/verify')) return { status: true, data: { status: 'success', amount: 5_000_000, currency: 'USD' } };
  });
  try {
    const body = JSON.stringify({ event: 'charge.success', data: { reference: 'GF-3' } });
    await handler(new Request('https://f/x', { method: 'POST', body, headers: { 'x-paystack-signature': await hmacSha512('sk_test_school', body) } }));
    assertEquals(net.calls.some((c) => c.url.includes('/rpc/confirm')), false);
  } finally { net.restore(); }
});

Deno.test('webhook: an older plain-text key still works and is encrypted in place', async () => {
  const handler = await load('../paystack-webhook/index.ts');
  const net = fakeNetwork((c) => {
    if (c.url.includes('/rest/v1/payments')) return { school_id: 's1' };
    if (c.url.includes('/rest/v1/school_secrets')) return c.method === 'GET' ? { paystack_secret: 'sk_test_plain' } : [];
    if (c.url.includes('api.paystack.co/transaction/verify')) return { status: true, data: { status: 'success', amount: 100_000, currency: 'NGN' } };
    if (c.url.includes('/rpc/confirm_paystack')) return 'confirmed';
  });
  try {
    const body = JSON.stringify({ event: 'charge.success', data: { reference: 'GF-4' } });
    const r = await handler(new Request('https://f/x', { method: 'POST', body, headers: { 'x-paystack-signature': await hmacSha512('sk_test_plain', body) } }));
    assertEquals(r.status, 200);
    const upgrade = net.calls.find((c) => c.method === 'PATCH' && c.url.includes('school_secrets'))!;
    assertEquals(JSON.parse(upgrade.body).paystack_secret.startsWith('enc:v1:'), true);
  } finally { net.restore(); }
});

Deno.test('submit-application: no CAPTCHA token means nothing reaches the database; a good token passes the fields on', async () => {
  Deno.env.set('TURNSTILE_SECRET', 'turnstile-secret');
  const handler = await load('../submit-application/index.ts');
  let pass = false;
  const net = fakeNetwork((c) => {
    if (c.url.includes('challenges.cloudflare.com')) return { success: pass };
    if (c.url.includes('/rpc/submit_application')) return '00000000-0000-0000-0000-000000000001';
  });
  const post = (b: unknown) => handler(new Request('https://f/x', { method: 'POST', body: JSON.stringify(b) }));
  try {
    const form = { slug: 'alpha', child: 'Chidi Okafor', dob: '2020-05-01', class_wanted: 'Primary 1', parent: 'Mrs Okafor', phone: '08031234567', note: 'hi' };
    assertEquals((await post(form)).status, 400);                                      // no token
    assertEquals((await post({ ...form, captcha: 'x'.repeat(30) })).status, 400);      // token Cloudflare rejects
    assertEquals(net.calls.some((c) => c.url.includes('/rpc/submit_application')), false);
    pass = true;
    const ok = await post({ ...form, captcha: 'x'.repeat(30) });
    assertEquals(ok.status, 200);
    const sent = JSON.parse(net.calls.find((c) => c.url.includes('/rpc/submit_application'))!.body);
    assertEquals(sent.p_slug, 'alpha'); assertEquals(sent.p_child, 'Chidi Okafor'); assertEquals(sent.p_phone, '08031234567');
  } finally { net.restore(); Deno.env.delete('TURNSTILE_SECRET'); }
});
