import { DEMO_SLUG } from '../lib/demo';
import { schoolHomeUrl } from '../lib/tenant';
import { ROOT_DOMAIN } from '../lib/supabase';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatNaira, type Plan } from '../admin/logic';
import { supabase } from '../lib/supabase';
import { COMPANY } from '../legal/company';
import { LEGAL } from '../workspace/Workspace';
import { toPath } from '../lib/roles';
import { Demos } from './Demos';
import { BadgeCheck, CalendarCheck, Globe, GraduationCap, Smartphone, Wallet } from 'lucide-react';
import { Wordmark } from './Brand';
import { ThemeToggle } from '../components/ThemeToggle';

const FEATURES = [
  [Wallet, 'Fee tracking and receipts', 'Set fees per class, record bank transfers and cash, confirm proof of payment, and see who owes what in one list.'],
  [GraduationCap, 'Results and report cards', 'Teachers enter scores, totals, grades and positions are computed for you, and branded report cards are ready to print or share.'],
  [CalendarCheck, 'Daily attendance', 'Take the class register on a phone in under a minute. Summaries flow straight onto report cards.'],
  [Smartphone, 'Parent portal as an app', 'Parents see fees, results, attendance and notices on their phone. It installs like an app, even on weak networks.'],
  [BadgeCheck, 'Role-based workspaces', 'The bursar sees fees, teachers see their classes. Nobody can view or change what is not theirs, and every change is logged.'],
  [Globe, 'Your own school link', 'Register once and get a portal at your own address, with your logo and colours.'],
] as const;
const STEPS = [['Register your school', 'Name, owner and phone number. You get your school link.'], ['Set up your school', 'Classes, subjects, grading, fees and payment methods with a guided wizard.'],
  ['Add staff and students', 'Invite staff by role and import your class lists from Excel.'], ['Open to parents', 'Send access. Parents install the app and see fees and results.']];
const ROLES = [['Proprietor', 'Oversight, reports, staff control'], ['Bursar', 'Fees, receipts, debtors'], ['Principal', 'Approves results and comments'], ['Teacher', 'Own classes, scores, attendance'], ['Registrar', 'Students, parents, notices'], ['Parent', 'Only their own children']];

