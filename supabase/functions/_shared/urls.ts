// Where Paystack may send the payer back to. Only the page the payer is already on (same origin), so a request cannot send them to another site.
/** `origin` is the Origin header of the request. `suffix` (optional, e.g. ".gradeva.ng") limits it further to your own domain. Returns '' when the address is not acceptable. */
export function safeReturnUrl(raw: unknown, origin: string | null, suffix = ''): string {
  try {
    if (!origin || typeof raw !== 'string' || raw.length > 500) return '';
    const u = new URL(raw);
    if (u.origin !== origin) return '';
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    if (u.protocol !== 'https:' && !local) return '';
    if (suffix && !local && !(u.hostname === suffix.replace(/^\./, '') || u.hostname.endsWith(suffix.startsWith('.') ? suffix : `.${suffix}`))) return '';
    return u.toString();
  } catch { return ''; }
}
