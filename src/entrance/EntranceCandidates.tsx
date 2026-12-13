import { useCallback, useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { fileToCsv } from '../lib/spreadsheet';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import type { EntranceExam } from './EntranceExams';
import { CANDIDATE_TEMPLATE, parseCandidateSheet, pinCsv, type CandidateRow } from './logic';
import '../cbt/cbt.css';

interface Row { id: string; exam_no: string; name: string; phone: string; state: 'not_signed_in' | 'writing' | 'submitted' | 'disconnected'; answered: number }
interface Applicant { id: string; child_name: string; parent_phone: string; class_wanted: string }
export interface FreshPin { id: string; exam_no: string; name: string; parent_phone: string; pin: string }
const STATE = { not_signed_in: ['', 'Not yet written'], writing: ['ok', 'Writing'], submitted: ['ok', 'Handed in'], disconnected: ['warn', 'Connection lost, answers kept'] } as const;
const SKIP_WORDS: Record<string, string> = { 'already a candidate': 'is already a candidate', 'not found': 'was not found' };
const download = (name: string, text: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click(); URL.revokeObjectURL(a.href); };

/** Who is sitting this entrance exam: add them, give them PINs, print slips. A PIN can only be seen at the moment it is made. */
export function EntranceCandidates({ exam }: { exam: EntranceExam }) {
  const { school } = useSchool();
  const [rows, setRows] = useState<Row[] | null>(null); const [waiting, setWaiting] = useState<Applicant[]>([]); const [picked, setPicked] = useState<Set<string>>(new Set()); const [showPick, setShowPick] = useState(false);
  const [fresh, setFresh] = useState<FreshPin[]>([]); const [problems, setProblems] = useState<string[]>([]); const [error, setError] = useState<string | null>(null); const [note, setNote] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [one, setOne] = useState({ name: '', parent: '', phone: '', dob: '', prev: '' }); const [showOne, setShowOne] = useState(false);
  const closed = exam.state === 'finished';

  const load = useCallback(async () => {
    const c = await supabase.from('entrance_candidates').select('id,exam_no,application_id,applications(child_name,parent_phone)').eq('exam_id', exam.id).order('exam_no');
    const m = await supabase.rpc('entrance_monitor', { p_exam: exam.id });
    const st = new Map(((m.data as { pupils?: { id: string; state: Row['state']; answered: number }[] } | null)?.pupils ?? []).map((p) => [p.id, p]));
    const list = ((c.data ?? []) as unknown as { id: string; exam_no: string; application_id: string; applications: { child_name: string; parent_phone: string } | null }[]).map((x) => ({ id: x.id, exam_no: x.exam_no, name: x.applications?.child_name ?? '', phone: x.applications?.parent_phone ?? '', state: st.get(x.id)?.state ?? 'not_signed_in', answered: st.get(x.id)?.answered ?? 0 }));
    setRows(list);
    const have = new Set(((c.data ?? []) as { application_id: string }[]).map((x) => x.application_id));
    const a = await supabase.from('applications').select('id,child_name,parent_phone,class_wanted,status').eq('school_id', school!.id).in('status', ['new', 'waitlist']).order('created_at');
    setWaiting(((a.data ?? []) as (Applicant & { status: string })[]).filter((x) => x.class_wanted.trim().toLowerCase() === exam.class_label.trim().toLowerCase() && !have.has(x.id)));
  }, [exam.id, exam.class_label, school]);
  useEffect(() => { load(); }, [load]);

  async function add(list: ({ application_id: string } | CandidateRow)[]) {
    setError(null); setNote(null); setBusy(true);
    const r = await supabase.rpc('entrance_add_candidates', { p_exam: exam.id, p_rows: list }); setBusy(false);
    if (r.error) { setError(r.error.message.includes('300') ? 'Add up to 300 candidates at a time.' : r.error.message.includes('finished') ? 'The exam is finished. Candidates cannot be added now.' : 'Could not add the candidates. Only the proprietor, principal and registrar can.'); return false; }
    const d = r.data as { added: FreshPin[]; skipped: { name: string; reason: string }[] };
    setFresh((f) => [...f, ...d.added]);
    setNote(`${d.added.length} candidate${d.added.length === 1 ? '' : 's'} added.${d.added.length ? ' Their PINs are shown below once. Print the slips now.' : ''}`);
    setProblems((p) => [...p, ...d.skipped.map((s) => `${s.name || 'A row'} ${SKIP_WORDS[s.reason] ?? `was skipped: ${s.reason}`}.`)]);
    await load(); return true;
  }
  async function upload(file: File | undefined) {
    if (!file) return; setError(null); setNote(null); setProblems([]);
    try {
      const r = parseCandidateSheet(await fileToCsv(file)); setProblems(r.problems);
      if (r.rows.length === 0) { setError('No candidate could be read from this file.'); return; }
      await add(r.rows);
    } catch { setError('We could not read that file. Save it as .xlsx or .csv and try again.'); }
  }
  async function addOne() {
    const r = parseCandidateSheet(`Name,Parent name,Parent phone,Date of birth,Previous school\n"${one.name.replace(/"/g, '""')}","${one.parent.replace(/"/g, '""')}",${one.phone},${one.dob},"${one.prev.replace(/"/g, '""')}"`);
    if (r.rows.length === 0) { setError(r.problems[0]?.replace(/^Row \d+: /, '').replace(/^./, (c) => c.toUpperCase()) ?? 'Fill in the details.'); return; }
    if (await add(r.rows)) { setOne({ name: '', parent: '', phone: '', dob: '', prev: '' }); setShowOne(false); }
  }
  async function reset(row: Row) {
    setError(null); setNote(null);
    const r = await supabase.rpc('entrance_reset_pin', { p_candidate: row.id });
    if (r.error) { setError('Could not make a new PIN. The exam may be finished.'); return; }
    const d = r.data as { exam_no: string; pin: string };
    setFresh((f) => [...f.filter((x) => x.id !== row.id), { id: row.id, exam_no: d.exam_no, name: row.name, parent_phone: row.phone, pin: d.pin }]); setNote(`New PIN made for ${row.name}. It is shown below once. The old PIN no longer works.`);
  }
  async function remove(row: Row) {
    const r = await supabase.rpc('entrance_remove_candidate', { p_candidate: row.id });
    if (r.error) { setError('This candidate has already started the exam, so they cannot be removed.'); return; }
    setFresh((f) => f.filter((x) => x.id !== row.id)); await load();
  }

  if (!rows) return <p>Loading...</p>;
  return (
    <div style={{ marginTop: 12 }}>
      {!closed && <div className="row"><button className="btn" onClick={() => setShowPick(!showPick)}>{`Pick from applications (${waiting.length} waiting for ${exam.class_label})`}</button>
        <label className="btn" style={{ cursor: 'pointer' }}>Upload Excel<input aria-label="Upload candidates" type="file" accept=".csv,.xlsx,text/csv" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} /></label>
        <button className="btn" onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([CANDIDATE_TEMPLATE], { type: 'text/csv' })); a.download = 'gradeva-candidates-template.csv'; a.click(); URL.revokeObjectURL(a.href); }}>Download template</button>
        <button className="btn" onClick={() => setShowOne(!showOne)}>Add one candidate</button></div>}
      {showPick && <section className="card" style={{ marginTop: 12 }}><h3>Applicants for {exam.class_label}</h3>
        {waiting.length === 0 ? <p className="muted">Nobody is waiting. Applications for {exam.class_label} that are new or on the waiting list appear here.</p> : <>
          <table className="table"><tbody>{waiting.map((a) => <tr key={a.id}><td><input type="checkbox" aria-label={`Add ${a.child_name}`} checked={picked.has(a.id)} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(a.id); else n.delete(a.id); return n; })} /></td><td>{a.child_name}</td><td>{a.parent_phone}</td></tr>)}</tbody></table>
          <div className="row"><button className="btn" onClick={() => setPicked(new Set(waiting.map((a) => a.id)))}>Tick all</button><button className="btn primary" disabled={busy || picked.size === 0} onClick={async () => { if (await add([...picked].map((id) => ({ application_id: id })))) { setPicked(new Set()); setShowPick(false); } }}>{`Add ${picked.size} as candidates`}</button></div></>}
      </section>}
      {showOne && <section className="card" style={{ marginTop: 12 }}><h3>Add one candidate</h3>
        <div className="two"><div><label htmlFor="oc-name">Candidate's name</label><input id="oc-name" value={one.name} maxLength={100} onChange={(e) => setOne({ ...one, name: e.target.value })} /></div><div><label htmlFor="oc-dob">Date of birth (optional, day/month/year)</label><input id="oc-dob" value={one.dob} onChange={(e) => setOne({ ...one, dob: e.target.value })} /></div></div>
        <div className="two"><div><label htmlFor="oc-parent">Parent's name</label><input id="oc-parent" value={one.parent} maxLength={100} onChange={(e) => setOne({ ...one, parent: e.target.value })} /></div><div><label htmlFor="oc-phone">Parent's phone</label><input id="oc-phone" inputMode="tel" value={one.phone} onChange={(e) => setOne({ ...one, phone: e.target.value })} /></div></div>
        <label htmlFor="oc-prev">Previous school (optional)</label><input id="oc-prev" value={one.prev} maxLength={120} onChange={(e) => setOne({ ...one, prev: e.target.value })} />
        <p><button className="btn primary" disabled={busy} onClick={addOne}>Add candidate</button></p></section>}
      <Err msg={error} />{note && <p role="status">{note}</p>}
      {problems.length > 0 && <ul role="alert" className="error small">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
      {fresh.length > 0 && <section className="card" style={{ marginTop: 12 }}><h3>PINs: shown once</h3>
        <p className="muted small">PINs are stored scrambled, so nobody can read them later. Print the slips or download the list now. If a PIN is lost, press New PIN.</p>
        <div className="row"><button className="btn primary" onClick={() => window.print()}>Print slips</button><button className="btn" onClick={() => download(`${exam.number_prefix.replace(/\//g, '-')}-pins.csv`, pinCsv(fresh))}>Download list</button><button className="btn" onClick={() => setFresh([])}>I have printed them. Hide the PINs</button></div>
        <Slips school={school?.name ?? ''} exam={exam} list={fresh} />
      </section>}
      <section className="card" style={{ marginTop: 12 }}><h3 style={{ marginTop: 0 }}>{`Candidates for ${exam.title} (${rows.length})`}</h3>
        <table className="table"><thead><tr><th>Exam number</th><th>Name</th><th>Parent phone</th><th>State</th><th /></tr></thead><tbody>
          {rows.map((r) => <tr key={r.id}><td>{r.exam_no}</td><td>{r.name}</td><td>{r.phone}</td><td><span className={`dot ${STATE[r.state][0]}`} />{STATE[r.state][1]}{r.state !== 'not_signed_in' && r.state !== 'submitted' && ` (${r.answered})`}</td>
            <td className="row">{!closed && <button className="btn" aria-label={`New PIN for ${r.name}`} onClick={() => reset(r)}>New PIN</button>}{!closed && r.state === 'not_signed_in' && <button className="btn" aria-label={`Remove ${r.name}`} onClick={() => remove(r)}>Remove</button>}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={5}>No candidates yet.</td></tr>}
        </tbody></table>
        <p className="muted small">Uploaded and added candidates also appear in Admissions as applicants.</p>
      </section>
    </div>
  );
}

