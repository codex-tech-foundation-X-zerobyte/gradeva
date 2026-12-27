import { Link, useParams } from 'react-router-dom';
import { toPath } from '../lib/roles';
import { COMPANY, formatPolicyDate, POLICY_HISTORY, POLICY_VERSION } from './company';
import { DOCS } from './docs';
import { Seo } from '../lib/seo';

export function LegalPage() {
  const { doc } = useParams();
  const d = DOCS.find((x) => toPath(x.title) === doc);
  if (!d) return <div className="center"><p>Page not found.</p><Link to="/">Back to home</Link></div>;
  return (
    <main className="legal">
      <Seo
        title={`${d.title} | Gradeva`}
        description={`${d.title} for Gradeva, school management software by ${COMPANY.legalName} for small private schools in Nigeria. Launching 7 January 2027.`}
        path={`/legal/${toPath(d.title)}`}
        breadcrumb={d.title}
      />
      <p><Link to="/">Back to home</Link></p>
      <h1>{d.title}</h1>
      <p className="muted small">Last updated: {formatPolicyDate(POLICY_VERSION)}. {COMPANY.product} is built and operated by {COMPANY.legalName}.</p>
      <p>{d.intro}</p>
      {d.sections.map((s) => <section key={s.h}><h2>{s.h}</h2>{s.p.map((t, i) => <p key={i}>{t}</p>)}</section>)}
      <section><h2>Changes to our policies</h2>
        {POLICY_HISTORY.map((h) => <p key={h.date}><strong>{formatPolicyDate(h.date)}.</strong> {h.note}</p>)}</section>
      <p className="small links">{DOCS.filter((x) => x !== d).map((x) => <Link key={x.title} to={`/legal/${toPath(x.title)}`}>{x.title}</Link>)}</p>
    </main>
  );
}
