import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ROOT_DOMAIN } from '../lib/supabase';
import { schoolUrl } from '../lib/tenant';
import { supabase } from '../lib/supabase';
import { passwordProblem } from '../lib/password';
import { AuthShell } from './Brand';
import { Captcha, captchaOn } from '../components/Captcha';
import { explainAuthError, isAlreadyRegistered } from '../lib/registerErrors';

const SLUG_OK = /^[a-z0-9][a-z0-9-]{2,29}$/;

export function RegisterPage() {
  const [f, setF] = useState({ school: '', slug: '', type: 'nursery_primary', state: '', owner: '', email: '', password: '' });
  const [slugState, setSlugState] = useState<'idle' | 'checking' | 'ok' | 'taken'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null); const [captchaKey, setCaptchaKey] = useState(0);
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
    if (captchaOn && !captcha) { setError('Please complete the security check first.'); return; }
    setBusy(true); setError(null);
    const email = f.email.trim();
    const captchaOpt = captcha ? { captchaToken: captcha } : {};
    const up = await supabase.auth.signUp({ email, password: f.password, options: { data: { full_name: f.owner }, ...captchaOpt } });
    if (up.error && !isAlreadyRegistered(up.error.message)) { setError(explainAuthError(up.error.message)); setBusy(false); setCaptchaKey((k) => k + 1); return; }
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
    <Link className="btn primary" to="/">Back to home</Link></></AuthShell>;

  const ready = f.school && f.state.trim() && f.owner && f.email && !passwordProblem(f.password) && slugState === 'ok' && agree;
  return (
    <AuthShell title="Create your school's account" subtitle="Takes about 3 minutes. Your 30-day free trial starts when setup is complete.">
      <form onSubmit={submit} noValidate>
        <label htmlFor="school">School name</label>
        <input id="school" value={f.school} onChange={set('school')} required />
        <label htmlFor="slug">Your school link</label>
        <input id="slug" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value.toLowerCase() })} placeholder="yourschool" required aria-describedby="slug-help" />
        <p id="slug-help" className="small" aria-live="polite">
          {slugState === 'checking' && 'Checking...'}{slugState === 'ok' && 'This link is available.'}
          {slugState === 'taken' && 'This link is not available.'}
          {slugState === 'idle' && 'Use 3 to 30 letters, numbers or hyphens.'}
        </p>
        <label htmlFor="type">School type</label>
        <select id="type" value={f.type} onChange={set('type')}>
          <option value="nursery_primary">Nursery and primary</option><option value="secondary">Secondary</option><option value="all">Nursery, primary and secondary</option>
        </select>
        <label htmlFor="state">State</label>
        <input id="state" value={f.state} onChange={set('state')} placeholder="For example Enugu" required />
        <label htmlFor="owner">Owner's full name</label>
        <input id="owner" value={f.owner} onChange={set('owner')} required />
        <label htmlFor="email">Email</label>
        <input id="email" type="email" autoComplete="email" value={f.email} onChange={set('email')} required />
        <label htmlFor="password">Password (8 or more characters, letters and numbers)</label>
        <input id="password" type="password" autoComplete="new-password" value={f.password} onChange={set('password')} required />
        {f.password && passwordProblem(f.password) && <p className="small muted">{passwordProblem(f.password)}</p>}
        {error && <p role="alert" className="error">{error}</p>}
        <label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>I agree to the <Link to="/legal/terms-of-service" target="_blank" rel="noopener noreferrer">Terms of Service</Link>, <Link to="/legal/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy Policy</Link> and <Link to="/legal/billing-and-refunds" target="_blank" rel="noopener noreferrer">Billing and refunds</Link>.</span></label>
        <Captcha onToken={setCaptcha} resetKey={captchaKey} />
        <button className="btn primary" disabled={!ready || busy}>{busy ? 'Creating...' : 'Create account and continue'}</button>
      </form>
    </AuthShell>
  );
}
