// Dex code exchange — server side only.
// Holds DEX_CLIENT_SECRET (Vercel sensitive env, never in browser code),
// exchanges the authorization code at Dex with PKCE, verifies the ID token
// with @adithid/dex-client (signature, issuer, audience, nonce, expiry),
// then mints this app's normal Supabase session directly: the verified Dex
// email is linked to the existing Supabase account with that email (or a new
// confirmed account is created), and a one-time magic-link token hash is
// returned for the browser to redeem via verifyOtp. No Supabase custom OIDC
// provider is involved. Login alone grants nothing: RLS, profiles, staff
// rows and role grants work exactly as for email sign-in.
// Records a user.signed_in event to the Dex Console (DEX_CONSOLE_API_KEY).
// No DOB/profile extras are requested: scopes are openid profile email only.
import { createDexClient } from '@adithid/dex-client';

const ISSUER = process.env.DEX_ISSUER || 'https://adith-id.onrender.com';
const CLIENT_ID = process.env.DEX_CLIENT_ID || '';
const CLIENT_SECRET = process.env.DEX_CLIENT_SECRET || '';
const REDIRECT_URI = process.env.DEX_REDIRECT_URI || '';
const CONSOLE_API_KEY = process.env.DEX_CONSOLE_API_KEY || '';
const CONSOLE_EVENTS_URL =
  process.env.DEX_CONSOLE_EVENTS_URL || 'https://adith-console-kremz.vercel.app/api/v1/events';
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) throw new Error('too_large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

async function supabaseAdmin(path, body) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1${path}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

/** One-time token hash for the verified email, creating the account if new. */
async function mintSessionToken(identity) {
  const email = identity.email.trim().toLowerCase();
  let link = await supabaseAdmin('/admin/generate_link', { type: 'magiclink', email });
  if (!link.ok) {
    // No account with this verified email yet: create a confirmed one.
    // Privileges are never attached here — grants stay explicit.
    const created = await supabaseAdmin('/admin/users', {
      email,
      email_confirm: true,
      user_metadata: {
        dex_sub: identity.sub,
        ...(identity.name ? { full_name: identity.name } : {}),
      },
    });
    if (!created.ok) {
      console.error('dex session create failed', created.status, created.data?.msg || created.data?.message || '');
      return null;
    }
    link = await supabaseAdmin('/admin/generate_link', { type: 'magiclink', email });
  }
  const tokenHash = link.data?.hashed_token || link.data?.properties?.hashed_token || '';
  if (!link.ok || !tokenHash) {
    console.error('dex session link failed', link.status, link.data?.msg || link.data?.message || '');
    return null;
  }
  return { email, token_hash: tokenHash };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { message: 'Method not allowed.' });
  if (!CLIENT_ID || !CLIENT_SECRET || !REDIRECT_URI || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return send(res, 503, { message: 'Dex sign-in is not configured on this deployment yet. Please use email sign-in.' });
  }
  let body;
  try {
    body = await readJson(req);
  } catch {
    return send(res, 400, { message: 'Bad sign-in request. Please start again from Sign in with Dex.' });
  }
  const code = typeof body.code === 'string' ? body.code : '';
  const verifier = typeof body.code_verifier === 'string' ? body.code_verifier : '';
  const nonceHash = typeof body.nonce_hash === 'string' ? body.nonce_hash : '';
  if (!code || !verifier || !/^[0-9a-f]{64}$/.test(nonceHash)) {
    return send(res, 400, { message: 'This Dex sign-in is incomplete. Please start again from Sign in with Dex.' });
  }
  try {
    const tokenRes = await fetch(`${ISSUER}/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      }),
    });
    const tokens = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokens.id_token) {
      console.error('dex token exchange failed', tokenRes.status, tokens.error || 'no_id_token');
      return send(res, 401, { message: 'Dex could not verify this sign-in. Please try again or use email sign-in.' });
    }
    const dex = createDexClient({
      issuer: ISSUER,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      redirectUri: REDIRECT_URI,
    });
    const identity = await dex.verifyIdToken(tokens.id_token, { nonce: nonceHash });
    if (!identity.email || identity.emailVerified !== true) {
      return send(res, 403, {
        message: 'Your Dex account email is not verified yet. Verify it in Dex, then try Sign in with Dex again — or use email sign-in.',
      });
    }
    const session = await mintSessionToken(identity);
    if (!session) {
      return send(res, 502, { message: 'Dex verified you, but your session could not be opened. Please try again or use email sign-in.' });
    }
    if (CONSOLE_API_KEY) {
      // Console chart event; user_ref is the pairwise Dex subject for this
      // app only — no email, no DOB, nothing cross-app.
      fetch(CONSOLE_EVENTS_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${CONSOLE_API_KEY}` },
        body: JSON.stringify({
          event: 'user.signed_in',
          user_ref: identity.sub,
          metadata: { method: 'dex', email_verified: true },
        }),
      }).catch(() => {});
    }
    return send(res, 200, session);
  } catch (err) {
    console.error('dex exchange error', err && err.code ? err.code : 'unknown');
    return send(res, 401, { message: 'Dex sign-in could not be verified. Please try again or use email sign-in.' });
  }
}
