import type { School } from './SchoolContext';

/**
 * The school's public details (name, colours, id), kept on the phone each time they load online.
 * With no signal the app opens from this copy instead of telling a teacher the school does not exist.
 * Only what get_school_public already shows anyone is kept: nothing private.
 */
const key = (slug: string) => `gradeva-school:${slug}`;

export function saveSchoolCopy(slug: string, school: School): void {
  try { localStorage.setItem(key(slug), JSON.stringify(school)); } catch { /* storage full or blocked: the app still works online */ }
}

export function readSchoolCopy(slug: string): School | null {
  try {
    const raw = localStorage.getItem(key(slug));
    const s = raw ? (JSON.parse(raw) as Partial<School>) : null;
    // a damaged or foreign entry is ignored rather than trusted
    return s && s.slug === slug && typeof s.id === 'string' && typeof s.name === 'string' && typeof s.brand_primary === 'string' && typeof s.brand_accent === 'string' ? (s as School) : null;
  } catch { return null; }
}
