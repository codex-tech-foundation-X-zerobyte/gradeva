// Vercel Function: GET /api/manifest?app=parent&school=sample returns that app's web app manifest.
// It is self-contained on purpose (no relative imports). The block between the markers must match shared/manifest.ts;
// a test checks this.

// <builder>
export type App = 'admin' | 'staff' | 'parent' | 'student';
export interface SchoolLite { name: string; brand_primary?: string | null; slug?: string | null }

/** One installable app per audience: admin, staff, parent, student. Each has its own name, icon, address and look. */
export function buildManifest(app: App, school: SchoolLite | null) {
  const nm = school?.name ?? 'Gradeva';
  const cfg = {
    admin: { name: 'Gradeva Admin', short: 'Admin', desc: 'Run the Gradeva platform.', theme: '#2F3FA8' },
    staff: { name: school ? `${nm} Staff` : 'Gradeva Staff', short: school ? nm.split(/\s+/)[0].slice(0, 12) : 'Staff', desc: 'Staff workspace.', theme: school?.brand_primary || '#4457D6' },
    parent: { name: school ? `${nm} Parents` : 'Gradeva Parents', short: 'Parents', desc: 'Fees, results and notices for parents.', theme: school?.brand_primary || '#4457D6' },
    student: { name: school ? `${nm} Students` : 'Gradeva Students', short: 'Student', desc: 'Results, attendance and notices for students.', theme: school?.brand_primary || '#4457D6' },
  }[app];
  const bg = app === 'admin' ? '#2F3FA8' : '#F6F7FD';
  // The school must ride in start_url: on hosts without school subdomains the slug lives in ?school=,
  // and an installed app launching plain /staff/ would not know which school it belongs to.
  const start = app !== 'admin' && school?.slug ? `/${app}/?school=${school.slug}` : `/${app}/`;
  return {
    id: start, name: cfg.name, short_name: cfg.short, description: cfg.desc,
    start_url: start, scope: `/${app}/`, display: 'standalone', lang: 'en',
    background_color: bg, theme_color: cfg.theme,
    icons: [
      { src: `/icons/${app}-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `/icons/${app}-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `/icons/${app}-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
// </builder>

const SLUG = /^[a-z0-9][a-z0-9-]{2,29}$/;

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const app = url.searchParams.get('app') as App | null;
  if (!app || !['admin', 'staff', 'parent', 'student'].includes(app)) return new Response('Unknown app', { status: 400 });
  const slug = app === 'admin' ? null : url.searchParams.get('school');
  let school: SchoolLite | null = null;
  const base = process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY;
  if (slug && SLUG.test(slug) && base && key) {
    try {
      const r = await fetch(`${base}/rest/v1/rpc/get_school_public`, {
        method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_slug: slug }),
      });
      school = ((await r.json()) as SchoolLite[])[0] ?? null;
    } catch { school = null; }
  }
  return new Response(JSON.stringify(buildManifest(app, slug && SLUG.test(slug) ? { name: school?.name ?? 'Gradeva', brand_primary: school?.brand_primary, slug } : school)), {
    headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=300, s-maxage=300' },
  });
}
