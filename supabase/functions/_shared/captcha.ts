// Cloudflare Turnstile check for the public admission form. Fails closed: when
// TURNSTILE_SECRET is not set the form refuses submissions, so a missing secret
// can never silently turn the public form into an open spam door. Set
// TURNSTILE_SECRET (and VITE_TURNSTILE_SITE_KEY in the app) before launch.
export async function verifyCaptcha(token: unknown, secret: string | undefined, ip?: string | null): Promise<boolean> {
  if (!secret) return false;
  if (typeof token !== 'string' || token.length < 10 || token.length > 2048) return false;
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set('remoteip', ip);
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    return ((await r.json()) as { success?: boolean }).success === true;
  } catch { return false; }   // if we cannot ask, we do not let it through
}
