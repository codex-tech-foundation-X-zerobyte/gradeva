import { useState } from 'react';
import { formatNaira, type Plan } from '../admin/logic';

const ROOT = (import.meta.env.VITE_ROOT_DOMAIN as string | undefined) || 'yourdomain.com';
const grade = (t: number) => (t >= 70 ? 'A' : t >= 60 ? 'B' : t >= 50 ? 'C' : t >= 45 ? 'D' : t >= 40 ? 'E' : 'F');
const num = (v: string, max: number) => Math.min(max, Math.max(0, Number(v.replace(/\D/g, '')) || 0));
const ROLES: [string, string, string][] = [
  ['Teacher', 'Own classes, scores, attendance', 'Fees, other classes, staff'],
  ['Bursar', 'Fees, receipts, debtors', 'Results, staff records'],
  ['Parent', 'Own child only: fees, results, notices', 'Any other child'],
];

/** Landing page demos. Sample data only, nothing is saved. Tap works the same as hover. */
export function Demos({ plans }: { plans: Plan[] }) {
  const [ca, setCa] = useState('28');
  const [exam, setExam] = useState('58');
  const total = num(ca, 40) + num(exam, 60);
  const [amount, setAmount] = useState('40000');
  const paid = Math.min(Number(amount.replace(/\D/g, '')) || 0, 500000);
  const [role, setRole] = useState(0);
  const [name, setName] = useState('St. Mary Primary');
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 24) || 'yourschool';
  const [pupils, setPupils] = useState(200);
  const plan = plans.find((p) => p.student_limit >= pupils) ?? plans[plans.length - 1];

  return (
    <section className="l-sec alt" id="demos"><div className="l-wrap">
      <p className="eyebrow">Try it now</p><h2>See how Gradeva works before you sign up</h2>
      <p className="sub">Sample data only. Type, tap or slide.</p>
      <div className="demo-grid">
        <article className="demo"><h3>1. Type scores</h3>
          <div className="demo-row"><label>CA (40)<input inputMode="numeric" value={ca} onChange={(e) => setCa(e.target.value)} /></label><label>Exam (60)<input inputMode="numeric" value={exam} onChange={(e) => setExam(e.target.value)} /></label></div>
          <p className="demo-out" aria-live="polite">Total <b>{total}</b> · Grade <b>{grade(total)}</b> · Position <b>{total >= 85 ? '1st' : total >= 70 ? '3rd' : '12th'}</b></p>
          <p className="muted small">Comment written for you: {total >= 70 ? 'An excellent term. Keep it up.' : total >= 50 ? 'Good effort. More practice will help.' : 'Needs extra support in class.'}</p></article>
        <article className="demo"><h3>2. Type a payment</h3>
          <label>Amount paid (₦)<input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          <p className="demo-out" aria-live="polite">Receipt sent to parent for <b>{formatNaira(paid)}</b></p>
          <p className="muted small">Balance left: {formatNaira(Math.max(0, 85000 - paid))}. Proprietor sees it at once.</p></article>
        <article className="demo"><h3>3. Tap a role</h3>
          <div className="demo-tabs">{ROLES.map(([r], i) => <button key={r} className={i === role ? 'on' : ''} onMouseEnter={() => setRole(i)} onClick={() => setRole(i)}>{r}</button>)}</div>
          <p className="demo-out" aria-live="polite"><span className="dot ok" />Can see: {ROLES[role][1]}</p><p className="muted small"><span className="dot bad" />Cannot see: {ROLES[role][2]}</p></article>
        <article className="demo"><h3>4. Your school link</h3>
          <label>School name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <p className="demo-out" aria-live="polite"><b>{slug}.{ROOT}</b></p><p className="muted small">Staff, Parent and Student apps are ready to install.</p></article>
        <article className="demo wide"><h3>5. Slide your pupil count</h3>
          <label>{pupils} pupils<input type="range" min={20} max={1000} step={10} value={pupils} onChange={(e) => setPupils(Number(e.target.value))} /></label>
          <p className="demo-out" aria-live="polite">{plan ? <>Plan <b>{plan.name}</b> · <b>{formatNaira(plan.price_term)}</b> a term</> : 'Plans load from the platform.'}</p></article>
      </div>
    </div></section>
  );
}
