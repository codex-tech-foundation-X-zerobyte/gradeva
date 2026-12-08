import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatNaira, type Plan } from '../admin/logic';
import { supabase } from '../lib/supabase';
import { AuthShell } from './Brand';

export function PlatformHome() {
  const [plans, setPlans] = useState<Plan[]>([]);
  useEffect(() => { supabase.from('plans').select('*').eq('active', true).order('sort').then(({ data }) => setPlans((data ?? []) as Plan[])); }, []);
  return (
    <AuthShell title="Gradeva" subtitle="School management for small private schools in Nigeria.">
      <p>Fees, results, attendance and parents — in one place, in naira, without the paperwork.</p>
      <p><Link className="btn gold" to="/register">Register your school</Link></p>
      <p className="small links"><Link to="/find">Find your school to log in</Link></p>
      {plans.length > 0 && (
        <div>
          <h2>Plans</h2>
          {plans.map((p) => (
            <div key={p.id} className="card">
              <p><strong>{p.name}</strong></p>
              <p>Up to {p.student_limit} pupils</p>
              <p>{formatNaira(p.price_term)} a term or {formatNaira(p.price_year)} a year</p>
            </div>
          ))}
          <p className="notice">30 days free. Billed per term or per year.</p>
        </div>
      )}
      <p className="small"><Link to="/admin/login">Platform admin sign in</Link></p>
    </AuthShell>
  );
}

export const NotFound = ({ message }: { message: string }) => (
  <div className="center">
    <h1>Page not found</h1>
    <p>{message}</p>
    <p>The page may have moved, or the link may have a mistake in it.</p>
    <p><Link className="btn gold" to="/">Back to home</Link></p>
    <p className="small links"><Link to="/find">Find your school</Link><Link to="/register">Register a school</Link></p>
  </div>
);

export function SetupNotice() {
  return (
    <div className="center">
      <h1>Almost ready</h1>
      <p>Add your Supabase details to a <code>.env</code> file (see <code>.env.example</code>), then restart.</p>
      <p className="muted small">This is a setup message for the person installing Gradeva. The app cannot start until Supabase is connected.</p>
    </div>
  );
}
