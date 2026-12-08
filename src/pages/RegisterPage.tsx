import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ROOT_DOMAIN } from '../lib/supabase';
import { schoolUrl } from '../lib/tenant';
import { supabase } from '../lib/supabase';
import { passwordProblem } from '../lib/password';
import { AuthShell } from './Brand';
import { explainAuthError, isAlreadyRegistered } from '../lib/registerErrors';

const SLUG_OK = /^[a-z0-9][a-z0-9-]{2,29}$/;

export function RegisterPage() {
  const [f, setF] = useState({ school: '', slug: '', type: 'nursery_primary', state: 'Enugu', owner: '', email: '', password: '' });
  const [slugState, setSlugState] = useState<'idle' | 'checking' | 'ok' | 'taken'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  useEffect(() => {
    if (!SLUG_OK.test(f.slug)) { setSlugState('idle'); return; }
    setSlugState('checking');
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc('slug_available', { p_slug: f.slug });
      setSlugState(data ? 'ok' : 'taken');
    }, 400);
    return () => clearTimeout(t);
  }, [f.slug]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const email = f.email.trim();
    const up = await supabase.auth.signUp({ email, password: f.password, options: { data: { full_name: f.owner } } });
    if (up.error && !isAlreadyRegistered(up.error.message)) { setError(explainAuthError(up.error.message)); setBusy(false); return; }
    let session = up.data?.session ?? null;
    if (!session) {
      // The account may already exist (an earlier try that stopped half way), or the project may still send confirmation emails. Sign in and carry on.
      const si = await supabase.auth.signInWithPassword({ email, password: f.password });
      session = si.data.session;
      if (!session) { setError(explainAuthError(si.error?.message ?? up.error?.message ?? '')); setBusy(false); return; }
    }
    const reg = await supabase.rpc('register_school', { p_name: f.school, p_slug: f.slug, p_type: f.type, p_state: f.state });
    setBusy(false);
    if (reg.error) { setError(reg.error.message.includes('not available') ? 'That school link is already taken. Choose another.' : `Your account is ready but the school could not be created: ${reg.error.message}`); return; }
    setLink(schoolUrl(f.slug, 'staff', ROOT_DOMAIN, window.location));
    setMessage('Your school is registered. We will review it. Log in at your school link to see when it is approved.');
  }

  if (message) return <AuthShell title="Thank you" subtitle={message}><>
    {link && <p>Your school link (staff log in here):<br /><strong>{link}</strong></p>}
    <p className="muted small">Keep this link safe — it is how your staff will reach your school on Gradeva.</p>
    <Link className="btn gold" to="/">Back to home</Link></></AuthShell>;

  const ready = f.school && f.owner && f.email && !passwordProblem(f.password) && slugState === 'ok' && agree;
  return (
    <AuthShell title="Create your school's account" subtitle="Takes about 3 minutes. Your 30-day free trial starts when setup is complete.">
      <p className="muted small">Three short sections: your school, your school link, then you.</p>
      <form onSubmit={submit} noValidate>
        <fieldset>
          <legend>1. Your school</legend>
          <div className="field">
            <label htmlFor="school">School name</label>
            <input id="school" value={f.school} onChange={set('school')} required />
            <p className="small muted">The full name of your school, as parents know it.</p>
          </div>
          <div className="field">
            <label htmlFor="type">School type</label>
            <select id="type" value={f.type} onChange={set('type')}>
              <option value="nursery_primary">Nursery and primary</option><option value="secondary">Secondary</option><option value="all">Nursery, primary and secondary</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="state">State</label>
            <input id="state" value={f.state} onChange={set('state')} required />
            <p className="small muted">The state where your school is located.</p>
          </div>
        </fieldset>
        <fieldset>
          <legend>2. Your school link</legend>
          <div className="field">
            <label htmlFor="slug">Your school link</label>
            <input id="slug" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value.toLowerCase() })} placeholder="yourschool" required aria-describedby="slug-help" />
            <p id="slug-help" className="small" aria-live="polite">
              {slugState === 'checking' && 'Checking...'}
              {slugState === 'ok' && 'This link is available.'}
              {slugState === 'taken' && 'This link is not available. Try another one.'}
              {slugState === 'idle' && 'Use 3 to 30 letters, numbers or hyphens. This becomes your school’s web address, so pick one parents can remember.'}
            </p>
          </div>
        </fieldset>
        <fieldset>
          <legend>3. About you</legend>
          <div className="field">
            <label htmlFor="owner">Owner's full name</label>
            <input id="owner" value={f.owner} onChange={set('owner')} required />
          </div>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="email" value={f.email} onChange={set('email')} required aria-describedby="email-help" />
            <p id="email-help" className="small muted">This is the email you will sign in with. We only use it for your account.</p>
          </div>
          <div className="field">
            <label htmlFor="password">Password (8 or more characters, letters and numbers)</label>
            <input id="password" type="password" autoComplete="new-password" value={f.password} onChange={set('password')} required aria-describedby="password-help" />
            <p id="password-help" className="small muted">Use 8 or more characters, with letters and numbers. Do not share it with anyone.</p>
            {f.password && passwordProblem(f.password) && <p className="small muted">{passwordProblem(f.password)}</p>}
          </div>
        </fieldset>
        {error && <p role="alert" aria-live="assertive" className="error">{error}</p>}
        <label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> I agree to the <Link to="/legal/terms-of-service" target="_blank">Terms of Service</Link>, <Link to="/legal/privacy-policy" target="_blank">Privacy Policy</Link> and <Link to="/legal/billing-and-refunds" target="_blank">Billing and refunds</Link>.</label>
        <button className="btn gold" disabled={!ready || busy}>{busy ? 'Creating...' : 'Create account and continue'}</button>
      </form>
      <p className="small links"><Link to="/">Back to home</Link><Link to="/find">Find your school to log in</Link></p>
    </AuthShell>
  );
}
