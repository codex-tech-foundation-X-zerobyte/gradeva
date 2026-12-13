import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { useSchool } from '../auth/SchoolContext';
import { Runner, type LiveExam } from '../cbt/CbtLab';
import { lockedForSeconds, recordFailure, recordSuccess } from '../lib/loginGuard';
import { supabase } from '../lib/supabase';
import { AuthShell } from '../pages/Brand';
import '../cbt/cbt.css';

type ExamState = { state: 'closed' | 'waiting' | 'ended' | 'signed_out'; title?: string; instructions?: string | null; submitted?: boolean } | ({ state: 'live' } & LiveExam & { instructions?: string | null });
interface Session { token: string; name: string; exam_no: string; exam: ExamState }
const TOKEN = (slug: string | null) => `gradeva-entrance-token:${slug ?? ''}`;

/** The school's computer exam page. Pupils sign in with their admission number and PIN. Entrance candidates sign in with their exam number and PIN. */
export function ExamSignIn() {
  const { slug } = useSchool(); const { signIn } = useAuth(); const go = useNavigate();
  const [id, setId] = useState(''); const [pin, setPin] = useState(''); const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [session, setSession] = useState<Session | null>(null);

  // A refresh in the middle of an entrance exam goes straight back in.
  useEffect(() => {
    let t: string | null = null; try { t = sessionStorage.getItem(TOKEN(slug)); } catch { /* ignore */ }
    if (!t) return;
    Promise.resolve(supabase.rpc('entrance_join', { p_token: t })).then((r) => {
      const d = r?.data as ExamState | null; if (!d || d.state === 'signed_out') { try { sessionStorage.removeItem(TOKEN(slug)); } catch { /* ignore */ } return; }
      let who = { name: '', exam_no: '' }; try { who = JSON.parse(sessionStorage.getItem(TOKEN(slug) + ':who') ?? '{}'); } catch { /* ignore */ }
      setSession({ token: t as string, name: who.name ?? '', exam_no: who.exam_no ?? 'candidate', exam: d });
    }).catch(() => { /* stay on the sign-in form */ });
  }, [slug]);

  async function submit(e: FormEvent) {
    e.preventDefault(); setError(null);
    const wait = lockedForSeconds(id); if (wait > 0) { setError(`Too many wrong tries. Please wait ${wait} seconds and try again.`); return; }
    setBusy(true);
    const r = await supabase.rpc('entrance_login', { p_slug: slug ?? '', p_exam_no: id.trim(), p_pin: pin.trim() });
    const d = r.data as { ok: boolean; reason?: string; seconds?: number; token?: string; name?: string; exam_no?: string; exam?: ExamState } | null;
    if (r.error || !d) { setBusy(false); setError('Could not connect. Check the internet and try again.'); return; }
    if (d.ok && d.token) {
      setBusy(false); recordSuccess(id);
      try { sessionStorage.setItem(TOKEN(slug), d.token); sessionStorage.setItem(TOKEN(slug) + ':who', JSON.stringify({ name: d.name, exam_no: d.exam_no })); } catch { /* the exam still works without a saved session */ }
      setSession({ token: d.token, name: d.name ?? '', exam_no: d.exam_no ?? id, exam: d.exam as ExamState }); return;
    }
    if (d.reason === 'locked') { setBusy(false); setError(`Too many wrong PINs for this number. Wait ${Math.max(1, Math.ceil((d.seconds ?? 600) / 60))} minutes and try again, or ask the school for a new PIN.`); return; }
    if (d.reason === 'readonly') { setBusy(false); setError('This school cannot run exams right now. Tell your teacher.'); return; }
    if (d.reason === 'unknown') { // not an exam number: maybe a pupil's admission number
      const err = await signIn('student', id.trim(), pin.trim()); setBusy(false);
      if (!err) { recordSuccess(id); go('/student/exam'); return; }
    } else setBusy(false);
    recordFailure(id); setError('The number or the PIN is not right. Check your slip and try again.');
  }

  const leave = useCallback((msg?: string) => { try { sessionStorage.removeItem(TOKEN(slug)); sessionStorage.removeItem(TOKEN(slug) + ':who'); } catch { /* ignore */ } setSession(null); setPin(''); if (msg) setError(msg); }, [slug]);
  if (session) return <Candidate session={session} onLeave={leave} />;
  return (
    <AuthShell title="Computer exams" subtitle="Sign in with your registration number or exam number and your PIN.">
      <form onSubmit={submit} noValidate>
        <label htmlFor="ex-id">Registration number or exam number</label><input id="ex-id" autoComplete="username" autoCapitalize="characters" value={id} onChange={(e) => setId(e.target.value)} required />
        <label htmlFor="ex-pin">PIN</label><input id="ex-pin" type="password" inputMode="numeric" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value)} required />
        {error && <p role="alert" className="error">{error}</p>}
        <button className="btn primary" disabled={busy || !id || !pin}>{busy ? 'Signing in...' : 'Sign in'}</button>
      </form>
      <p className="muted small">Pupils: your admission number and PIN. Entrance exam candidates: the exam number and PIN on your slip.</p>
      <p className="small links"><Link to="/">School home</Link></p>
    </AuthShell>
  );
}

function Candidate({ session, onLeave }: { session: Session; onLeave: (msg?: string) => void }) {
  const [exam, setExam] = useState<ExamState>(session.exam);
  const refresh = useCallback(async () => {
    const r = await supabase.rpc('entrance_join', { p_token: session.token }); const d = r.data as ExamState | null;
    if (!r.error && d) { if (d.state === 'signed_out') onLeave('Your session ended. Sign in again. Your answers on this computer are kept.'); else setExam(d); }
  }, [session.token, onLeave]);
  // while waiting for the start, ask again every few seconds
  useEffect(() => { if (exam.state !== 'waiting') return; const t = setInterval(refresh, 4000); return () => clearInterval(t); }, [exam.state, refresh]);

  const head = <p className="muted small" style={{ textAlign: 'center' }}>{session.name} · {session.exam_no} · <button className="linklike" onClick={() => onLeave()}>Sign out</button></p>;
  if (exam.state === 'live') {
    const api = { save: (a: Record<string, number>) => supabase.rpc('entrance_save', { p_token: session.token, p_answers: a }), submit: (a: Record<string, number>) => supabase.rpc('entrance_submit', { p_token: session.token, p_answers: a }) };
    return <div style={{ maxWidth: 1100, margin: '16px auto', padding: '0 12px' }}>{head}
      {exam.instructions && <p className="muted small" style={{ textAlign: 'center' }}>{exam.instructions}</p>}
      <Runner key={exam.exam_id} live={exam} me={session.exam_no} api={api} onSignedOut={() => onLeave('Your session ended. Sign in again. Your answers on this computer are kept.')}
        onEnded={(submitted) => setExam({ state: 'ended', title: exam.title, submitted })} /></div>;
  }
  return (
    <section className="card" style={{ maxWidth: 520, margin: '24px auto' }}>{head}
      {exam.state === 'waiting' && <><h3>{exam.title}</h3>{exam.instructions && <p>{exam.instructions}</p>}<p role="status"><strong>Waiting for the exam to start.</strong> Stay on this page. It will open by itself.</p></>}
      {exam.state === 'closed' && <p role="alert" className="error">This exam is not open yet. Ask the person in charge of the lab.</p>}
      {exam.state === 'ended' && <><h3>{exam.title}</h3><p role="status">{exam.submitted ? 'Your exam has been handed in. Thank you. The school will contact your parent about the result.' : 'This exam has ended.'}</p></>}
    </section>
  );
}
