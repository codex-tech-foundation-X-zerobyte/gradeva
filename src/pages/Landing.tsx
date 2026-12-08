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

const FEATURES = [
  ['Fees and receipts', 'Set fees per class and term. Record cash, transfer and POS payments, confirm proof of payment and issue numbered receipts. See who owes what in one list.'],
  ['Results and report cards', 'Teachers enter CA and exam scores. Totals, grades and positions are worked out for you, and branded report cards are ready to print or share.'],
  ['Attendance', 'Take the register on a phone in under a minute, for pupils and staff. See who was absent, and when.'],
  ['Timetable', 'Set periods and lessons for each class. No teacher is booked twice, and teachers and families see their own timetable.'],
  ['CBT exams', 'Set questions on the computer and write a 6-letter code on the board. Pupils write live, and marks go into CA or Exam as drafts.'],
  ['Admissions', 'Open an online application form, admit or waitlist each child, and create the parent login at the same time.'],
  ['Parents on their phones', 'Parents see fees, results, attendance and notices on their phone. It installs like an app and works on weak networks.'],
  ['Works offline for scores and attendance', 'Scores and attendance save on the phone when the network drops, and sync when it is back. Money is never handled offline.'],
];
const STEPS = [['Register your school', 'Your name, the school name and a phone number. You get your own school link.'], ['Set up your school', 'Classes, subjects, grading, fees and payment methods, with a guided wizard.'],
  ['Invite staff and parents', 'Add staff by role and import your class lists from Excel. Parents get their login and install the app on their phone.']];
const ROLES = [['Proprietor', 'Oversight, reports, staff control'], ['Bursar', 'Fees, receipts, debtors'], ['Principal', 'Approves results and comments'], ['Teacher', 'Own classes, scores, attendance'], ['Registrar', 'Students, parents, notices'], ['Parent', 'Only their own children']];

