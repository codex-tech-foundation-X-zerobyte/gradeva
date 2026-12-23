// Cloudflare Turnstile check for the public admission form. When TURNSTILE_SECRET is not set the check is skipped (other limits still apply), so set it before launch.
export async function verifyCaptcha(token: unknown, secret: string | undefined, ip?: string | null): Promise<boolean> {
  if (!secret) return true;
  if (typeof token !== 'string' || token.length < 10 || token.length > 2048) return false;
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip) body.set('remoteip', ip);
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    return ((await r.json()) as { success?: boolean }).success === true;
  } catch { return false; }   // if we cannot ask, we do not let it through
}
