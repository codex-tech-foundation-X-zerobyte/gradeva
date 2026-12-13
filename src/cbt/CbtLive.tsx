import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { mmss, summarise, type QStat, type ResultRow } from './logic';
import './cbt.css';

interface Pupil { id: string; name: string; state: 'not_signed_in' | 'writing' | 'submitted' | 'disconnected'; answered: number }
interface Monitor { state: string; code: string; seconds_left: number | null; questions: number; pupils: Pupil[] }
interface Results { target: string | null; sent_at: string | null; rows: ResultRow[]; questions: QStat[] }
const STATE = { not_signed_in: ['', 'Not signed in'], writing: ['ok', 'Writing'], submitted: ['ok', 'Submitted'], disconnected: ['warn', 'Connection lost, answers kept'] } as const;

/** Running an exam from the teacher's computer: the code, Start, who is writing, more time, Finish, then the results. */
export function CbtLive({ exam, onChange, entrance = false }: { exam: { id: string; code: string; state: 'ready' | 'live' | 'finished'; title: string }; onChange: () => void; entrance?: boolean }) {
  const [mon, setMon] = useState<Monitor | null>(null); const [res, setRes] = useState<Results | null>(null);
  const [error, setError] = useState<string | null>(null); const [note, setNote] = useState<string | null>(null); const [ask, setAsk] = useState<null | 'start' | 'finish'>(null); const [target, setTarget] = useState<'ca' | 'exam'>('ca'); const [busy, setBusy] = useState(false);

  const poll = useCallback(async () => {
    const m = await supabase.rpc(entrance ? 'entrance_monitor' : 'cbt_monitor', { p_exam: exam.id }); if (!m.error) setMon(m.data as Monitor);
    if (exam.state === 'finished' && !entrance) { const r = await supabase.rpc('cbt_results', { p_exam: exam.id }); if (!r.error) setRes(r.data as Results); }
  }, [exam.id, exam.state, entrance]);
  useEffect(() => { poll(); if (exam.state === 'finished') return; const t = setInterval(poll, 5000); return () => clearInterval(t); }, [poll, exam.state]);

  async function act(name: 'cbt_start' | 'cbt_finish' | 'cbt_extend') {
    setError(null); setNote(null); setBusy(true); setAsk(null);
    const r = await supabase.rpc(name, name === 'cbt_extend' ? { p_exam: exam.id, p_minutes: 5 } : { p_exam: exam.id });
    setBusy(false);
    if (r.error) { setError(r.error.message.includes('120') ? 'You cannot add more than 120 minutes in all.' : 'That did not work. The exam may have changed. Refresh and look again.'); return; }
    if (name === 'cbt_extend') setNote('5 minutes added for everyone.'); else onChange(); poll();
  }
  async function send() {
    setError(null); setNote(null); setBusy(true);
    const r = await supabase.rpc('cbt_send_scores', { p_exam: exam.id, p_target: target }); setBusy(false);
    if (r.error) { setError('Could not send the marks. Only the class teacher, the principal or the proprietor can.'); return; }
    const d = r.data as { written: number; skipped: number };
    setNote(`${d.written} mark${d.written === 1 ? '' : 's'} sent as drafts in the ${target === 'ca' ? 'CA' : 'Exam'} column.${d.skipped ? ` ${d.skipped} left alone because that score was already submitted or approved, or the pupil had no marks.` : ''} Approve them under Enter scores as usual.`); onChange(); poll();
  }

  const sum = res ? summarise(res.rows, res.questions) : null;
  return (
    <section className="card cbt-printable" style={{ marginTop: 16 }}>
      {!entrance && <><p className="muted small" style={{ margin: 0 }}>Exam code. Write it on the board.</p><div className="cbt-code" aria-label="Exam code">{exam.code}</div></>}
      {entrance && exam.state === 'ready' && <p className="muted small" style={{ margin: 0 }}>Candidates sign in at the school's computer exam page with the exam number and PIN on their slip. They wait there until you press Start.</p>}
      {exam.state === 'ready' && <div className="row" style={{ justifyContent: 'center' }}>
        {ask === 'start' ? <><span>Start now for everyone who has entered the code?</span><button className="btn primary" disabled={busy} onClick={() => act('cbt_start')}>Yes, start</button><button className="btn" onClick={() => setAsk(null)}>Not yet</button></>
          : <><button className="btn primary" onClick={() => setAsk('start')}>Start for everyone</button><button className="btn" onClick={() => window.print()}>Print the code</button></>}</div>}
      {exam.state === 'live' && mon && <>
        <div className="row" style={{ justifyContent: 'space-between' }}><strong>Live: {exam.title}</strong><span role="timer" aria-label="Time left">{mon.seconds_left !== null ? mmss(mon.seconds_left) : ''} left</span>
          <span className="row"><button className="btn" disabled={busy} onClick={() => act('cbt_extend')}>Add 5 minutes</button>
            {ask === 'finish' ? <><button className="btn primary" disabled={busy} onClick={() => act('cbt_finish')}>Yes, finish now</button><button className="btn" onClick={() => setAsk(null)}>Keep going</button></> : <button className="btn primary" onClick={() => setAsk('finish')}>Finish exam</button>}</span></div>
        {ask === 'finish' && <p className="muted small">Anyone who has not handed in is handed in with the answers saved so far.</p>}
        <table className="table"><thead><tr><th>{entrance ? 'Candidate' : 'Pupil'}</th><th>State</th><th>Answered</th></tr></thead><tbody>
          {mon.pupils.map((p) => <tr key={p.id}><td>{p.name}</td><td><span className={`dot ${STATE[p.state][0]}`} />{STATE[p.state][1]}</td><td>{p.state === 'not_signed_in' ? '-' : `${p.answered} of ${mon.questions}`}</td></tr>)}
        </tbody></table></>}
      {exam.state === 'ready' && mon && <p className="muted small">{mon.pupils.filter((p) => p.state !== 'not_signed_in').length} of {mon.pupils.length} {entrance ? 'candidates' : 'pupils'} are signed in and waiting.</p>}
      {exam.state === 'finished' && entrance && <p role="status">The exam is finished. Open the Results tab to see the ranking and decide who to admit.</p>}
      {exam.state === 'finished' && res && sum && <>
        <div className="kpis" style={{ margin: '12px 0' }}>
          <div className="card kpi-card"><div><p className="muted small">Sat the exam</p><p className="kpi">{sum.sat}</p></div></div>
          <div className="card kpi-card"><div><p className="muted small">Average</p><p className="kpi">{sum.average === null ? '-' : `${sum.average}%`}</p></div></div>
          <div className="card kpi-card"><div><p className="muted small">Highest</p><p className="kpi">{sum.highest === null ? '-' : `${sum.highest}%`}</p></div></div>
          <div className="card kpi-card"><div><p className="muted small">Hardest question</p><p className="kpi">{sum.hardest ? `Q${sum.hardest.position}` : '-'}</p></div></div></div>
        <table className="table"><thead><tr><th>Pupil</th><th>Marks</th><th /></tr></thead><tbody>
          {res.rows.map((r) => <tr key={r.id}><td>{r.name}</td><td>{r.score} of {r.max}</td><td className="muted small">{r.late ? 'Sent late from the pupil\'s computer' : r.auto ? 'Handed in when you finished the exam' : ''}</td></tr>)}
          {res.rows.length === 0 && <tr><td colSpan={3}>Nobody sat this exam.</td></tr>}
        </tbody></table>
        <div className="row"><label htmlFor="cl-target">Send the marks to</label><select id="cl-target" value={target} onChange={(e) => setTarget(e.target.value as 'ca' | 'exam')}><option value="ca">CA column</option><option value="exam">Exam column</option></select>
          <button className="btn primary" disabled={busy || res.rows.length === 0} onClick={send}>Send marks to scores</button></div>
        <p className="muted small">The marks arrive as drafts. You and the principal approve them the usual way. Nothing reaches a report card by itself.{res.sent_at && ` Last sent to the ${res.target === 'ca' ? 'CA' : 'Exam'} column.`}</p></>}
      <Err msg={error} />{note && <p role="status">{note}</p>}
    </section>
  );
}