export function Landing() {
  const demoHref = schoolHomeUrl(DEMO_SLUG, ROOT_DOMAIN, window.location);
  const [plans, setPlans] = useState<Plan[]>([]);
  useEffect(() => { supabase.from('plans').select('*').eq('active', true).order('sort').then(({ data }) => setPlans((data ?? []) as Plan[])); }, []);

  return (
    <div className="landing">
      <header className="l-nav">
        <Link to="/" aria-label="Gradeva home"><img src="/logo.png" alt="Gradeva" height={36} /></Link>
        <nav aria-label="Site"><a href="#features">Features</a><a href="#pricing">Pricing</a><Link to="/find" className="btn ghost-dark">Find my school</Link><Link to="/find" className="btn ghost-dark">Log in</Link><Link to="/register" className="btn gold">Register your school</Link></nav>
      </header>
      <section className="l-hero">
        <div>
          <p className="eyebrow">Built for small private schools in Nigeria</p>
          <h1>Fees, results and attendance. One place for your whole school.</h1>
          <p>Gradeva keeps school fees, report cards and the daily register together, so the proprietor, bursar, teachers and parents all see the same true picture.</p>
          <div className="l-cta"><Link className="btn gold" to="/register">Register your school</Link><a className="btn ghost" href={demoHref}>Open the demo school</a></div>
          <p>30-day free trial · No card needed · Works on phones, even on weak networks</p>
        </div>
        <div className="l-dash" aria-hidden="true">
          <div className="l-bars">{[40, 62, 48, 80, 66, 92].map((h, i) => <i key={i} style={{ height: `${h}%`, animationDelay: `${i * 90}ms` }} />)}</div>
          <div className="l-kpis"><b>₦4.2M<small>Collected this term</small></b><b>₦860k<small>Fees still owed</small></b><b>96%<small>Attendance today</small></b></div>
          <p className="muted small">Sample figures from the demo school.</p>
        </div>
      </section>
      <section id="how" className="l-sec"><p className="eyebrow dark">How it works</p><h2>Live in an afternoon</h2>
        <p className="muted">From sign-up to your first parent login in three steps.</p>
        <ol className="l-steps">{STEPS.map(([t, d], i) => <li key={t}><span>{i + 1}</span><h3>{t}</h3><p>{d}</p></li>)}</ol></section>
      <section id="features" className="l-sec alt"><p className="eyebrow dark">What Gradeva does</p><h2>Everything a small school needs, in one place.</h2>
        <div className="l-grid">{FEATURES.map(([t, d]) => <article key={t}><h3>{t}</h3><p>{d}</p></article>)}</div></section>
      <section className="l-sec"><h2>Everyone sees what they need. Nothing more.</h2><p className="muted">Each role gets its own workspace, locked in the system, not just hidden behind a menu. Every score and payment change leaves a record.</p>
        <div className="l-grid">{ROLES.map(([t, d]) => <article key={t}><h3>{t}</h3><p>{d}</p></article>)}</div></section>
      <section className="l-sec alt"><h2>See it in action</h2><p className="muted">Previews with sample data, showing the same screens your school will use.</p>
        <div className="l-shots">
          <figure><img src="/screens/proprietor.webp" width="1000" height="418" loading="lazy" alt="Proprietor overview: pupils, fees collected, outstanding fees, attendance, and fee collection by class" /><figcaption>The proprietor sees the whole school at a glance.</figcaption></figure>
          <figure><img src="/screens/bursar.webp" width="1000" height="401" loading="lazy" alt="Bursar screen: payments waiting to be confirmed, and a form to record cash payments" /><figcaption>The bursar confirms payments and issues receipts.</figcaption></figure>
          <figure className="phones"><img src="/screens/parent.webp" width="1000" height="633" loading="lazy" alt="Parent app on a phone: fee balance, school fees, and a report card" /><figcaption>Parents see fees, results and notices on their phone.</figcaption></figure>
        </div></section>
      <Demos plans={plans} />
      <section id="pricing" className="l-sec alt"><p className="eyebrow dark">Pricing</p><h2>Simple pricing, billed per term</h2>
        <p className="muted">Pick a plan by school size. Every plan includes the full workspace: fees, results, attendance, timetable, CBT and admissions.</p>
        <div className="l-grid">{plans.map((p) => <article key={p.id}><h3>{p.name}</h3>
          <p><strong>{formatNaira(p.price_term)}</strong> a term</p><p className="muted small">or {formatNaira(p.price_year)} a year</p>
          <ul><li>Up to {p.student_limit} pupils</li><li>{p.storage_gb} GB storage for payment proofs and pupil documents</li>{p.ai_credit_naira > 0 && <li>AI credit {formatNaira(p.ai_credit_naira)} a term — coming soon</li>}</ul></article>)}</div>
        {plans.length === 0 && <p className="muted">Prices load from the platform — check back in a moment.</p>}
        <p className="muted small">30 days free. Pick a plan by school size, and save when you pay for the full year.</p></section>
      <section className="l-sec"><p className="eyebrow dark">Try it first</p><h2>Walk around the demo school</h2>
        <p className="muted">Greenfield Nursery and Primary School (Demo) is a sample school with real-looking data. It is read-only, so nothing you do there is saved. Enter as Proprietor, Principal, Bursar, Teacher or Parent, and see the school the way each of them sees it.</p>
        <a className="btn gold" href={demoHref}>Open the demo school</a></section>
      <section className="l-sec alt"><h2>Already have a school here?</h2><p className="muted">Find it by name and log in as staff, parent or student.</p><Link className="btn gold" to="/find">Find my school</Link></section>
      <section className="l-sec cta-band"><h2>Ready to run your school the easy way?</h2><p>Register in minutes and try everything free for 30 days. No card needed.</p><Link className="btn gold" to="/register">Register your school</Link></section>
      <footer className="l-foot"><p>© 2026 Gradeva. Built by {COMPANY.legalName}. All rights reserved.{(COMPANY.supportEmail || COMPANY.supportPhone) && <><br />{[COMPANY.supportEmail, COMPANY.supportPhone].filter(Boolean).join(' · ')}</>}</p><p>{LEGAL.map((l) => <Link key={l} to={`/legal/${toPath(l)}`}>{l}</Link>)}<Link to="/admin">Admin</Link></p></footer>
    </div>
  );
}
