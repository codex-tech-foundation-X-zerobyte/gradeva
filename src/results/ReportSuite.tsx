import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { loadAssignments, loadClasses, loadPupils, loadScores, loadTerm, type ClassLite, type Pupil, type ScoreRow, type TermInfo } from './api';
import { decidePromotion, RATING_ITEMS, RATING_WORDS, TEMPLATES, type Decision, type Template } from './logic';

/** Teacher: behaviour and skills ratings, 1 to 5, for the pupils in their class. */
export function Behaviour() {
  const { school } = useSchool(); const { session } = useAuth();
  const [term, setTerm] = useState<TermInfo | null>(null);
  const [classes, setClasses] = useState<ClassLite[] | null>(null);
  const [classId, setClassId] = useState(''); const [pupils, setPupils] = useState<Pupil[]>([]);
  const [r, setR] = useState<Record<string, Record<string, number>>>({});
  const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { (async () => {
    const [t, all, asg] = await Promise.all([loadTerm(school!.id), loadClasses(school!.id), loadAssignments(school!.id, session!.user.id)]);
    setTerm(t); setClasses(all.filter((c) => asg.some((a) => a.class_id === c.id)));
  })(); }, [school, session]);
  useEffect(() => { if (!classId || !term) return; (async () => {
    let p; try { p = await loadPupils(school!.id, classId); } catch { setErr('Could not load the pupils. Check your connection and try again.'); return; }
    setPupils(p);
    const { data } = await supabase.from('report_ratings').select('student_id,item,rating').eq('session', term.session).eq('term', term.term).in('student_id', p.map((x) => x.id));
    const m: Record<string, Record<string, number>> = {};
    for (const x of (data ?? []) as { student_id: string; item: string; rating: number }[]) (m[x.student_id] ??= {})[x.item] = x.rating;
    setR(m); setMsg(null);
  })(); }, [school, classId, term]);
  if (!classes) return <p>Loading...</p>;
  if (!term) return <div className="card"><p>The school has not set the current session and term yet.</p></div>;
  if (classes.length === 0) return <div className="card"><p>You have no classes yet. Ask the school to assign you to a class.</p></div>;
  async function save() {
    setErr(null); setMsg(null);
    for (const p of pupils) {
      const ratings = r[p.id]; if (!ratings || Object.keys(ratings).length === 0) continue;
      const { error } = await supabase.rpc('save_ratings', { p_student: p.id, p_session: term!.session, p_term: term!.term, p_ratings: ratings });
      if (error) { setErr(`Could not save ${p.full_name}'s ratings.`); return; }
    }
    setMsg('Ratings saved. They appear on the report card.');
  }
  return (
    <div className="card">
      <select aria-label="Class" value={classId} onChange={(e) => setClassId(e.target.value)} className="w-260"><option value="">Choose a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      {pupils.length > 0 && (<>
        <p className="muted small">1 is poor and 5 is excellent. Leave blank to skip.</p>
        <div className="scroll-x"><table className="table"><thead><tr><th>Pupil</th>{RATING_ITEMS.map((i) => <th key={i}>{i}</th>)}</tr></thead><tbody>
          {pupils.map((p) => <tr key={p.id}><td>{p.full_name}</td>{RATING_ITEMS.map((i) => (
            <td key={i}><select aria-label={`${p.full_name} ${i}`} value={r[p.id]?.[i] ?? ''} onChange={(e) => setR({ ...r, [p.id]: { ...(r[p.id] ?? {}), ...(e.target.value ? { [i]: Number(e.target.value) } : {}) } })}>
              <option value="">-</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} {RATING_WORDS[n]}</option>)}</select></td>))}</tr>)}
        </tbody></table></div>
        <div className="row"><button className="btn primary" onClick={save}>Save ratings</button></div></>)}
      <Err msg={err} />{msg && <p role="status">{msg}</p>}
    </div>
  );
}

const WORD: Record<Decision, string> = { promote: 'Promote', repeat: 'Repeat', review: 'Principal decides' };
const DOT: Record<Decision, string> = { promote: 'ok', repeat: 'bad', review: 'warn' };

