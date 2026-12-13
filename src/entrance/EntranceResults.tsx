import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { whatsappLink } from '../fees/logic';
import { CredentialTable, type Cred } from '../people/Credentials';
import { makeLogins } from '../people/api';
import { supabase } from '../lib/supabase';
import { loadClasses, type ClassLite } from '../results/api';
import { Err } from '../setup/shared';
import type { EntranceExam } from './EntranceExams';
import { admissionNumbers, DEFAULT_ABSENT_TEXT, DEFAULT_FAIL_TEXT, DEFAULT_PASS_TEXT, fillMessage, OUTCOME_WORD, outcome, positions, summarise, templateFor, type Outcome, type ResultRow } from './logic';
import '../cbt/cbt.css';

interface Results { pass_mark: number; class_label: string; title: string; rows: ResultRow[] }
const DOT: Record<Outcome, string> = { passed: 'ok', below: 'warn', absent: '' };
const KEY = (id: string) => `gradeva-entrance-msg:${id}`;

/** After the exam: the ranking, who passed, decisions, admitting, and telling the parents. Only the proprietor and the registrar can decide. */
export function EntranceResults({ exam, role }: { exam: EntranceExam; role: string }) {
  const { school } = useSchool();
  const canDecide = role === 'owner' || role === 'registrar';
  const [res, setRes] = useState<Results | null>(null); const [error, setError] = useState<string | null>(null); const [note, setNote] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [marked, setMarked] = useState<Set<string>>(new Set()); const [classes, setClasses] = useState<ClassLite[]>([]); const [cls, setCls] = useState(''); const [first, setFirst] = useState(''); const [withLogin, setWithLogin] = useState(true); const [review, setReview] = useState(false); const [creds, setCreds] = useState<Cred[]>([]);
  const [texts, setTexts] = useState(() => { try { const v = JSON.parse(localStorage.getItem(KEY(school?.id ?? '')) ?? '{}'); return { pass: v.pass ?? DEFAULT_PASS_TEXT, fail: v.fail ?? DEFAULT_FAIL_TEXT, absent: v.absent ?? DEFAULT_ABSENT_TEXT }; } catch { return { pass: DEFAULT_PASS_TEXT, fail: DEFAULT_FAIL_TEXT, absent: DEFAULT_ABSENT_TEXT }; } });
  const [printing, setPrinting] = useState(false);

  const load = useCallback(async () => {
    const r = await supabase.rpc('entrance_results', { p_exam: exam.id });
    if (r.error) { setRes(null); return; }
    setRes(r.data as Results);
  }, [exam.id]);
  useEffect(() => { if (exam.state === 'finished') { load(); loadClasses(school!.id).then(setClasses); } }, [exam.state, load, school]);
  useEffect(() => { if (!printing) return; const t = setTimeout(() => { window.print(); setPrinting(false); }, 50); return () => clearTimeout(t); }, [printing]);

  const rows = res?.rows ?? []; const pos = useMemo(() => positions(rows), [rows]); const sum = useMemo(() => summarise(rows, res?.pass_mark ?? 50), [rows, res]);
  if (exam.state !== 'finished') return <section className="card" style={{ marginTop: 12 }}><p className="muted">Results appear when the exam is finished. Open Questions and run, and press Finish exam.</p></section>;
  if (!res) return <p>Loading...</p>;
  const out = (r: ResultRow) => outcome(r, res.pass_mark);
  const open = (r: ResultRow) => r.app_status !== 'admitted' && r.app_status !== 'declined';
  const toAdmit = rows.filter((r) => marked.has(r.application_id) && r.app_status !== 'admitted');
  const nums = admissionNumbers(first, toAdmit.length);

  async function decide(r: ResultRow, v: string) {
    setError(null); setNote(null);
    if (v === 'admit') { setMarked((m) => new Set(m).add(r.application_id)); return; }
    setMarked((m) => { const n = new Set(m); n.delete(r.application_id); return n; });
    const status = v === '' ? 'new' : v;
    const d = await supabase.rpc('decide_application', { p_id: r.application_id, p_status: status, p_note: null });
    if (d.error) { setError(d.error.message.includes('already admitted') ? `${r.name} is already admitted.` : 'Could not save that decision. Only the proprietor and the registrar can.'); return; }
    await load();
  }
  async function confirmAdmit() {
    if ('error' in nums) { setError(nums.error); return; }
    if (!cls) { setError('Choose the class.'); return; }
    setBusy(true); setError(null); setNote(null);
    const ok: { row: ResultRow; student: string }[] = []; const failed: string[] = [];
    for (let i = 0; i < toAdmit.length; i++) {
      const r = await supabase.rpc('admit_application', { p_id: toAdmit[i].application_id, p_class: cls, p_admission_no: nums.numbers[i] });
      if (r.error) failed.push(`${toAdmit[i].name} (${r.error.message.startsWith('that admission number') ? `${nums.numbers[i]} is already used` : 'could not be admitted'})`); else ok.push({ row: toAdmit[i], student: r.data as string });
    }
    let loginNote = ''; let made = 0;
    if (withLogin && ok.length) {
      const parentIds = new Set<string>(); let existing = 0;
      for (const o of ok) {
        const link = await supabase.from('student_parents').select('parent_id,parents(id,user_id)').eq('student_id', o.student).limit(1);
        const p = ((link.data ?? [])[0] as unknown as { parents: { id: string; user_id: string | null } | null } | undefined)?.parents;
        if (p) { if (p.user_id) existing++; else parentIds.add(p.id); }
      }
      if (parentIds.size) { const m = await makeLogins('create', 'parent', school!.id, [...parentIds]); if (m.error) loginNote = ' The parents\' logins could not be made. Create them from Students.'; else { setCreds(m.creds); made = m.creds.length; } }
      if (existing) loginNote += ` ${existing} parent${existing === 1 ? ' already has' : 's already have'} a login, so the child was added to it.`;
    }
    setBusy(false); setReview(false); setMarked(new Set());
    setNote(`${ok.length} admitted into ${classes.find((c) => c.id === cls)?.name ?? 'the class'}.${failed.length ? ` Not admitted: ${failed.join('; ')}. Change the number or the class and try again.` : ''}${loginNote}${made > 0 ? ' Give each parent the login now: it cannot be shown again.' : ''}`);
    await load();
  }
  const saveTexts = (t: typeof texts) => { setTexts(t); try { localStorage.setItem(KEY(school?.id ?? ''), JSON.stringify(t)); } catch { /* the wording still works for this visit */ } };
  const msg = (r: ResultRow) => fillMessage(templateFor(out(r), texts), { child: r.name, school: school?.name ?? '', exam: res.title, score: r.pct });

  return (
    <div style={{ marginTop: 12 }}>
      <div className="kpis">
        <div className="card kpi-card"><div><p className="muted small">Sat the exam</p><p className="kpi">{sum.sat}</p></div></div>
        <div className="card kpi-card"><div><p className="muted small">Average</p><p className="kpi">{sum.average === null ? '-' : `${sum.average}%`}</p></div></div>
        <div className="card kpi-card"><div><p className="muted small">{`Passed (pass mark ${res.pass_mark}%)`}</p><p className="kpi">{sum.passed}</p></div></div>
        <div className="card kpi-card"><div><p className="muted small">Highest</p><p className="kpi">{sum.highest === null ? '-' : `${sum.highest}%`}</p></div></div>
      </div>
      <section className="card" style={{ marginTop: 12 }}><div className="row" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>Ranked results</h3>
        {canDecide && <button className="btn" onClick={() => setMarked(new Set(rows.filter((r) => out(r) === 'passed' && open(r)).map((r) => r.application_id)))}>Mark everyone who passed to admit</button>}</div>
        <table className="table"><thead><tr><th>Position</th><th>Name</th><th>Exam number</th><th>Score</th><th>Result</th><th>Decision</th></tr></thead><tbody>
          {rows.map((r, i) => {
            const o = out(r); const val = marked.has(r.application_id) ? 'admit' : r.app_status === 'waitlist' ? 'waitlist' : r.app_status === 'declined' ? 'declined' : '';
            return <tr key={r.candidate_id}><td>{pos[i] ?? '-'}</td><td><strong>{r.name}</strong>{r.late && <div className="muted small">Sent late from the candidate's computer</div>}{r.auto && <div className="muted small">Handed in when the exam was finished</div>}</td><td>{r.exam_no}</td><td>{r.pct === null ? '-' : `${r.pct}%`}</td>
              <td><span className={`dot ${DOT[o]}`} />{OUTCOME_WORD[o]}</td>
              <td>{r.app_status === 'admitted' ? 'Admitted' : canDecide ? <select aria-label={`Decision for ${r.name}`} value={val} onChange={(e) => decide(r, e.target.value)}><option value="">Undecided</option><option value="admit">Admit</option><option value="waitlist">Waitlist</option><option value="declined">Decline</option></select> : { new: 'Undecided', waitlist: 'Waitlist', declined: 'Declined' }[r.app_status] ?? r.app_status}</td></tr>;
          })}
          {rows.length === 0 && <tr><td colSpan={6}>Nobody was added to this exam.</td></tr>}
        </tbody></table>
        {!canDecide && <p className="muted small">The proprietor and the registrar decide who is admitted.</p>}
      </section>
      <Err msg={error} />{note && <p role="status">{note}</p>}
      {creds.length > 0 && <section className="card" style={{ marginTop: 12 }}><CredentialTable title="Parent logins, shown once" creds={creds} /></section>}
      {canDecide && toAdmit.length > 0 && (
        <section className="card" style={{ marginTop: 12 }}><h3>{`Admit ${toAdmit.length} candidate${toAdmit.length === 1 ? '' : 's'}`}</h3>
          <div className="two"><div><label htmlFor="ea-class">Into class</label><select id="ea-class" value={cls} onChange={(e) => setCls(e.target.value)}><option value="">Choose</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
            <div><label htmlFor="ea-first">First admission number</label><input id="ea-first" value={first} maxLength={40} placeholder="GF/2027/101" onChange={(e) => setFirst(e.target.value)} /></div></div>
          <label className="check"><input type="checkbox" checked={withLogin} onChange={(e) => setWithLogin(e.target.checked)} />Create the parents' logins</label>
          {!review ? <p><button className="btn primary" onClick={() => { if (!cls) { setError('Choose the class.'); return; } if ('error' in nums) { setError(nums.error); return; } setError(null); setReview(true); }}>Review and admit</button></p> : 'numbers' in nums && <>
            <table className="table"><thead><tr><th>Candidate</th><th>Admission number</th></tr></thead><tbody>{toAdmit.map((r, i) => <tr key={r.candidate_id}><td>{r.name}</td><td>{nums.numbers[i]}</td></tr>)}</tbody></table>
            <p className="muted small">Nothing is admitted until you confirm.</p><div className="row"><button className="btn primary" disabled={busy} onClick={confirmAdmit}>{busy ? 'Admitting...' : `Confirm and admit ${toAdmit.length}`}</button><button className="btn" onClick={() => setReview(false)}>Go back</button></div></>}
        </section>
      )}
      <section className="card" style={{ marginTop: 12 }}><h3>Tell the parents</h3>
        <p className="muted small">Write the wording once. {'{child}'}, {'{school}'}, {'{exam}'} and {'{score}'} are filled in for each candidate. It is kept on this computer.</p>
        <label htmlFor="em-pass">For those who passed</label><textarea id="em-pass" rows={3} value={texts.pass} onChange={(e) => saveTexts({ ...texts, pass: e.target.value })} />
        <label htmlFor="em-fail">For those below the pass mark</label><textarea id="em-fail" rows={3} value={texts.fail} onChange={(e) => saveTexts({ ...texts, fail: e.target.value })} />
        <label htmlFor="em-absent">For those who did not sit</label><textarea id="em-absent" rows={2} value={texts.absent} onChange={(e) => saveTexts({ ...texts, absent: e.target.value })} />
        <table className="table"><tbody>{rows.map((r) => <tr key={r.candidate_id}><td>{r.name}</td><td className="muted small">{msg(r).slice(0, 70)}...</td><td><a className="btn" target="_blank" rel="noreferrer" aria-label={`WhatsApp ${r.name}'s parent`} href={whatsappLink(r.parent_phone, msg(r))}>WhatsApp</a></td></tr>)}</tbody></table>
        <button className="btn" onClick={() => setPrinting(true)}>Print result letters</button>
      </section>
      {printing && <div className="cbt-printable" aria-label="Result letters">{rows.map((r) => (
        <div className="letter" key={r.candidate_id}><strong>{school?.name}</strong><p>{new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</p><p>To the parent or guardian of <strong>{r.name}</strong></p><p>{res.title} · Exam number {r.exam_no}</p><p>{msg(r)}</p></div>))}</div>}
    </div>
  );
}
