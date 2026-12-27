import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, CalendarCheck, Globe, GraduationCap, Smartphone, Wallet } from 'lucide-react';
import { Wordmark } from './Brand';
import { ThemeToggle } from '../components/ThemeToggle';
import { COMPANY } from '../legal/company';
import { LEGAL } from '../workspace/Workspace';
import { toPath } from '../lib/roles';
import { formatNaira, type Plan } from '../admin/logic';
import { supabase } from '../lib/supabase';
import { LAUNCH_DATE, NAV, Seo } from '../lib/seo';

export function SiteHeader() {
  return (
    <header className="l-nav">
      <div className="l-wrap">
        <Wordmark />
        <nav aria-label="Site">
          {NAV.map((n) => <Link key={n.path} to={n.path}>{n.name}</Link>)}
          <ThemeToggle />
          <Link to="/find" className="btn ghost">Log in</Link>
          <Link to="/register" className="btn primary">Register your school</Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="l-foot">
      <div className="l-wrap">
        <p>© 2026 Gradeva. Built by {COMPANY.legalName}. Launching {LAUNCH_DATE}. All rights reserved.
          {(COMPANY.supportEmail || COMPANY.supportPhone) && <><br />{[COMPANY.supportEmail, COMPANY.supportPhone].filter(Boolean).join(' · ')}</>}</p>
        <p>
          {NAV.map((n) => <Link key={n.path} to={n.path}>{n.name}</Link>)}
          {LEGAL.map((l) => <Link key={l} to={`/legal/${toPath(l)}`}>{l}</Link>)}
          <Link to="/admin">Admin</Link>
        </p>
      </div>
    </footer>
  );
}

