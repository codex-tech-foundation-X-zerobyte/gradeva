import { useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { formatNaira } from '../lib/format';
import { supabase } from '../lib/supabase';
import type { SchoolRow } from '../setup/shared';

interface Plan { id: string; name: string; student_limit: number; price_term: number; price_year: number }

/** The school pays Gradeva for its plan. Paystack tells our server, which switches the plan on. */
export function Billing({ row, reload }: { row: SchoolRow; reload: () => void }) {
  const { school } = useSchool();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const returning = new URLSearchParams(window.location.search).has('reference');
  useEffect(() => { supabase.from('plans').select('*').eq('active', true).order('sort').then(({ data }) => setPlans((data ?? []) as Plan[])); }, []);
  useEffect(() => { if (!returning) return; let n = 0; const t = setInterval(() => { reload(); if (++n >= 6) clearInterval(t); }, 3000); return () => clearInterval(t); }, [returning, reload]);

  async function pay(plan: Plan, period: 'term' | 'year') {
    if (!school) return;
    setBusy(true); setMsg(null);
    const base = `${window.location.origin}${window.location.pathname}`;
    const { data, error } = await supabase.functions.invoke('billing-pay', { body: { school_id: school.id, plan_id: plan.id, period, return_url: window.location.search.includes('school=') ? `${base}?school=${school.slug}` : base } });
    setBusy(false);
    if (error || data?.error || !data?.url) { setMsg(data?.error ?? 'Could not start the payment. Please try again.'); return; }
    window.location.href = data.url;
  }

  const trialLeft = row.trial_ends_at ? Math.ceil((new Date(row.trial_ends_at).getTime() - Date.now()) / 86_400_000) : null;
  const status = row.status === 'active' ? (row.paid_until ? `Paid until ${new Date(row.paid_until).toLocaleDateString('en-GB')}` : 'Active')
    : row.status === 'trial' ? `Free trial${trialLeft !== null ? `: ${Math.max(trialLeft, 0)} days left` : ''}` : row.status === 'pending' ? 'Waiting for Gradeva approval' : 'Read-only until you pay';
  return (
    <div>
      <p><strong>{status}</strong></p>
      {returning && <p role="status">Checking your payment. This page updates by itself.</p>}
      <div className="kpis">{plans.map((p) => (
        <div className="card" key={p.id}><h3>{p.name}{row.plan_id === p.id ? ' (your plan)' : ''}</h3><p className="muted small">Up to {p.student_limit} pupils</p>
          <p><button className="btn primary" disabled={busy} onClick={() => pay(p, 'term')}>Pay {formatNaira(p.price_term)} for a term</button></p>
          <p><button className="btn" disabled={busy} onClick={() => pay(p, 'year')}>Pay {formatNaira(p.price_year)} for a year</button></p></div>))}</div>
      {msg && <p role="alert" className="error">{msg}</p>}
    </div>
  );
}
