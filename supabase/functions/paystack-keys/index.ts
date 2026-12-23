// The school owner saves their own Paystack keys. The secret key is checked with Paystack, then stored where only the server can read it.
// Deploy: supabase functions deploy paystack-keys
import { clients, cors, json, logError, paystack } from '../_shared/paystack.ts';
import { encryptSecret } from '../_shared/crypto.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { caller, admin } = clients(req);
    const { data: u } = await caller.auth.getUser();
    if (!u.user) return json({ error: 'Please log in again.' }, 401);
    const b = await req.json();
    const sid: string = b.school_id;
    if ((await caller.rpc('has_role', { sid, roles: ['owner'] })).data !== true) return json({ error: 'Only the proprietor can do this.' }, 403);
    if ((await caller.rpc('school_writable', { sid })).data !== true) return json({ error: 'This school is read-only. Please renew to make changes.' }, 403);

    if (b.action === 'disable') {
      await admin.from('schools').update({ paystack_enabled: false }).eq('id', sid);
      return json({ ok: true });
    }
    const pub = String(b.public_key ?? '').trim();
    const sec = String(b.secret_key ?? '').trim();
    if (!/^pk_(test|live)_/.test(pub)) return json({ error: 'The public key should start with pk_test_ or pk_live_.' }, 400);
    if (!/^sk_(test|live)_/.test(sec)) return json({ error: 'The secret key should start with sk_test_ or sk_live_.' }, 400);
    if (pub.slice(3, 7) !== sec.slice(3, 7)) return json({ error: 'The two keys must both be test keys or both be live keys.' }, 400);
    const check = await paystack(sec, '/balance');
    if (!check.status) return json({ error: 'Paystack did not accept that secret key. Please copy it again.' }, 400);

    // the secret key is stored encrypted: a copy of the database alone does not reveal it
    const encKey = Deno.env.get('SECRETS_ENCRYPTION_KEY');
    if (!encKey) { logError('paystack-keys', 'SECRETS_ENCRYPTION_KEY is not set'); return json({ error: 'The server is not ready to store keys safely yet. Please contact Gradeva support.' }, 500); }
    const s = await admin.from('school_secrets').upsert({ school_id: sid, paystack_secret: await encryptSecret(sec, encKey, sid) });
    if (s.error) return json({ error: 'Could not save the key.' }, 500);
    await admin.from('schools').update({ paystack_public_key: pub, paystack_enabled: true }).eq('id', sid);
    await admin.from('audit_log').insert({ school_id: sid, actor: u.user.id, action: 'paystack:keys_saved' });
    return json({ ok: true });
  } catch (e) {
    logError('paystack-keys', e);
    return json({ error: 'Something went wrong. Please try again.' }, 500);
  }
});