function Shell({ seo, eyebrow, heading, lede, children }: {
  seo: Parameters<typeof Seo>[0];
  eyebrow: string;
  heading: string;
  lede: string;
  children: ReactNode;
}) {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return (
    <div className="landing">
      <Seo {...seo} />
      <SiteHeader />
      <main>
        <section className="l-sec l-page-head">
          <div className="l-wrap">
            <p className="eyebrow">{eyebrow}</p>
            <h1>{heading}</h1>
            <p className="sub">{lede}</p>
          </div>
        </section>
        {children}
        <section className="l-sec cta-band">
          <div className="l-wrap">
            <h2>Gradeva launches {LAUNCH_DATE}</h2>
            <p>Register your school ahead of launch and try everything free for 30 days. No card needed.</p>
            <Link className="btn primary lg" to="/register">Register your school</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

const FEATURES = [
  [Wallet, 'Fee tracking and receipts', 'Set fees per class, record bank transfers and cash, confirm proof of payment, and see who owes what in one list.'],
  [GraduationCap, 'Results and report cards', 'Teachers enter scores, totals, grades and positions are computed for you, and branded report cards are ready to print or share.'],
  [CalendarCheck, 'Daily attendance', 'Take the class register on a phone in under a minute. Summaries flow straight onto report cards.'],
  [Smartphone, 'Parent portal as an app', 'Parents see fees, results, attendance and notices on their phone. It installs like an app, even on weak networks.'],
  [BadgeCheck, 'Role-based workspaces', 'The bursar sees fees, teachers see their classes. Nobody can view or change what is not theirs, and every change is logged.'],
  [Globe, 'Your own school link', 'Register once and get a portal at your own address, with your logo and colours.'],
] as const;

const STEPS = [
  ['Register your school', 'Name, owner and phone number. You get your school link.'],
  ['Set up your school', 'Classes, subjects, grading, fees and payment methods with a guided wizard.'],
  ['Add staff and students', 'Invite staff by role and import your class lists from Excel.'],
  ['Open to parents', 'Send access. Parents install the app and see fees and results.'],
] as const;

export function FeaturesPage() {
  return (
    <Shell
      seo={{
        title: 'Gradeva Features | Fees, Results, Attendance & Parent Portal',
        description: 'Gradeva features for Nigerian private schools: fee tracking and receipts, results and report cards, daily attendance, a parent portal app and role-based staff workspaces. Launching 7 January 2027.',
        path: '/features',
        breadcrumb: 'Features',
      }}
      eyebrow="Features"
      heading="Everything a small school needs"
      lede="Six jobs that eat a school office's week, done in one system built for small private schools in Nigeria."
    >
      <section className="l-sec alt">
        <div className="l-wrap">
          <ul className="l-rows">
            {FEATURES.map(([Icon, t, d]) => (
              <li key={t}><Icon aria-hidden="true" /><div><h3>{t}</h3><p>{d}</p></div></li>
            ))}
          </ul>
        </div>
      </section>
      <section className="l-sec">
        <div className="l-wrap">
          <h2>See it in action</h2>
          <p className="sub">The same screens your school will use, shown with sample data.</p>
          <div className="l-shots">
            <figure>
              <img src="/screens/bursar.webp" width="1280" height="800" loading="lazy" alt="Bursar screen: pupils with outstanding fees, with buttons to remind a parent on WhatsApp" />
              <figcaption>The bursar sees who owes what and reminds parents in one tap.</figcaption>
            </figure>
            <figure className="phones">
              <img src="/screens/parent-fees.webp" width="440" height="952" loading="lazy" alt="Parent app on a phone: the fee breakdown for one child, with the total and balance" />
              <figcaption>Parents see fees, results and notices on their phone.</figcaption>
            </figure>
          </div>
          <p className="sub">Compare <Link to="/pricing">Gradeva pricing</Link> or read <Link to="/about">about Gradeva</Link>.</p>
        </div>
      </section>
    </Shell>
  );
}

export function PricingPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  useEffect(() => {
    supabase.from('plans').select('*').eq('active', true).order('sort')
      .then(({ data }) => setPlans((data ?? []) as Plan[]));
  }, []);
  return (
    <Shell
      seo={{
        title: 'Gradeva Pricing | School Management Plans in Naira',
        description: 'Gradeva pricing for Nigerian private schools, billed per term with a 30-day free trial and no card needed. Starter is ₦45,000 a term, Growth ₦90,000 a term and Premium ₦150,000 a term; paying for a year costs two and a half terms.',
        path: '/pricing',
        breadcrumb: 'Pricing',
      }}
      eyebrow="Pricing"
      heading="Simple pricing, billed per term"
      lede="30 days free. Pick a plan by school size. Pay for a full year (three terms) for the price of two and a half terms."
    >
      <section className="l-sec alt">
        <div className="l-wrap">
          {plans.length > 0 ? (
            <div className="l-plans">
              {plans.map((p) => (
                <article key={p.id}>
                  <h3>{p.name}</h3>
                  <p className="muted">Up to {p.student_limit} pupils</p>
                  <p className="price">{formatNaira(p.price_term)} <small>a term</small></p>
                  <p className="muted small">or {formatNaira(p.price_year)} a year</p>
                </article>
              ))}
            </div>
          ) : (
            <p className="sub">Starter ₦45,000 a term, Growth ₦90,000 a term, Premium ₦150,000 a term. A full year costs two and a half terms. Every school starts with a 30-day free trial, and no card is needed to register.</p>
          )}
          <p className="sub l-plans-note">Every plan includes <Link to="/features">fee tracking, results, attendance and the parent portal</Link>. Billing and refund rules are in our <Link to="/legal/billing-and-refunds">Billing and refunds</Link> policy.</p>
        </div>
      </section>
    </Shell>
  );
}

export function AboutPage() {
  return (
    <Shell
      seo={{
        title: 'About Gradeva | School Management by Sephry Tech',
        description: 'Gradeva is school management software by Sephry Tech for small private schools in Nigeria, covering fees, results, attendance and parents. Launching 7 January 2027.',
        path: '/about',
        breadcrumb: 'About',
      }}
      eyebrow="About Gradeva"
      heading="Fees, results and parents. One calm place."
      lede={`Gradeva is built by ${COMPANY.legalName} for small private schools in Nigeria. It launches on ${LAUNCH_DATE}.`}
    >
      <section className="l-sec alt">
        <div className="l-wrap">
          <h2>Why Gradeva exists</h2>
          <p className="sub">Track school fees, produce report cards in minutes and keep every parent informed. Your school gets its own portal link, and every staff member gets a workspace made for their role: the proprietor sees oversight and reports, the bursar sees fees and debtors, teachers see their own classes, and parents see only their own children.</p>
          <h2>How it works</h2>
          <ol className="l-steps">
            {STEPS.map(([t, d], i) => (
              <li key={t}><span aria-hidden="true">{String(i + 1).padStart(2, '0')}</span><h3>{t}</h3><p>{d}</p></li>
            ))}
          </ol>
          <p className="sub">See the full <Link to="/features">feature list</Link>, check <Link to="/pricing">pricing</Link>, or visit <Link to="/support">support</Link> if you need a hand.</p>
        </div>
      </section>
    </Shell>
  );
}

export function SupportPage() {
  return (
    <Shell
      seo={{
        title: 'Gradeva Support | Help for Schools, Staff & Parents',
        description: 'Gradeva support and getting-started help: register your school, find your school login, set up classes and fees, and read our terms and privacy policy. Launching 7 January 2027.',
        path: '/support',
        breadcrumb: 'Support',
      }}
      eyebrow="Support"
      heading="Help, in plain steps"
      lede="Getting started with Gradeva, finding your school, and where to ask for help."
    >
      <section className="l-sec alt">
        <div className="l-wrap">
          <h2>Getting started</h2>
          <ol className="l-steps">
            {STEPS.map(([t, d], i) => (
              <li key={t}><span aria-hidden="true">{String(i + 1).padStart(2, '0')}</span><h3>{t}</h3><p>{d}</p></li>
            ))}
          </ol>
          <h2>Already have a school here?</h2>
          <p className="sub">Find it by name and log in as staff, parent or student.</p>
          <div className="l-cta"><Link className="btn primary" to="/find">Find your school and log in</Link></div>
          <h2>Ask for help</h2>
          <p className="sub">
            {COMPANY.supportEmail || COMPANY.supportPhone
              ? <>Reach us at {[COMPANY.supportEmail, COMPANY.supportPhone].filter(Boolean).join(' · ')}.</>
              : <>Signed-in schools can reach us from the Support tab under School settings in the app.</>}
            {' '}Our <Link to="/legal/terms-of-service">Terms of Service</Link>, <Link to="/legal/privacy-policy">Privacy Policy</Link> and <Link to="/legal/billing-and-refunds">Billing and refunds</Link> policy explain how Gradeva works.
          </p>
        </div>
      </section>
    </Shell>
  );
}
