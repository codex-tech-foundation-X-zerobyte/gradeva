import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ROOT_DOMAIN, supabase } from '../lib/supabase';
import { isSlug, resolveSlug, SCHOOL_APPS } from '../lib/tenant';
import { actionColours } from '../lib/brand';
import { isNetworkError } from '../lib/offline';
import { readSchoolCopy, saveSchoolCopy } from './schoolCopy';

export interface School {
  id: string; name: string; slug: string; logo_url: string | null; brand_primary: string; brand_accent: string; status: string; is_demo?: boolean; admissions_open?: boolean;
}
interface SchoolState { slug: string | null; school: School | null; loading: boolean; notFound: boolean; unreachable: boolean }

const KEY = 'gradeva.school';
const Ctx = createContext<SchoolState>({ slug: null, school: null, loading: false, notFound: false, unreachable: false });
export const useSchool = () => useContext(Ctx);

/**
 * Which school are we on? The address decides (sample.yourdomain.com or sample.localhost).
 * Where subdomains are impossible (localhost, vercel.app) a ?school=sample address is used, and only for the
 * staff, parent and student apps (and the public apply and exam pages), so the landing page and the admin never get mixed up with a school.
 *
 * The last school used is also remembered durably (localStorage): an installed PWA launches at its
 * start_url, which may carry no ?school= (older installs), and sessionStorage does not survive the
 * app being closed — without this memory the installed app forgot its school and showed
 * "Open your school's link" on every launch. Remembered slug is only a pointer, never auth:
 * session + RLS still gate every record. An explicit address always wins and updates the memory,
 * so switching schools switches what the installed app opens.
 */
const SCHOOL_PATHS = [...(SCHOOL_APPS as string[]), 'apply', 'exam'];
export function pickSlug(hostname: string, pathname: string, search: string, rootDomain: string, stored: string | null): { slug: string | null; remember: boolean } {
  const query = new URLSearchParams(search).get('school');
  const r = resolveSlug(hostname, rootDomain, query);
  if (r.via === 'host') return { slug: r.slug, remember: true };
  const onSchoolPath = SCHOOL_PATHS.includes(pathname.split('/')[1]);
  if (r.via === 'query' && (onSchoolPath || pathname === '/')) return { slug: r.slug, remember: true };
  if (query) return { slug: null, remember: false }; // an explicit but invalid school link: do not silently swap schools
  if (onSchoolPath && stored && isSlug(stored.toLowerCase())) return { slug: stored.toLowerCase(), remember: false };
  return { slug: null, remember: false };
}

function detect(): string | null {
  const { hostname, pathname, search } = window.location;
  let stored: string | null = null;
  try { stored = localStorage.getItem(KEY) ?? sessionStorage.getItem(KEY); } catch { /* storage can be blocked */ }
  const picked = pickSlug(hostname, pathname, search, ROOT_DOMAIN, stored);
  if (picked.slug && picked.remember) {
    try { localStorage.setItem(KEY, picked.slug); sessionStorage.setItem(KEY, picked.slug); } catch { /* ignore */ }
  }
  return picked.slug;
}

export function SchoolProvider({ children }: { children: ReactNode }) {
  const [slug] = useState(detect);
  const [school, setSchool] = useState<School | null>(null);
  const [loading, setLoading] = useState(Boolean(slug));
  const [notFound, setNotFound] = useState(false);
  const [unreachable, setUnreachable] = useState(false); // no signal, and this phone has not seen this school before

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    (async () => {
      let row: School | null = null; let down = false;
      try {
        const { data, error } = await supabase.rpc('get_school_public', { p_slug: slug });
        row = (data as School[] | null)?.[0] ?? null;
        down = !row && Boolean(error) && isNetworkError(error?.message);
      } catch (e) { down = isNetworkError(String((e as Error)?.message ?? e)); }
      if (cancelled) return;
      if (row) saveSchoolCopy(slug, row);
      else if (down) row = readSchoolCopy(slug); // no signal: the copy this phone saved the last time it was online
      setSchool(row); setNotFound(!row && !down); setUnreachable(!row && down); setLoading(false);
      if (row) {
        const root = document.documentElement.style;
        root.setProperty('--school-brand', row.brand_primary); root.setProperty('--school-accent', row.brand_accent);
        const action = actionColours(row.brand_primary);
        if (action) { root.setProperty('--school-action', action.light); root.setProperty('--school-action-dark', action.dark); }
        document.title = row.name;
      }
    })();
    return () => { cancelled = true; };
  }, [slug]);

  return <Ctx.Provider value={{ slug, school, loading, notFound, unreachable }}>{children}</Ctx.Provider>;
}
