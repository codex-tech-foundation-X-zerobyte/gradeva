export type AppKey = 'admin' | 'staff' | 'parent' | 'student';
export const SCHOOL_APPS: AppKey[] = ['staff', 'parent', 'student'];

const SLUG = /^[a-z0-9][a-z0-9-]{2,29}$/;
// Keep in step with slug_available() in supabase/migrations/20261223100000_security_hardening.sql (a test compares the two).
export const RESERVED = new Set(['www','app','admin','api','mail','support','login','logout','signin','signup','register','staff','parent','parents','student','students',
  'exam','apply','find','legal','billing','pay','payment','payments','paystack','secure','security','status','help','docs','blog','static','assets','cdn','files',
  'storage','auth','oauth','dashboard','portal','owner','super','root','system','test','staging','dev','beta','ftp','smtp','imap','pop','ns1','ns2','webmail',
  'email','noreply','supabase','vercel','official','demo','sandbox']);
export const BRAND_WORDS = /(gradeva|sephry)/;
/** Recognising a school from a web address. The demo school lives at demo., so this stays loose. */
const HOST_RESERVED = new Set(['www', 'app', 'admin', 'api', 'mail', 'support']);
export const isSlug = (s: string) => SLUG.test(s) && !HOST_RESERVED.has(s);
/** Choosing the link for a NEW school: stricter (reserved names, brand names, no double dash). The database repeats the same rule. */
export const isRegistrableSlug = (s: string) => SLUG.test(s) && !s.includes('--') && !RESERVED.has(s) && !BRAND_WORDS.test(s);

export interface Resolved { slug: string | null; via: 'host' | 'query' | null }

/**
 * Works out which school a request belongs to.
 *  - school.yourdomain.com  and  school.localhost  -> the school in the address
 *  - localhost, 127.0.0.1 and *.vercel.app have no school subdomains, so a ?school=slug in the address is used
 *  - the bare domain -> no school (the platform site)
 */
export function resolveSlug(host: string, rootDomain: string, querySchool?: string | null): Resolved {
  const h = host.toLowerCase().split(':')[0];
  const root = rootDomain.toLowerCase();
  const sub = (suffix: string): Resolved => {
    const s = h.slice(0, -(suffix.length + 1));
    return isSlug(s) ? { slug: s, via: 'host' } : { slug: null, via: null };
  };
  if (root && h.endsWith('.' + root)) return sub(root);
  if (h.endsWith('.localhost')) return sub('localhost');
  const fallback = h === 'localhost' || h === '127.0.0.1' || h.endsWith('.vercel.app');
  const q = (querySchool ?? '').toLowerCase();
  if (fallback && isSlug(q)) return { slug: q, via: 'query' };
  return { slug: null, via: null };
}

interface Loc { protocol: string; hostname: string; port: string; origin: string }

/** The address of one of a school's apps, built to suit wherever we are running. */
export function schoolUrl(slug: string, app: AppKey, rootDomain: string, loc: Loc): string {
  const h = loc.hostname.toLowerCase();
  const root = rootDomain.toLowerCase();
  if (root && (h === root || h.endsWith('.' + root))) return `${loc.protocol}//${slug}.${root}/${app}`;
  if (h === 'localhost' || h.endsWith('.localhost')) return `${loc.protocol}//${slug}.localhost${loc.port ? ':' + loc.port : ''}/${app}`;
  return `${loc.origin}/${app}?school=${slug}`;
}

/** The front door of a school (where Staff, Parent and Student are offered), built to suit wherever we are running. */
export function schoolHomeUrl(slug: string, rootDomain: string, loc: Loc): string {
  const h = loc.hostname.toLowerCase();
  const root = rootDomain.toLowerCase();
  if (root && (h === root || h.endsWith('.' + root))) return `${loc.protocol}//${slug}.${root}/`;
  if (h === 'localhost' || h.endsWith('.localhost')) return `${loc.protocol}//${slug}.localhost${loc.port ? ':' + loc.port : ''}/`;
  return `${loc.origin}/?school=${slug}`;
}