/** Six slips to an A4 page. Only this block prints. */
function Slips({ school, exam, list }: { school: string; exam: EntranceExam; list: FreshPin[] }) {
  const when = exam.scheduled_for ? new Date(exam.scheduled_for).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : null;
  return (
    <div className="cbt-printable slip-sheet" aria-label="Entrance exam slips">
      {list.map((s) => (
        <div className="slip" key={s.id}><div className="muted small">ENTRANCE EXAM SLIP</div><strong>{school}</strong><div>{exam.title}{when ? ` · ${when}` : ''} · {exam.minutes} minutes</div>
          <div style={{ marginTop: 8 }}>Candidate</div><div style={{ fontSize: 18, fontWeight: 700 }}>{s.name}</div>
          <div className="row" style={{ gap: 28, marginTop: 8 }}><div><div className="muted small">EXAM NUMBER</div><div className="slip-big">{s.exam_no}</div></div><div><div className="muted small">PIN</div><div className="slip-big" style={{ letterSpacing: '.12em' }}>{s.pin}</div></div></div>
          <p className="small" style={{ marginBottom: 0 }}>Sign in at {typeof window !== 'undefined' ? `${window.location.origin}/exam` : '/exam'}. Bring this slip to the computer lab. Keep your PIN to yourself.{exam.instructions ? ` ${exam.instructions}` : ''}</p></div>
      ))}
    </div>
  );
}
