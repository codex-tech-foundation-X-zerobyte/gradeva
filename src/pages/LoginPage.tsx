import { useState, type FormEvent } from 'react';
import { Captcha, captchaOn } from '../components/Captcha';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useSchool } from '../auth/SchoolContext';
import type { LoginKind } from '../lib/identity';
import { lockedForSeconds, recordFailure, recordSuccess } from '../lib/loginGuard';
import { AuthShell } from './Brand';
import { DexSignInButton } from '../components/DexSignIn';

const COPY: Record<LoginKind, { title: string; subtitle: string; idLabel: string; idType: string; secret: string; inputMode?: 'numeric' | 'text' }> = {
  staff: { title: 'School log in', subtitle: 'Proprietor, principal, bursar, registrar and teachers: use your phone number or email.', idLabel: 'Phone number or email', idType: 'text', secret: 'Password' },
  parent: { title: 'Parent log in', subtitle: 'Use the phone number your school registered.', idLabel: 'Phone number', idType: 'tel', secret: 'Password' },
  student: { title: 'Student log in', subtitle: 'Your school gave you an admission number and a PIN.', idLabel: 'Admission number', idType: 'text', secret: 'PIN', inputMode: 'numeric' },
  super: { title: 'Platform admin', subtitle: 'Super admin sign in.', idLabel: 'Email', idType: 'email', secret: 'Password' },
};

export function LoginPage({ kind }: { kind: LoginKind }) {
  const { signIn } = useAuth();
  const { slug } = useSchool();
  const c = COPY[kind];
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null); const [captchaKey, setCaptchaKey] = useState(0);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const wait = lockedForSeconds(id);
    if (wait > 0) { setError(`Too many wrong tries. Please wait ${wait} seconds and try again.`); return; }
    if (captchaOn && !captcha) { setError('Please complete the security check first.'); return; }
    setBusy(true);
    const err = await signIn(kind, id, secret, captcha ?? undefined);
    if (err) { recordFailure(id); setCaptchaKey((k) => k + 1); } else recordSuccess(id);
    setError(err);
    setBusy(false);
  }

  return (
    <AuthShell title={c.title} subtitle={c.subtitle} dark={kind === 'super'} tabs={kind !== 'super' && slug ? kind : undefined}>
      <form onSubmit={submit} noValidate>
        <label htmlFor="id">{c.idLabel}</label>
        <input id="id" type={c.idType} autoComplete="username" value={id} onChange={(e) => setId(e.target.value)} required />
        <label htmlFor="secret">{c.secret}</label>
        <input id="secret" type={show ? 'text' : 'password'} inputMode={c.inputMode} autoComplete="current-password"
          value={secret} onChange={(e) => setSecret(e.target.value)} required />
        <label className="check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show {c.secret}</label>
        <Captcha onToken={setCaptcha} resetKey={captchaKey} />
        {error && <p role="alert" className="error">{error}</p>}
        <button className="btn primary" disabled={busy || !id || !secret}>{busy ? 'Logging in...' : 'Log in'}</button>
      </form>
      {kind === 'staff' && <DexSignInButton returnPath={slug ? `/staff?school=${encodeURIComponent(slug)}` : '/staff'} />}
      {kind === 'super' && <DexSignInButton returnPath="/admin/" />}
      {kind === 'student' && <p className="muted small">Forgot your PIN? Ask your class teacher to reset it.</p>}
      {slug && kind !== 'super' && (
        <p className="small links"><Link to="/">School home</Link> · <Link to="/find">Not your school? Find your school</Link></p>
      )}
      {kind === 'super' && <p className="small links"><Link to="/">Back to Gradeva</Link></p>}
    </AuthShell>
  );
}
