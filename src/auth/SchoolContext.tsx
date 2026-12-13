import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { ROOT_DOMAIN, supabase } from '../lib/supabase';
import { resolveSlug, SCHOOL_APPS } from '../lib/tenant';
import { onColor } from '../lib/brand';

export interface School {
  id: string; name: string; slug: string; logo_url: string | null; brand_primary: string; brand_accent: string; status: string; is_demo?: boolean; admissions_open?: boolean;
}
interface SchoolState { slug: string | null; school: School | null; loading: boolean; notFound: boolean }

const KEY = 'gradeva.school';
const Ctx = createContext<SchoolState>({ slug: null, school: null, loading: false, notFound: false });
export const useSchool = () => useContext(Ctx);

/**
 * Which school are we on? The address decides (sample.yourdomain.com or sample.localhost).
 * Where subdomains are impossible (localhost, vercel.app) a ?school=sample address is used, and only for the
 * staff, parent and student apps, so the landing page and the admin never get mixed up with a school.
 */
function detect(): string | null {
  const { hostname, pathname, search } = window.location;
  let stored: string | null = null;
  try { stored = sessionStorage.getItem(KEY); } catch { /* storage can be blocked */ }
  const r = resolveSlug(hostname, ROOT_DOMAIN, new URLSearchParams(search).get('school') ?? stored);
  if (r.via === 'host') return r.slug;
  const asked = new URLSearchParams(search).has('school');
  if (r.via === 'query' && ([...(SCHOOL_APPS as string[]), 'apply'].includes(pathname.split('/')[1]) || (asked && pathname === '/'))) {
    try { sessionStorage.setItem(KEY, r.slug!); } catch { /* ignore */ }
    return r.slug;
  }
  return null;
}

export function SchoolProvider({ children }: { children: ReactNode }) {
  const [slug] = useState(detect);
  const [school, setSchool] = useState<School | null>(null);
  const [loading, setLoading] = useState(Boolean(slug));
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    supabase.rpc('get_school_public', { p_slug: slug }).then(({ data }) => {
      if (cancelled) return;
      const row = (data as School[] | null)?.[0] ?? null;
      setSchool(row); setNotFound(!row); setLoading(false);
      if (row) {
        const root = document.documentElement.style;
        root.setProperty('--school-brand', row.brand_primary); root.setProperty('--school-accent', row.brand_accent); root.setProperty('--school-on', onColor(row.brand_primary));
        document.title = row.name;
      }
    });
    return () => { cancelled = true; };
  }, [slug]);

  return <Ctx.Provider value={{ slug, school, loading, notFound }}>{children}</Ctx.Provider>;
}
