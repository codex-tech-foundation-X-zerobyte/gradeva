import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { answeredCount, arrange, mergeAnswers, mmss, readSaved, storeKey, type ShownQ } from './logic';
import './cbt.css';

interface Live { exam_id: string; title: string; subject: string; shuffle: boolean; seed: string; seconds_left: number; answers: Record<string, number>; questions: { id: string; position: number; body: string; options: string[]; marks: number }[] }
type Join = { state: 'waiting'; title: string; subject: string } | { state: 'ended'; title: string; submitted: boolean } | ({ state: 'live' } & Live);
const LAST = (u: string) => `gradeva-cbt-code:${u}`;
const SAVE_EVERY_MS = 8000;

/** The pupil's side, on a lab computer: enter the exam code, wait, sit the exam, hand in. Answers are kept on the computer so a dropped connection loses nothing. */
export function CbtLab() {
  const { session } = useAuth(); const me = session?.user.id ?? 'me';
  const [code, setCode] = useState(''); const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [join, setJoin] = useState<Join | null>(null);
  const [mine, setMine] = useState<{ code: string; title: string; subject: string; state: string }[] | null>(null);

  const enter = useCallback(async (c: string) => {
    setError(null); setBusy(true);
    const r = await supabase.rpc('cbt_join', { p_code: c.trim() });
    setBusy(false);
    if (r.error) { setJoin(null); setError(r.error.message.includes('no exam') ? 'There is no exam with that code for your class. Check the code on the board.' : r.error.message.includes('read-only') ? 'Your school cannot run exams right now. Tell your teacher.' : 'Could not connect. Check the internet and try again.'); return; }
    try { localStorage.setItem(LAST(me), c.trim().toUpperCase()); } catch { /* storage may be blocked: the exam still works */ }
    setJoin(r.data as Join);
  }, [me]);

  // After a refresh or a restart, go straight back into the exam that was open. Otherwise show the exams for this pupil's class, and open the only one by itself.
  useEffect(() => {
    let last: string | null = null; try { last = localStorage.getItem(LAST(me)); } catch { /* ignore */ }
    if (last) { setCode(last); enter(last); return; }
    Promise.resolve(supabase.rpc('cbt_my_exams')).then((r) => {
      const list = (Array.isArray(r?.data) ? r.data : []) as { code: string; title: string; subject: string; state: string }[]; setMine(list);
      if (list.length === 1) { setCode(list[0].code); enter(list[0].code); }
    }).catch(() => setMine([]));
  }, [me, enter]);
  // While waiting for the teacher, ask again every few seconds.
  useEffect(() => { if (join?.state !== 'waiting') return; const t = setInterval(() => enter(code), 4000); return () => clearInterval(t); }, [join, code, enter]);

  if (join?.state === 'live') return <Runner key={join.exam_id} live={join} me={me} onEnded={(submitted) => { try { localStorage.removeItem(LAST(me)); } catch { /* ignore */ } setJoin({ state: 'ended', title: join.title, submitted }); }} />;
  if (join?.state === 'ended') return <section className="card" style={{ maxWidth: 480, margin: '24px auto' }}><h3>{join.title}</h3>
    <p role="status">{join.submitted ? 'Your exam has been handed in. Well done. Your teacher will give you the result.' : 'This exam has ended.'}</p>
    <button className="btn" onClick={() => { setJoin(null); setCode(''); try { localStorage.removeItem(LAST(me)); } catch { /* ignore */ } }}>Enter another exam code</button></section>;
  if (join?.state === 'waiting') return <section className="card" style={{ maxWidth: 480, margin: '24px auto' }}><h3>{join.title}</h3><p className="muted">{join.subject}</p>
    <p role="status"><strong>Waiting for your teacher to start.</strong> Stay on this page. It will open by itself.</p></section>;
  return (
    <form className="card" style={{ maxWidth: 440, margin: '24px auto' }} onSubmit={(e) => { e.preventDefault(); if (code.trim()) enter(code); }}>
      <h3>Your exam</h3>
      {mine && mine.length > 1 && <div style={{ marginBottom: 12 }}>{mine.map((m) => <button type="button" key={m.code} className="btn" style={{ display: 'block', width: '100%', textAlign: 'left', margin: '6px 0' }} onClick={() => { setCode(m.code); enter(m.code); }}><strong>{m.title}</strong> · {m.subject} · {m.state === 'live' ? 'Open now' : 'Waiting to start'}</button>)}</div>}
      {mine && mine.length === 0 && <p className="muted">No exam is open for your class right now. If your teacher gave you a code, type it below.</p>}
      <label htmlFor="cbt-code">Exam code</label>
      <input id="cbt-code" value={code} autoComplete="off" autoCapitalize="characters" maxLength={10} onChange={(e) => setCode(e.target.value.toUpperCase())} style={{ fontSize: 22, letterSpacing: '.15em' }} />
      <Err msg={error} />
      <p><button className="btn primary" disabled={busy || !code.trim()}>{busy ? 'Checking...' : 'Go to the exam'}</button></p>
      <p className="muted small">Your teacher writes the code on the board. You are already signed in with your own login.</p>
    </form>
  );
}

