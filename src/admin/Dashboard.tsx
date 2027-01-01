import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { supabase } from '../lib/supabase';
import { useSchools } from './hooks';
import { actionLabel, daysLeft, summarise, type AdminSchool } from './logic';

/** Counts up from 0 to n. Jumps straight to n when the person prefers reduced motion. */
function useCount(n: number) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setV(n); return; }
    let raf = 0; const t0 = performance.now();
    const step = (t: number) => { const p = Math.min(1, (t - t0) / 700); setV(Math.round(n * p)); if (p < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [n]);
  return v;
}

const ICONS: Record<string, string> = {
  school: 'M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6',
  clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  wait: 'M6 3h12M6 21h12M7 3v4l5 5-5 5v4M17 3v4l-5 5 5 5v4',
  stop: 'M12 3l9 16H3zM12 10v4M12 17h.01',
  users: 'M16 11a4 4 0 1 0-8 0M4 21a8 8 0 0 1 16 0',
};
const Icon = ({ name }: { name: string }) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[name]} /></svg>;

function Kpi({ label, n, icon }: { label: string; n: number; icon: string }) {
  const v = useCount(n);
  return <div className="card kpi-card"><span className="kpi-ico"><Icon name={icon} /></span><div><p className="muted small">{label}</p><p className="kpi">{v}</p></div></div>;
}

/** New schools per month for the last 6 months. */
export function monthlyCounts(list: AdminSchool[], now = new Date()): { label: string; n: number }[] {
  const out: { label: string; n: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const n = list.filter((s) => { const c = new Date(s.created_at); return c.getFullYear() === d.getFullYear() && c.getMonth() === d.getMonth(); }).length;
    out.push({ label: d.toLocaleString('en-GB', { month: 'short' }), n });
  }
  return out;
}

export function BarChart({ data }: { data: { label: string; n: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.n));
  return (
    <svg viewBox="0 0 300 140" role="img" aria-label={`New schools per month: ${data.map((d) => `${d.label} ${d.n}`).join(', ')}`} className="chart">
      {data.map((d, i) => { const h = (d.n / max) * 90; return (
        <g key={d.label}><rect x={14 + i * 47} y={104 - h} width="30" height={h} rx="9" fill="var(--primary)" /><text x={29 + i * 47} y={98 - h} textAnchor="middle" fontSize="11" fill="var(--ink-2)">{d.n}</text>
          <text x={29 + i * 47} y="124" textAnchor="middle" fontSize="11" fill="var(--ink-3)">{d.label}</text></g>); })}
    </svg>
  );
}

export function Donut({ parts }: { parts: { label: string; n: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + p.n, 0);
  const R = 42, C = 2 * Math.PI * R; let off = 0;
  return (
    <div className="donut-row">
      <svg viewBox="0 0 120 120" width="140" height="140" role="img" aria-label={parts.map((p) => `${p.label} ${p.n}`).join(', ')}>
        <circle cx="60" cy="60" r={R} fill="none" stroke="var(--panel-2)" strokeWidth="16" />
        {total > 0 && parts.map((p) => { const len = (p.n / total) * C; const el = <circle key={p.label} cx="60" cy="60" r={R} fill="none" stroke={p.color} strokeWidth="16" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} transform="rotate(-90 60 60)" />; off += len; return el; })}
        <text x="60" y="66" textAnchor="middle" fontSize="20" fontWeight="700" fill="var(--ink)">{total}</text>
      </svg>
      <ul className="legend">{parts.map((p) => <li key={p.label}><i style={{ background: p.color }} />{p.label}: {p.n}</li>)}</ul>
    </div>
  );
}

export function Dashboard() {
  const { list, error } = useSchools();
  const { session } = useAuth();
  const [activity, setActivity] = useState<{ id: number; created_at: string; action: string; school_id: string | null }[]>([]);
  useEffect(() => { supabase.from('audit_log').select('id,created_at,action,school_id').order('created_at', { ascending: false }).limit(6).then(({ data }) => setActivity(data ?? [])); }, []);
  if (error) return <p role="alert" className="error">{error}</p>;
  if (!list) return <p>Loading...</p>;
  const s = summarise(list);
  const name = new Map(list.map((x) => [x.id, x.name]));
  const soon = list.filter((x) => x.status === 'trial' && (daysLeft(x.trial_ends_at) ?? 0) > 0 && (daysLeft(x.trial_ends_at) ?? 0) <= 7);
  const ended = list.filter((x) => x.status === 'trial' && (daysLeft(x.trial_ends_at) ?? 0) <= 0);
  const first = (session?.user.email ?? '').split('@')[0];
  const parts = [
    { label: 'Active', n: s.active, color: 'var(--primary)' }, { label: 'Trial', n: s.trials, color: 'var(--marker)' },
    { label: 'Waiting', n: s.waiting, color: '#9AA3C7' }, { label: 'Ended', n: s.ended, color: '#D0463B' },
  ];
  return (
    <div>
      <section className="hero-banner"><h2>Hello{first ? `, ${first}` : ''}</h2>
        <p>{s.waiting > 0 ? `${s.waiting} school${s.waiting === 1 ? ' is' : 's are'} waiting for your approval.` : 'No schools are waiting for approval.'}</p></section>
      <div className="kpis">
        <Kpi label="Active schools" n={s.active} icon="school" /><Kpi label="Trials running" n={s.trials} icon="clock" />
        <Kpi label="Waiting approval" n={s.waiting} icon="wait" /><Kpi label="Trials ended" n={s.ended} icon="stop" /><Kpi label="Pupils" n={s.students} icon="users" />
      </div>
      <div className="two-col">
        <div className="card"><h3>New schools per month</h3><BarChart data={monthlyCounts(list)} /></div>
        <div className="card"><h3>Schools by status</h3><Donut parts={parts} /></div>
      </div>
      <div className="two-col">
        <div className="card"><h3>Needs attention</h3>
          {s.waiting + soon.length + ended.length === 0 && <p className="muted">Nothing needs attention.</p>}
          {s.waiting > 0 && <p><span className="dot warn" />{s.waiting} waiting for approval</p>}
          {soon.map((x) => <p key={x.id}><span className="dot warn" />{x.name}: trial ends in {daysLeft(x.trial_ends_at)} days</p>)}
          {ended.map((x) => <p key={x.id}><span className="dot bad" />{x.name}: trial ended</p>)}</div>
        <div className="card"><h3>Recent activity</h3>
          {activity.length === 0 && <p className="muted">Nothing recorded yet.</p>}
          {activity.map((a) => <p key={a.id} className="small"><strong>{actionLabel(a.action)}</strong> · {a.school_id ? name.get(a.school_id) ?? '' : 'Platform'} · {new Date(a.created_at).toLocaleDateString('en-GB')}</p>)}</div>
      </div>
    </div>
  );
}
