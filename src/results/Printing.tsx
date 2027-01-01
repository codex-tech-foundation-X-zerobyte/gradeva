import { useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { loadClasses, loadPupils, loadScores, loadTerm, type ClassLite, type TermInfo } from './api';
import { broadsheet, toCsv } from './logic';
import { ReportCardView, type FullCard } from './ReportCard';

function useClassPick() {
  const { school } = useSchool();
  const [term, setTerm] = useState<TermInfo | null>(null); const [classes, setClasses] = useState<ClassLite[] | null>(null);
  useEffect(() => { (async () => { const [t, c] = await Promise.all([loadTerm(school!.id), loadClasses(school!.id)]); setTerm(t); setClasses(c); })(); }, [school]);
  return { school: school!, term, classes };
}

/** Principal and proprietor: print every report card of a class in one go, one card per page. */
export function PrintReportCards() {
  const { school, term, classes } = useClassPick();
  const [classId, setClassId] = useState(''); const [cards, setCards] = useState<FullCard[] | null>(null);
  const [skipped, setSkipped] = useState(0); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (!classId || !term) return; (async () => {
    setBusy(true); setErr(null); setCards(null);
    let pupils; try { pupils = await loadPupils(school.id, classId); } catch { setErr('Could not load the pupils. Check your connection and try again.'); setBusy(false); return; }
    const out: FullCard[] = []; let skip = 0;
    for (let i = 0; i < pupils.length; i += 5) { // five at a time so a big class does not flood the server
      const res = await Promise.all(pupils.slice(i, i + 5).map((p) => supabase.rpc('report_card', { p_student: p.id, p_session: term.session, p_term: term.term })));
      for (const r of res) { const d = r.data as { state?: string } | null; if (r.error) { setErr('Some report cards could not be loaded. Try again.'); } else if (d?.state === 'ok' && (d as unknown as FullCard).subjects.length > 0) out.push(d as unknown as FullCard); else skip++; }
    }
    setCards(out); setSkipped(skip); setBusy(false);
  })(); }, [school, classId, term]);
  if (!classes) return <p>Loading...</p>;
  if (!term) return <div className="card"><p>The school has not set the current session and term yet.</p></div>;
  return (
    <div className="stack-12">
      <div className="card no-print"><div className="row">
        <select aria-label="Class" value={classId} onChange={(e) => setClassId(e.target.value)} className="w-260"><option value="">Choose a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        {cards && cards.length > 0 && <button className="btn primary" onClick={() => window.print()}>Print {cards.length} report card(s)</button>}</div>
        <p className="muted small">{term.session}, term {term.term}. Only pupils with approved scores are included. In the print window choose "Save as PDF" to keep a file.</p>
        {busy && <p>Loading report cards...</p>}{cards && skipped > 0 && <p className="muted small">{skipped} pupil(s) left out because they have no approved scores yet.</p>}
        {cards && cards.length === 0 && !busy && <p>No report cards to print for this class yet.</p>}<Err msg={err} /></div>
      <div className="batch">{(cards ?? []).map((c) => <ReportCardView key={c.student.admission_no} c={c} hidePrint />)}</div>
    </div>
  );
}

/** Whole class on one sheet: every subject, total, average and position. */
export function BroadsheetPage() {
  const { school, term, classes } = useClassPick();
  const [classId, setClassId] = useState(''); const [data, setData] = useState<ReturnType<typeof broadsheet> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (!classId || !term) return; (async () => {
    try {
      const [p, s] = await Promise.all([loadPupils(school.id, classId), loadScores(school.id, term, classId)]);
      setData(broadsheet(p, s.filter((x) => x.status === 'approved'))); setErr(null);
    } catch { setErr('Could not load the broadsheet. Check your connection and try again.'); }
  })(); }, [school, classId, term]);
  if (!classes) return <p>Loading...</p>;
  if (!term) return <div className="card"><p>The school has not set the current session and term yet.</p></div>;
  const className = classes.find((c) => c.id === classId)?.name ?? '';
  function download() {
    if (!data) return;
    const csv = toCsv([['Position', 'Pupil', ...data.subjects, 'Total', 'Average'], ...data.rows.map((r) => [r.position, r.name, ...data.subjects.map((s) => r.totals[s]), r.total, r.average])]);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = `broadsheet-${className}-${term!.session.replace('/', '-')}-term${term!.term}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }
  return (
    <div className="card">
      <div className="row no-print"><select aria-label="Class" value={classId} onChange={(e) => setClassId(e.target.value)} className="w-260"><option value="">Choose a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        {data && <><button className="btn primary" onClick={() => window.print()}>Print</button><button className="btn" onClick={download}>Download for Excel</button></>}</div>
      <Err msg={err} />
      {data && (<div className="sheet"><h3>{className}: {term.session}, term {term.term}</h3>
        <div className="scroll-x"><table className="table"><thead><tr><th>Pos</th><th>Pupil</th>{data.subjects.map((s) => <th key={s}>{s}</th>)}<th>Total</th><th>Avg</th></tr></thead><tbody>
          {data.rows.map((r) => <tr key={r.id}><td>{r.position ?? '-'}</td><td>{r.name}</td>{data.subjects.map((s) => <td key={s}>{r.totals[s] ?? '-'}</td>)}<td><strong>{r.total}</strong></td><td>{r.average}</td></tr>)}
          {data.rows.length === 0 && <tr><td colSpan={4}>No pupils in this class.</td></tr>}</tbody></table></div>
        <p className="muted small">Approved scores only. Pupils without scores are listed last.</p></div>)}
    </div>
  );
}
