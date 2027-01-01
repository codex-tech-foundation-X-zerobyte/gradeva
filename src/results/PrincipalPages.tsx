import { Fragment, useCallback, useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { gradeFor } from '../setup/logic';
import { loadClasses, loadPupils, loadScores, loadTerm, type ClassLite, type Pupil, type ScoreRow, type TermInfo } from './api';
import { groupStatus, STATUS_LABEL } from './logic';

function useResults() {
  const { school } = useSchool();
  const [d, setD] = useState<{ term: TermInfo | null; classes: ClassLite[]; pupils: Pupil[]; scores: ScoreRow[] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      const term = await loadTerm(school!.id);
      const [classes, pupils, scores] = await Promise.all([loadClasses(school!.id), loadPupils(school!.id), term ? loadScores(school!.id, term) : Promise.resolve([])]);
      setD({ term, classes, pupils, scores }); setLoadError(null);
    } catch { setLoadError('Could not load the results. Check your connection and try again.'); }
  }, [school]);
  useEffect(() => { reload(); }, [reload]);
  return { d, reload, loadError };
}

export function Approvals() {
  const { d, reload, loadError } = useResults();
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fix, setFix] = useState<{ id: string; ca: string; exam: string; reason: string } | null>(null);
  if (!d) return loadError ? <p role="alert" className="error">{loadError}</p> : <p>Loading...</p>;
  if (!d.term) return <div className="card"><p>The school has not set the current session and term yet.</p></div>;
  const { term } = d;
  const fixRow = fix ? d.scores.find((r) => r.id === fix.id) : null;

  async function saveFix() {
    if (!fix) return;
    const { error: e } = await supabase.rpc('correct_score', { p_score: fix.id, p_ca: Number(fix.ca), p_exam: Number(fix.exam), p_reason: fix.reason });
    if (e) { setError(e.message.includes('reason') ? 'Please give a reason of at least 5 letters.' : e.message.includes('above') ? e.message : e.message.includes('nothing') ? 'Nothing has changed.' : 'Could not save the correction.'); return; }
    setError(null); setFix(null); reload();
  }

  const groups = new Map<string, { classId: string; subject: string; rows: ScoreRow[] }>();
  for (const r of d.scores) { const k = `${r.class_id}|${r.subject}`; if (!groups.has(k)) groups.set(k, { classId: r.class_id, subject: r.subject, rows: [] }); groups.get(k)!.rows.push(r); }
  const list = [...groups.entries()].sort((a, b) => (a[1].rows.some((r) => r.status === 'submitted') ? -1 : 1) - (b[1].rows.some((r) => r.status === 'submitted') ? -1 : 1));
  const cls = (id: string) => d.classes.find((c) => c.id === id);

  async function review(g: { classId: string; subject: string }, action: 'approve' | 'return') {
    let note = '';
    if (action === 'return') { note = window.prompt('What should the teacher fix? They will see this note.') ?? ''; if (!note.trim()) return; }
    const r = await supabase.rpc('review_scores', { p_class: g.classId, p_subject: g.subject, p_session: term.session, p_term: term.term, p_action: action, p_note: note });
    setError(r.error ? 'Could not do that. The scores may have changed.' : null); reload();
  }

  return (
    <div className="card">
      <Err msg={error} />
      {fix && fixRow && (
        <div className="card" role="dialog" aria-label="Correct a score"><h3>Correct {d.pupils.find((p) => p.id === fixRow.student_id)?.full_name}, {fixRow.subject}</h3>
          <p className="muted small">This score is approved and locked. Every correction is recorded.</p>
          <div className="two"><div><label htmlFor="fca">CA (max {term.grading.ca})</label><input id="fca" inputMode="numeric" value={fix.ca} onChange={(e) => setFix({ ...fix, ca: e.target.value })} /></div>
            <div><label htmlFor="fex">Exam (max {term.grading.exam})</label><input id="fex" inputMode="numeric" value={fix.exam} onChange={(e) => setFix({ ...fix, exam: e.target.value })} /></div></div>
          <label htmlFor="frs">Reason (required)</label><input id="frs" value={fix.reason} onChange={(e) => setFix({ ...fix, reason: e.target.value })} placeholder="For example: exam paper added up wrongly" />
          <p><button className="btn primary" onClick={saveFix}>Save correction</button> <button className="btn" onClick={() => setFix(null)}>Cancel</button></p></div>)}
      <table className="table"><thead><tr><th>Class</th><th>Subject</th><th>Pupils</th><th>Status</th><th /></tr></thead><tbody>
        {list.map(([k, g]) => {
          const n = d.pupils.filter((p) => p.class_id === g.classId).length;
          const st = groupStatus(g.rows.map((r) => r.status), n);
          return (
            <Fragment key={k}>
              <tr><td><strong>{cls(g.classId)?.name}</strong></td><td>{g.subject}</td><td>{g.rows.length} of {n}</td><td>{STATUS_LABEL[st]}</td>
                <td className="row"><button className="btn" onClick={() => setOpen(open === k ? null : k)}>{open === k ? 'Hide' : 'Review'}</button>
                  {st === 'submitted' && <><button className="btn primary" onClick={() => review(g, 'approve')}>Approve</button><button className="btn" onClick={() => review(g, 'return')}>Send back</button></>}</td></tr>
              {open === k && (
                <tr><td colSpan={5}><table className="table"><thead><tr><th>Pupil</th><th>CA</th><th>Exam</th><th>Total</th><th>Grade</th><th /></tr></thead><tbody>
                  {g.rows.map((r) => <tr key={r.id}><td>{d.pupils.find((p) => p.id === r.student_id)?.full_name}</td><td>{r.ca}</td><td>{r.exam}</td><td>{r.ca + r.exam}</td><td>{gradeFor(r.ca + r.exam, d.term!.grading.bands).grade}</td><td>{r.status === 'approved' && <button className="btn" onClick={() => setFix({ id: r.id, ca: String(r.ca), exam: String(r.exam), reason: '' })}>Correct</button>}</td></tr>)}
                </tbody></table></td></tr>
              )}
            </Fragment>
          );
        })}
        {list.length === 0 && <tr><td colSpan={5}>No scores have been entered this term yet.</td></tr>}
      </tbody></table>
      <p className="muted small">Approving locks the scores. A later correction needs a recorded reason.</p>
    </div>
  );
}

