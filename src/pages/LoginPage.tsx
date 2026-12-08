import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useSchool } from '../auth/SchoolContext';
import type { LoginKind } from '../lib/identity';
import { lockedForSeconds, recordFailure, recordSuccess } from '../lib/loginGuard';
import { AuthShell } from './Brand';

const COPY: Record<LoginKind, { title: string; subtitle: string; idLabel: string; idType: string; idHelp: string; secret: string; help: string; inputMode?: 'numeric' | 'text' }> = {
  staff: {
    title: 'Staff log in',
    subtitle: 'Log in to Gradeva with the phone number or email your school registered for you.',
    idLabel: 'Phone number or email', idType: 'text',
    idHelp: 'Use the same phone number or email you registered with.',
    secret: 'Password',
    help: 'Forgot your password? Ask your school office to reset it for you.',
  },
  parent: {
    title: 'Parent log in',
    subtitle: 'Log in to Gradeva with the phone number the school has on file for you.',
    idLabel: 'Phone number', idType: 'tel',
    idHelp: 'The phone number the school uses to reach you — for example 0803 123 4567.',
    secret: 'Password',
    help: 'Forgot your password, or the school has a different number for you? Visit the school office — they can check the number on file and reset your password.',
  },
  student: {
    title: 'Student log in',
    subtitle: 'Log in to Gradeva with the admission number and PIN your school gave you.',
    idLabel: 'Admission number', idType: 'text',
    idHelp: 'Your admission number is on your report card or school ID card.',
    secret: 'PIN', inputMode: 'numeric',
    help: 'Forgot your PIN? Ask your class teacher to reset it.',
  },
  super: {
    title: 'Platform admin',
    subtitle: 'Gradeva platform admin sign in.',
    idLabel: 'Email', idType: 'email',
    idHelp: 'Your Gradeva admin email address.',
    secret: 'Password',
    help: 'This sign-in is only for the Gradeva team.',
  },
};

export function LoginPage({ kind }: { kind: LoginKind }) {
  const { signIn } = useAuth();
  const { slug, school } = useSchool();
  const c = COPY[kind];
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const wait = lockedForSeconds(id);
    if (wait > 0) { setError(`Too many wrong tries. Please wait ${wait} seconds and try again.`); return; }
    setBusy(true);
    const err = await signIn(kind, id, secret);
    if (err) recordFailure(id); else recordSuccess(id);
    setError(err);
    setBusy(false);
  }

  return (
    <AuthShell title={c.title} subtitle={c.subtitle} dark={kind === 'super'}>
      {school && <p className="muted small">School: {school.name}</p>}
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="id">{c.idLabel}</label>
          <input id="id" type={c.idType} autoComplete="username" value={id} onChange={(e) => setId(e.target.value)} required aria-describedby="id-help" />
          <p id="id-help" className="small muted">{c.idHelp}</p>
        </div>
        <div className="field">
          <label htmlFor="secret">{c.secret}</label>
          <input id="secret" type={show ? 'text' : 'password'} inputMode={c.inputMode} autoComplete="current-password"
            value={secret} onChange={(e) => setSecret(e.target.value)} required />
        </div>
        <label className="check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show {c.secret}</label>
        {error && <p role="alert" aria-live="assertive" className="error">{error}</p>}
        <button className="btn gold" disabled={busy || !id || !secret}>{busy ? 'Logging in...' : 'Log in'}</button>
      </form>
      <p className="muted small">{c.help}</p>
      {slug && (
        <p className="small links">
          {kind !== 'staff' && <Link to="/staff">I am staff</Link>}
          {kind !== 'parent' && <Link to="/parent">I am a parent</Link>}
          {kind !== 'student' && <Link to="/student">I am a student</Link>}
          <Link to="/">School home</Link>
        </p>
      )}
      {kind === 'super' && <p className="small links"><Link to="/">Back to Gradeva</Link></p>}
    </AuthShell>
  );
}