export interface RunnerApi { save: (answers: Record<string, number>) => PromiseLike<{ data: unknown; error: unknown }>; submit: (answers: Record<string, number>) => PromiseLike<{ data: unknown; error: unknown }> }
export type LiveExam = Live;
/** The exam screen. Class pupils and entrance candidates use the same one; only how answers are sent differs. */
export function Runner({ live, me, onEnded, api, onSignedOut }: { live: Live; me: string; onEnded: (submitted: boolean) => void; api?: RunnerApi; onSignedOut?: () => void }) {
  const send: RunnerApi = api ?? { save: (a) => supabase.rpc('cbt_save', { p_exam: live.exam_id, p_answers: a }), submit: (a) => supabase.rpc('cbt_submit', { p_exam: live.exam_id, p_answers: a }) };
  const sendRef = useRef(send); sendRef.current = send;
  const KEY = storeKey(live.exam_id, me);
  const shown: ShownQ[] = useMemo(() => arrange(live.questions, live.seed, live.shuffle), [live]);
  const ids = useMemo(() => shown.map((q) => q.id), [shown]);
  const initial = useMemo(() => readSaved((() => { try { return localStorage.getItem(KEY); } catch { return null; } })()), [KEY]);
  const [answers, setAnswers] = useState<Record<string, number>>(() => mergeAnswers(live.answers ?? {}, initial.answers));
  const [at, setAt] = useState(0); const [flags, setFlags] = useState<Set<string>>(new Set());
  const [offline, setOffline] = useState(false); const [confirming, setConfirming] = useState(false); const [submitting, setSubmitting] = useState(initial.submit);
  const [deadline, setDeadline] = useState(() => Date.now() + live.seconds_left * 1000); const [left, setLeft] = useState(live.seconds_left);
  const version = useRef(0); const savedVersion = useRef(0); const answersRef = useRef(answers); answersRef.current = answers; const done = useRef(false);

  const persist = useCallback((a: Record<string, number>, dirty: boolean, submit: boolean) => { try { localStorage.setItem(KEY, JSON.stringify({ answers: a, dirty, submit })); } catch { /* keep going in memory */ } }, [KEY]);
  const finish = useCallback((submitted: boolean) => { if (done.current) return; done.current = true; try { localStorage.removeItem(KEY); } catch { /* ignore */ } onEnded(submitted); }, [KEY, onEnded]);

  const pick = (id: string, index: number) => { if (submitting) return; const next = { ...answersRef.current, [id]: index }; version.current += 1; setAnswers(next); persist(next, true, false); };

  const sync = useCallback(async () => {
    const v = version.current;
    const r = await sendRef.current.save(answersRef.current);
    if (r.error) { setOffline(true); return; }
    setOffline(false); savedVersion.current = v; persist(answersRef.current, version.current !== v, false);
    const d = r.data as { state: string; seconds_left?: number; submitted?: boolean };
    if (d.state === 'signed_out') { onSignedOut?.(); return; }
    if (d.state === 'ended') { finish(d.submitted === true); return; }
    if (typeof d.seconds_left === 'number') { setDeadline(Date.now() + d.seconds_left * 1000); setLeft(d.seconds_left); } // the server's clock is the one that counts
  }, [persist, finish, onSignedOut]);

  const hand = useCallback(async () => {
    setConfirming(false); setSubmitting(true); persist(answersRef.current, true, true);
    const r = await sendRef.current.submit(answersRef.current);
    if (r.error) { setOffline(true); return; } // stays "waiting to send"; the loop below tries again
    const d = r.data as { state?: string; submitted?: boolean };
    if (d.state === 'signed_out') { onSignedOut?.(); return; }
    setOffline(false); finish(d.submitted === true);
  }, [persist, finish, onSignedOut]);

  // Save every few seconds when something changed; when handing in could not reach the server, try again.
  useEffect(() => {
    const t = setInterval(() => { if (submitting) hand(); else if (version.current !== savedVersion.current || offline) sync(); }, SAVE_EVERY_MS);
    return () => clearInterval(t);
  }, [submitting, offline, sync, hand]);
  // A restart in the middle of handing in: carry on handing in.
  useEffect(() => { if (initial.submit) hand(); }, [initial.submit, hand]);
  // The clock. When it reaches zero the exam is handed in for the pupil.
  useEffect(() => {
    const t = setInterval(() => { const s = Math.max(0, Math.ceil((deadline - Date.now()) / 1000)); setLeft(s); if (s === 0 && !submitting) hand(); }, 1000);
    return () => clearInterval(t);
  }, [deadline, submitting, hand]);

  const q = shown[at]; const count = answeredCount(answers, ids);
  if (submitting) return <section className="card" style={{ maxWidth: 520, margin: '24px auto' }}><h3>{live.title}</h3>
    {offline ? <p role="alert" className="error">The connection is down. Your answers are saved on this computer and will be sent when it comes back. Do not close this page.</p> : <p role="status">Handing in...</p>}</section>;
  return (
    <div>
      {offline && <p role="alert" className="error">The connection is down. Keep going. Your answers are saved on this computer and will be sent when it comes back.</p>}
      <div className="cbt-wrap">
        <section className="card"><div className="row" style={{ justifyContent: 'space-between' }}><span className="muted">{live.subject} · Question {at + 1} of {shown.length}</span><span className="muted">Answered {count} of {shown.length}</span></div>
          <h2 style={{ fontSize: 20, lineHeight: 1.4 }}>{q.body}</h2>
          <div role="radiogroup" aria-label={`Options for question ${at + 1}`}>
            {q.options.map((o, i) => <button type="button" role="radio" aria-checked={answers[q.id] === o.index} className="cbt-opt" key={o.index} onClick={() => pick(q.id, o.index)}><span className="cbt-key">{'ABCD'[i]}</span>{o.text}</button>)}
          </div>
          <div className="row"><button className="btn" disabled={at === 0} onClick={() => setAt(at - 1)}>Previous</button>
            <button className="btn" aria-pressed={flags.has(q.id)} onClick={() => setFlags((f) => { const n = new Set(f); if (n.has(q.id)) n.delete(q.id); else n.add(q.id); return n; })}>{flags.has(q.id) ? 'Remove flag' : 'Flag for review'}</button>
            <span style={{ flex: 1 }} />{at < shown.length - 1 ? <button className="btn primary" onClick={() => setAt(at + 1)}>Next</button> : <button className="btn primary" onClick={() => setConfirming(true)}>Finish</button>}</div>
        </section>
        <div style={{ display: 'grid', gap: 16 }}>
          <section className="card"><p className="muted small" style={{ textAlign: 'center', margin: 0 }}>TIME LEFT</p><div className="cbt-timer" role="timer" aria-label="Time left">{mmss(left)}</div></section>
          <section className="card"><p className="small" style={{ fontWeight: 600 }}>Questions</p>
            <div className="cbt-pal">{shown.map((x, i) => <button key={x.id} aria-label={`Go to question ${i + 1}`} className={`${Number.isInteger(answers[x.id]) ? 'done' : ''} ${flags.has(x.id) ? 'flag' : ''} ${i === at ? 'here' : ''}`} onClick={() => setAt(i)}>{i + 1}</button>)}</div>
            <p className="muted small">Dark: answered. Gold ring: flagged. Plain: not yet.</p>
            <button className="btn primary" onClick={() => setConfirming(true)}>Submit exam</button></section>
        </div>
      </div>
      {confirming && <section className="card" role="dialog" aria-label="Hand in" style={{ marginTop: 16 }}>
        <p><strong>You answered {count} of {shown.length} questions.</strong>{count < shown.length && ' The rest will be marked wrong.'} Once you hand in, you cannot change anything.</p>
        <div className="row"><button className="btn primary" onClick={hand}>Yes, hand in</button><button className="btn" onClick={() => setConfirming(false)}>Go back</button></div></section>}
    </div>
  );
}
