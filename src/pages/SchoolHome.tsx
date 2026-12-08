import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DEMO_ACCOUNTS, signInAsDemo, type DemoRole } from '../lib/demo';
import { useSchool } from '../auth/SchoolContext';
import { AuthShell } from './Brand';

/** A school's own front door: pick staff, parent or student. */
export function SchoolHome() {
  const { school } = useSchool();
  if (school?.is_demo) return <DemoHome name={school.name} />;
  return (
    <AuthShell title={school?.name ?? 'Welcome'} subtitle="Choose how you want to log in to Gradeva.">
      <div className="choose">
        <Link to="/staff"><strong>Staff</strong><span>Proprietor, principal, bursar, registrar, teachers</span></Link>
        <Link to="/parent"><strong>Parent</strong><span>Fees, results, attendance and notices</span></Link>
        <Link to="/student"><strong>Student</strong><span>Results, attendance and notices</span></Link>
        {school?.admissions_open && <Link to="/apply"><strong>Apply for admission</strong><span>New pupils: send an application online</span></Link>}
      </div>
      {!school?.admissions_open && (
        <p className="muted small">New to the school and want to apply? Admissions are not open online right now — please ask the school office.</p>
      )}
      <p className="small links"><Link to="/legal/terms-of-service">Terms</Link><Link to="/legal/privacy-policy">Privacy</Link></p>
    </AuthShell>
  );
}

/** The demo school's front door: pick a person and look around. Nothing can be changed. */
function DemoHome({ name }: { name: string }) {
  const go = useNavigate(); const [busy, setBusy] = useState<DemoRole | null>(null); const [err, setErr] = useState<string | null>(null);
  async function enter(role: DemoRole, app: string) {
    setBusy(role); setErr(null);
    const problem = await signInAsDemo(role);
    if (problem) { setErr(problem); setBusy(null); } else go(`/${app}`);
  }
  return (
    <AuthShell title={name} subtitle="This is a demo with sample data. Choose who you want to be and look around. You can see everything, but nothing is saved.">
      <div className="choose">
        {DEMO_ACCOUNTS.map((a) => (
          <button key={a.role} type="button" className="demo-pick" disabled={busy !== null} onClick={() => enter(a.role, a.app)}>
            <strong>{busy === a.role ? 'Opening...' : `Enter as ${a.label}`}</strong><span>{a.about}</span></button>))}
      </div>
      {err && <p className="error" role="alert" aria-live="assertive">{err}</p>}
    </AuthShell>
  );
}