export function ReleasePanel() {
  const { school } = useSchool();
  const { d, reload, loadError } = useResults();
  const [hold, setHold] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (d?.term) setHold(d.term.hold); }, [d]);
  if (!d) return loadError ? <p role="alert" className="error">{loadError}</p> : <p>Loading...</p>;
  if (!d.term) return <div className="card"><p>The school has not set the current session and term yet.</p></div>;
  const { term } = d;

  async function release(classId: string, flag: boolean) {
    const r = await supabase.rpc('release_results', { p_class: classId, p_session: term.session, p_term: term.term, p_flag: flag });
    setError(r.error ? 'Could not change that.' : null); reload();
  }
  async function toggleHold(flag: boolean) {
    const r = await supabase.rpc('set_hold_for_fees', { sid: school!.id, p_flag: flag });
    if (r.error) setError('Could not change that.'); else { setHold(flag); setError(null); }
  }

  return (
    <div className="stack-16">
      <Err msg={error} />
      <div className="card"><table className="table"><thead><tr><th>Class</th><th>Pupils</th><th>Subjects approved</th><th>Parents can see</th><th /></tr></thead><tbody>
        {d.classes.map((c) => {
          const rows = d.scores.filter((r) => r.class_id === c.id);
          const approved = rows.filter((r) => r.status === 'approved');
          const subjects = new Set(approved.map((r) => r.subject)).size;
          const released = approved.length > 0 && approved.every((r) => r.released);
          return (
            <tr key={c.id}><td><strong>{c.name}</strong></td><td>{d.pupils.filter((p) => p.class_id === c.id).length}</td><td>{subjects}</td><td>{released ? 'Yes' : 'No'}</td>
              <td>{approved.length > 0 && <button className={released ? 'btn' : 'btn primary'} onClick={() => release(c.id, !released)}>{released ? 'Withdraw' : 'Release to parents'}</button>}</td></tr>
          );
        })}
      </tbody></table></div>
      <label className="card check m-0">
        <input type="checkbox" checked={Boolean(hold)} onChange={(e) => toggleHold(e.target.checked)} />
        <span><strong>Hold results for unpaid fees.</strong> Parents with a balance this term will not see the report card until they pay. Off by default.</span>
      </label>
    </div>
  );
}

export function PrincipalResults({ section }: { section: string }) {
  if (section === 'Result approvals') return <Approvals />;
  if (section === 'Class overview') return <ReleasePanel />;
  if (section === 'Results') return <div className="stack-16"><Approvals /><ReleasePanel /></div>;
  return null;
}
