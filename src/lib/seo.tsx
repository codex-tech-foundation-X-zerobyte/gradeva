import { useEffect } from 'react';

export const SITE_URL = 'https://gradeva-kremz.vercel.app';
export const SITE_NAME = 'Gradeva';
export const LAUNCH_DATE = '7 January 2027';

export const NAV = [
  { name: 'Features', path: '/features' },
  { name: 'Pricing', path: '/pricing' },
  { name: 'About', path: '/about' },
  { name: 'Support', path: '/support' },
] as const;

function setMeta(selector: string, attr: string, value: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement('meta');
    const [, key, val] = selector.match(/\[([^=]+)="([^"]+)"\]/) ?? [];
    if (key && val) el.setAttribute(key, val);
    document.head.appendChild(el);
  }
  el.setAttribute(attr, value);
}

export interface SeoProps {
  title: string;
  description: string;
  path: string;
  /** Short breadcrumb label; omit on the home page. */
  breadcrumb?: string;
  noindex?: boolean;
}

/** Per-page title, description, canonical, Open Graph and structured data.
 *  The home page's static tags live in index.html for crawlers that do not run
 *  JavaScript; this keeps every public route distinct once the app loads. */
export function Seo({ title, description, path, breadcrumb, noindex }: SeoProps) {
  useEffect(() => {
    const url = `${SITE_URL}${path === '/' ? '/' : path}`;
    document.title = title;
    setMeta('meta[name="description"]', 'content', description);
    setMeta('meta[name="robots"]', 'content', noindex ? 'noindex, follow' : 'index, follow');
    setMeta('meta[property="og:title"]', 'content', title);
    setMeta('meta[property="og:description"]', 'content', description);
    setMeta('meta[property="og:url"]', 'content', url);
    setMeta('meta[property="og:type"]', 'content', 'website');
    setMeta('meta[property="og:site_name"]', 'content', SITE_NAME);
    setMeta('meta[property="og:image"]', 'content', `${SITE_URL}/screens/owner.webp`);
    setMeta('meta[name="twitter:card"]', 'content', 'summary_large_image');
    setMeta('meta[name="twitter:title"]', 'content', title);
    setMeta('meta[name="twitter:description"]', 'content', description);
    setMeta('meta[name="twitter:image"]', 'content', `${SITE_URL}/screens/owner.webp`);
    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = url;

    const graph: Record<string, unknown>[] = [
      {
        '@type': 'Organization',
        '@id': `${SITE_URL}/#organization`,
        name: 'Sephry Tech',
        url: SITE_URL,
        logo: `${SITE_URL}/logo.png`,
      },
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        name: SITE_NAME,
        url: `${SITE_URL}/`,
        publisher: { '@id': `${SITE_URL}/#organization` },
        inLanguage: 'en-NG',
      },
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: title,
        description,
        isPartOf: { '@id': `${SITE_URL}/#website` },
        about: { '@id': `${SITE_URL}/#software` },
        inLanguage: 'en-NG',
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${SITE_URL}/#software`,
        name: SITE_NAME,
        applicationCategory: 'EducationalApplication',
        operatingSystem: 'Web',
        url: `${SITE_URL}/`,
        description:
          'School management for small private schools in Nigeria: school fees, results and report cards, attendance and a parent portal. Launching 7 January 2027.',
        publisher: { '@id': `${SITE_URL}/#organization` },
      },
      {
        '@type': 'SiteNavigationElement',
        '@id': `${SITE_URL}/#navigation`,
        name: NAV.map((n) => n.name),
        url: NAV.map((n) => `${SITE_URL}${n.path}`),
      },
    ];
    if (breadcrumb) {
      graph.push({
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: SITE_NAME, item: `${SITE_URL}/` },
          { '@type': 'ListItem', position: 2, name: breadcrumb, item: url },
        ],
      });
    }
    let script = document.head.querySelector<HTMLScriptElement>('script[data-seo="gradeva"]');
    if (!script) {
      script = document.createElement('script');
      script.type = 'application/ld+json';
      script.dataset.seo = 'gradeva';
      document.head.appendChild(script);
    }
    script.textContent = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph });
  }, [title, description, path, breadcrumb, noindex]);
  return null;
}