export function Landing() {
  const demoHref = schoolHomeUrl(DEMO_SLUG, ROOT_DOMAIN, window.location);
  const [plans, setPlans] = useState<Plan[]>([]);
  useEffect(() => { supabase.from('plans').select('*').eq('active', true).order('sort').then(({ data }) => setPlans((data ?? []) as Plan[])); }, []);

  return (
    <div className="landing">
      <header className="l-nav">
        <div className="l-wrap">
          <Wordmark />
          <nav aria-label="Site"><a href="#features">Features</a><a href="#pricing">Pricing</a><ThemeToggle /><Link to="/find" className="btn ghost">Log in</Link><Link to="/register" className="btn primary">Register your school</Link></nav>
        </div>
      </header>
      <section className="l-hero">
        <div className="l-wrap">
          <div>
            <p className="eyebrow">Built for small private schools in Nigeria</p>
            <h1>Fees, results and parents. One calm place.</h1>
            <p className="lede">Track school fees, produce report cards in minutes and keep every parent informed. Your school gets its own portal link, and every staff member gets a workspace made for their role.</p>
            <div className="l-cta"><Link className="btn primary lg" to="/register">Start your 30-day free trial</Link><a className="btn lg" href="#how">See how it works</a><a className="btn ghost lg" href={demoHref}>Open the demo school</a></div>
            <p className="l-fine">No card needed. Set up in an afternoon.</p>
          </div>
          <div className="shot">
            <div className="frame">
              <div className="frame-bar" aria-hidden="true"><i /><i /><i /></div>
              <img src="/screens/owner.webp" width="1280" height="800" alt="Proprietor overview: pupils, fees collected, outstanding fees, attendance, and fee collection by class" />
            </div>
            <div className="phone"><img src="/screens/parent.webp" width="440" height="952" alt="Parent app on a phone: each child's fee balance with a button to view and pay" /></div>
          </div>
        </div>
      </section>
      <section id="features" className="l-sec">
        <div className="l-wrap l-split">
          <div><p className="eyebrow">Everything a small school needs</p><h2>Less paperwork. More teaching.</h2><p className="sub">Six jobs that eat a school office's week, done in one system.</p></div>
          <ul className="l-rows">{FEATURES.map(([Icon, t, d]) => <li key={t}><Icon aria-hidden="true" /><div><h3>{t}</h3><p>{d}</p></div></li>)}</ul>
        </div>
      </section>
      <Demos plans={plans} />
      <section className="l-sec alt"><div className="l-wrap">
        <h2>See it in action</h2><p className="sub">The same screens your school will use, shown with sample data.</p>
        <div className="l-shots">
          <figure><img src="/screens/bursar.webp" width="1280" height="800" loading="lazy" alt="Bursar screen: pupils with outstanding fees, with buttons to remind a parent on WhatsApp" /><figcaption>The bursar sees who owes what and reminds parents in one tap.</figcaption></figure>
          <figure className="phones"><img src="/screens/parent-fees.webp" width="440" height="952" loading="lazy" alt="Parent app on a phone: the fee breakdown for one child, with the total and balance" /><figcaption>Parents see fees, results and notices on their phone.</figcaption></figure>
        </div>
      </div></section>
      <section id="how" className="l-sec"><div className="l-wrap"><h2>Live in an afternoon</h2><p className="sub">From sign-up to your first parent login in four steps.</p>
        <ol className="l-steps">{STEPS.map(([t, d], i) => <li key={t}><span aria-hidden="true">{String(i + 1).padStart(2, '0')}</span><h3>{t}</h3><p>{d}</p></li>)}</ol></div></section>
      <section className="l-sec alt"><div className="l-wrap"><h2>Everyone sees what they need. Nothing more.</h2><p className="sub">Each role gets its own workspace, locked in the system, not just hidden behind a menu. Every score and payment change leaves a record.</p>
        <div className="l-roles">{ROLES.map(([t, d]) => <article key={t}><h3>{t}</h3><p>{d}</p></article>)}</div></div></section>
      <section id="pricing" className="l-sec"><div className="l-wrap"><h2>Simple pricing, billed per term</h2><p className="sub">30 days free. Pick a plan by school size, and save when you pay for the full year.</p>
        <div className="l-plans">{plans.map((p) => <article key={p.id}><h3>{p.name}</h3><p className="muted">Up to {p.student_limit} pupils</p>
          <p className="price">{formatNaira(p.price_term)} <small>a term</small></p><p className="muted small">or {formatNaira(p.price_year)} a year</p></article>)}</div></div></section>
      <section className="l-sec cta-band"><div className="l-wrap"><h2>Ready to run your school the easy way?</h2><p>Register in minutes and try everything free for 30 days.</p><Link className="btn primary lg" to="/register">Start your free trial</Link></div></section>
      <section className="l-sec"><div className="l-wrap"><h2>Already have a school here?</h2><p className="sub">Find it by name and log in as staff, parent or student.</p><div className="l-cta"><Link className="btn primary" to="/find">Log in</Link><a className="btn" href={demoHref}>Try the demo school</a></div></div></section>
      <footer className="l-foot"><div className="l-wrap"><p>© 2026 Gradeva. Built by {COMPANY.legalName}. All rights reserved.{(COMPANY.supportEmail || COMPANY.supportPhone) && <><br />{[COMPANY.supportEmail, COMPANY.supportPhone].filter(Boolean).join(' · ')}</>}</p><p>{LEGAL.map((l) => <Link key={l} to={`/legal/${toPath(l)}`}>{l}</Link>)}<Link to="/admin">Admin</Link></p></div></footer>
    </div>
  );
}
