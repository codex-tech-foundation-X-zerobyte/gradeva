import { useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { loadInfo, loadKids, type Kid } from '../fees/api';
import { supabase } from '../lib/supabase';
import { summarise as attendanceSummary } from '../attendance/logic';
import { average, cardLines, cumulativeLines, ordinal, RATING_ITEMS, RATING_WORDS, type Card, type Template } from './logic';

interface Full extends Card {
  school: { name: string; motto: string | null; logo_url: string | null };
  student: { name: string; admission_no: string; class: string | null };
  session: string; term: number; teacher_comment: string | null; principal_comment: string | null;
  template?: Template; ratings?: Record<string, number>; cumulative?: { subject: string; t1: number | null; t2: number | null; t3: number | null }[];
}
export type { Full as FullCard };
type Result = { state: 'not_released' } | { state: 'held' } | ({ state: 'ok' } & Full);

export function ReportCardView({ c, hidePrint = false }: { c: Full; hidePrint?: boolean }) {
  const lines = cardLines(c.subjects, c.grading.bands);
  return (
    <div className="card receipt report" style={{ maxWidth: 720 }}>
      <div className="receipt-head">
        <span style={{ display: 'flex', gap: 12, alignItems: 'center' }}>{c.school.logo_url && <img src={c.school.logo_url} alt="" style={{ height: 44 }} />}<span><strong>{c.school.name}</strong>{c.school.motto && <div className="muted small">{c.school.motto}</div>}</span></span>
        <span>Report card<br /><span className="muted small">{c.session}, term {c.term}</span></span>
      </div>
      <p><strong>{c.student.name}</strong> | {c.student.class} | Admission number {c.student.admission_no}</p>
      {c.template === 'compact' ? (
        <div className="table-wrap"><table className="table"><thead><tr><th>Subject</th><th>Total</th><th>Grade</th></tr></thead><tbody>
          {lines.map((l) => <tr key={l.subject}><td>{l.subject}</td><td><strong>{l.total}</strong></td><td>{l.grade}</td></tr>)}
          {lines.length === 0 && <tr><td colSpan={3}>No approved scores yet.</td></tr>}
        </tbody></table></div>
      ) : c.template === 'cumulative' ? (
        <div className="table-wrap"><table className="table"><thead><tr><th>Subject</th><th>Term 1</th><th>Term 2</th><th>Term 3</th><th>Average</th></tr></thead><tbody>
          {cumulativeLines(c.cumulative ?? []).map((l) => <tr key={l.subject}><td>{l.subject}</td><td>{l.t1 ?? '-'}</td><td>{l.t2 ?? '-'}</td><td>{l.t3 ?? '-'}</td><td><strong>{l.average}</strong></td></tr>)}
          {(c.cumulative ?? []).length === 0 && <tr><td colSpan={5}>No approved scores yet.</td></tr>}
        </tbody></table></div>
      ) : (
        <div className="table-wrap"><table className="table"><thead><tr><th>Subject</th><th>CA</th><th>Exam</th><th>Total</th><th>Grade</th><th>Remark</th></tr></thead><tbody>
          {lines.map((l) => <tr key={l.subject}><td>{l.subject}</td><td>{l.ca}</td><td>{l.exam}</td><td><strong>{l.total}</strong></td><td>{l.grade}</td><td>{l.remark}</td></tr>)}
          {lines.length === 0 && <tr><td colSpan={6}>No approved scores yet.</td></tr>}
        </tbody></table></div>
      )}
      <p>Average: <strong>{average(lines)}</strong>{c.position ? <> | Position: <strong>{ordinal(Number(c.position))}</strong> of {c.class_size}</> : null}</p>
      {c.attendance && c.attendance.present + c.attendance.late + c.attendance.absent > 0 && (
        <p>Attendance: <strong>{attendanceSummary([...Array(c.attendance.present).fill('present'), ...Array(c.attendance.late).fill('late'), ...Array(c.attendance.absent).fill('absent')]).percent}%</strong> ({c.attendance.absent} day(s) absent)</p>
      )}
      {c.ratings && Object.keys(c.ratings).length > 0 && (
        <div className="table-wrap"><table className="table" aria-label="Behaviour and skills"><thead><tr><th>Behaviour and skills</th><th>Rating</th></tr></thead><tbody>
          {RATING_ITEMS.filter((i) => c.ratings![i]).map((i) => <tr key={i}><td>{i}</td><td>{c.ratings![i]} of 5, {RATING_WORDS[c.ratings![i]]}</td></tr>)}
        </tbody></table></div>)}
      {c.teacher_comment && <p><strong>Teacher's comment:</strong> {c.teacher_comment}</p>}
      {c.principal_comment && <p><strong>Principal's comment:</strong> {c.principal_comment}</p>}
      {!hidePrint && <div className="row no-print"><button className="btn gold" onClick={() => window.print()}>Print or save as PDF</button></div>}
    </div>
  );
}

/** Parents and students: the report card for the current term, if the school has released it. */
export function ResultsPage() {
  const { school } = useSchool();
  const [kids, setKids] = useState<Kid[] | null>(null);
  const [kidId, setKidId] = useState('');
  const [term, setTerm] = useState<{ session: string; term: number } | null>(null);
  const [res, setRes] = useState<Result | 'loading' | 'error' | null>(null);
  const [past, setPast] = useState<{ session: string; term: number }[]>([]);

  useEffect(() => {
    (async () => {
      const [info, k] = await Promise.all([loadInfo(school!.id), loadKids(school!.id)]);
      setKids(k); setKidId(k[0]?.id ?? '');
      setTerm(info?.current_session && info.current_term ? { session: info.current_session, term: info.current_term } : null);
    })();
  }, [school]);

  const [current, setCurrent] = useState<{ session: string; term: number } | null>(null);
  useEffect(() => { if (term && !current) setCurrent(term); }, [term, current]);
  useEffect(() => {
    if (!kidId) return;
    supabase.rpc('released_terms', { p_student: kidId }).then(({ data }) => setPast((data ?? []) as { session: string; term: number }[]));
  }, [kidId]);

  useEffect(() => {
    if (!kidId || !term) return;
    setRes('loading');
    supabase.rpc('report_card', { p_student: kidId, p_session: term.session, p_term: term.term }).then(({ data, error }) => setRes(error ? 'error' : (data as Result)));
  }, [kidId, term]);

  if (!kids) return <p>Loading...</p>;
  if (kids.length === 0) return <div className="card"><p>No pupil is linked to your account yet. Please ask the school.</p></div>;
  if (!term) return <div className="card"><p>The school has not set the current term yet.</p></div>;
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {(() => { const all = [term, ...past.filter((p) => p.session !== term.session || p.term !== term.term)]; return all.length > 1 && (
        <select aria-label="Term" value={`${term.session}|${term.term}`} onChange={(e) => { const [ss, t] = e.target.value.split('|'); setTerm({ session: ss, term: Number(t) }); }} style={{ maxWidth: 320 }}>
          {all.map((p) => <option key={`${p.session}|${p.term}`} value={`${p.session}|${p.term}`}>{p.session}, term {p.term}{current && p.session === current.session && p.term === current.term ? ' (this term)' : ''}</option>)}</select>); })()}
      {kids.length > 1 && <select aria-label="Child" value={kidId} onChange={(e) => setKidId(e.target.value)} style={{ maxWidth: 320 }}>{kids.map((k) => <option key={k.id} value={k.id}>{k.full_name}</option>)}</select>}
      {res === 'loading' && <p>Loading...</p>}
      {res === 'error' && <div className="card"><p className="error">We could not load the report card. Please try again.</p></div>}
      {res && typeof res === 'object' && res.state === 'not_released' && <div className="card"><p>The school has not released this term's results yet.</p></div>}
      {res && typeof res === 'object' && res.state === 'held' && <div className="card"><p>This term's results are held until the school fees are paid. Please see the school bursar.</p></div>}
      {res && typeof res === 'object' && res.state === 'ok' && <ReportCardView c={res} />}
    </div>
  );
}