/** Proprietor and principal: set the rule, review the class, then promote or graduate. */
export function Promotion() {
  const { school } = useSchool();
  const [term, setTerm] = useState<TermInfo | null>(null);
  const [classes, setClasses] = useState<ClassLite[] | null>(null);
  const [from, setFrom] = useState(''); const [to, setTo] = useState('');
  const [pass, setPass] = useState('50'); const [core, setCore] = useState(true);
  const [pupils, setPupils] = useState<Pupil[]>([]); const [scores, setScores] = useState<ScoreRow[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { (async () => { const [t, c] = await Promise.all([loadTerm(school!.id), loadClasses(school!.id)]); setTerm(t); setClasses(c); })(); }, [school]);
  useEffect(() => { if (!from || !term) return; (async () => {
    try {
      const [p, s] = await Promise.all([loadPupils(school!.id, from), loadScores(school!.id, term, from)]);
      setPupils(p); setScores(s.filter((x) => x.status === 'approved')); setMsg(null); setErr(null);
    } catch { setErr('Could not load the class. Check your connection and try again.'); }
  })(); }, [school, from, term]);
  const rule = useMemo(() => ({ passMark: Number(pass) || 0, mustPass: core ? ['English', 'Maths'] : [] }), [pass, core]);
  const rows = useMemo(() => pupils.map((p) => {
    const mine = scores.filter((x) => x.student_id === p.id).map((x) => ({ subject: x.subject, total: x.ca + x.exam }));
    return { p, ...decidePromotion(rule, mine) };
  }), [pupils, scores, rule]);
  useEffect(() => { setPicked(new Set(rows.filter((x) => x.decision === 'promote').map((x) => x.p.id))); }, [rows]);
  if (!classes) return <p>Loading...</p>;
  if (!term) return <div className="card"><p>The school has not set the current session and term yet.</p></div>;
  const next = classes.find((_, i) => classes[i - 1]?.id === from);
  async function run() {
    setErr(null); setMsg(null);
    if (picked.size === 0) { setErr('Choose at least one pupil.'); return; }
    if (to === '') { setErr('Choose the class to move them to, or Graduate.'); return; }
    const { data, error } = await supabase.rpc('promote_students', { p_ids: [...picked], p_to: to === 'graduate' ? null : to });
    if (error) setErr('Could not promote. Check you are the proprietor or principal.'); else { setMsg(`${data} pupil(s) ${to === 'graduate' ? 'graduated' : 'promoted'}.`); setFrom(''); setPupils([]); }
  }
  return (
    <div className="stack-16">
      <section className="card"><h3>Rule</h3>
        <div className="two"><div><label>Pass mark (average)<input aria-label="Pass mark" inputMode="numeric" value={pass} onChange={(e) => setPass(e.target.value.replace(/\D/g, '').slice(0, 3))} /></label></div>
          <div><label className="check"><input type="checkbox" checked={core} onChange={(e) => setCore(e.target.checked)} />Must also pass English and Maths</label></div></div>
        <p className="muted small">Uses approved scores for {term.session}, term {term.term}. A pupil up to 3 marks under the pass mark is left for the principal to decide.</p></section>
      <section className="card"><h3>Review</h3>
        <select aria-label="Class to review" value={from} onChange={(e) => { setFrom(e.target.value); setTo(''); }} className="w-260"><option value="">Choose a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        {from && rows.length === 0 && <p className="muted">No active pupils in this class.</p>}
        {rows.length > 0 && (<>
          <table className="table"><thead><tr><th /><th>Pupil</th><th>Average</th><th>Result</th></tr></thead><tbody>
            {rows.map((x) => <tr key={x.p.id}><td><input type="checkbox" aria-label={`Select ${x.p.full_name}`} checked={picked.has(x.p.id)} onChange={(e) => { const n = new Set(picked); if (e.target.checked) n.add(x.p.id); else n.delete(x.p.id); setPicked(n); }} /></td>
              <td>{x.p.full_name}</td><td>{x.average}</td><td><span className={`dot ${DOT[x.decision]}`} />{WORD[x.decision]}</td></tr>)}
          </tbody></table>
          <label>Move the selected pupils to
            <select aria-label="Move to" value={to} onChange={(e) => setTo(e.target.value)}><option value="">Choose</option>{next && <option value={next.id}>{next.name} (next class)</option>}
              {classes.filter((c) => c.id !== from && c.id !== next?.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value="graduate">Graduate (leave the school)</option></select></label>
          <div className="row"><button className="btn primary" onClick={run}>Promote {picked.size} pupil(s)</button></div></>)}
        <Err msg={err} />{msg && <p role="status">{msg}</p>}</section>
    </div>
  );
}

/** Proprietor and principal: pick one of three report card layouts. */
export function ReportLayout() {
  const { school } = useSchool();
  const [cur, setCur] = useState<Template | null>(null); const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { supabase.from('schools').select('report_template').eq('id', school!.id).single().then(({ data }) => setCur((data?.report_template as Template) ?? 'classic')); }, [school]);
  if (!cur) return <p>Loading...</p>;
  async function pick(t: Template) {
    const { error } = await supabase.from('schools').update({ report_template: t }).eq('id', school!.id);
    if (error) setMsg('Could not change the layout.'); else { setCur(t); setMsg('Layout saved. New and old report cards use it.'); }
  }
  return (
    <div className="kpis">{TEMPLATES.map((t) => (
      <section key={t.key} className="card"><h3>{t.name}</h3><p className="muted">{t.about}</p>
        {cur === t.key ? <p><span className="dot ok" />In use</p> : <button className="btn" onClick={() => pick(t.key)}>Use {t.name}</button>}</section>))}
      {msg && <p role="status">{msg}</p>}</div>
  );
}
