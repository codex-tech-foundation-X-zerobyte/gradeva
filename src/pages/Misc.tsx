import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatNaira, type Plan } from '../admin/logic';
import { supabase } from '../lib/supabase';
import { AuthShell } from './Brand';

export function PlatformHome() {
  const [plans, setPlans] = useState<Plan[]>([]);
  useEffect(() => { supabase.from('plans').select('*').eq('active', true).order('sort').then(({ data }) => setPlans((data ?? []) as Plan[])); }, []);
  return (
    <AuthShell title="Gradeva" subtitle="School management for small private schools.">
      <p><Link className="btn primary" to="/register">Register your school</Link></p>
      {plans.length > 0 && (
        <div>
          <h2>Plans</h2>
          {plans.map((p) => <p key={p.id}><strong>{p.name}</strong>: up to {p.student_limit} pupils, {formatNaira(p.price_term)} a term or {formatNaira(p.price_year)} a year</p>)}
          <p className="muted small">30 days free. Billed per term or per year.</p>
        </div>
      )}
      <p className="small"><Link to="/admin/login">Platform admin sign in</Link></p>
    </AuthShell>
  );
}

export const NotFound = ({ message }: { message: string }) => <div className="center"><p>{message}</p></div>;

export function SetupNotice() {
  return (
    <div className="center">
      <h1>Almost ready</h1>
      <p>Add your Supabase details to a <code>.env</code> file (see <code>.env.example</code>), then restart.</p>
    </div>
  );
}
