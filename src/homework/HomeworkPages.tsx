import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { loadAssignments, loadClasses, loadPupils, loadSubjects, type ClassLite } from '../results/api';
import { dueWord, sortHomework, validateHomework, type HomeworkRow } from '../timetable/logic';

const COLS = 'id,class_id,subject,title,details,due_date,created_at';
const todayText = () => new Date().toISOString().slice(0, 10);

/** Teacher: set homework for a class they teach, see how many have ticked it done. Parents are told automatically. */
export function TeacherHomework() {
  const { school } = useSchool(); const { session } = useAuth();
  const [classes, setClasses] = useState<ClassLite[] | null>(null); const [subjects, setSubjects] = useState<string[]>([]);
  const [classId, setClassId] = useState(''); const [rows, setRows] = useState<HomeworkRow[]>([]); const [done, setDone] = useState<Record<string, number>>({}); const [size, setSize] = useState(0);
  const [f, setF] = useState({ subject: '', title: '', details: '', due: '' }); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const [sure, setSure] = useState<string | null>(null);
  useEffect(() => { (async () => {
    const [all, asg, subs] = await Promise.all([loadClasses(school!.id), loadAssignments(school!.id, session!.user.id), loadSubjects(school!.id)]);
    setClasses(all.filter((c) => asg.some((a) => a.class_id === c.id))); setSubjects([...new Set(subs.map((s) => s.name))].sort());
  })(); }, [school, session]);
  const load = useCallback(async () => {
    if (!classId) return;
    const [h, p] = await Promise.all([supabase.from('homework').select(COLS).eq('school_id', school!.id).eq('class_id', classId), loadPupils(school!.id, classId)]);
    const list = (h.data ?? []) as HomeworkRow[]; setRows(sortHomework(list, todayText())); setSize(p.length);
    const d = await supabase.from('homework_done').select('homework_id,student_id').in('homework_id', list.map((x) => x.id));
    const counts: Record<string, number> = {}; for (const x of (d.data ?? []) as { homework_id: string }[]) counts[x.homework_id] = (counts[x.homework_id] ?? 0) + 1; setDone(counts);
  }, [school, classId]);
  useEffect(() => { load(); }, [load]);
  if (!classes) return <p>Loading...</p>;
  if (classes.length === 0) return <div className="card"><p>You have no classes yet. Ask the school to assign you to a class.</p></div>;
  async function add(e: FormEvent) {
    e.preventDefault(); setErr(null); setMsg(null);
    const bad = validateHomework({ classId, subject: f.subject, title: f.title, due: f.due }); if (bad) { setErr(bad); return; }
    const { error } = await supabase.from('homework').insert({ school_id: school!.id, class_id: classId, subject: f.subject.trim(), title: f.title.trim(), details: f.details.trim() || null, due_date: f.due });
    if (error) setErr(error.message.includes('past') ? 'The due date cannot be in the past.' : 'Could not set the homework. You can only set it for your own classes.'); else { setF({ subject: f.subject, title: '', details: '', due: '' }); setMsg('Homework set. Parents have been told.'); load(); }
  }
  async function remove(id: string) { const { error } = await supabase.from('homework').delete().eq('id', id); setSure(null); if (error) setErr('Could not remove it.'); else load(); }
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="card"><select aria-label="Class" value={classId} onChange={(e) => { setClassId(e.target.value); setMsg(null); }} style={{ maxWidth: 260 }}><option value="">Choose a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></section>
      {classId && (<>
        <form className="card" onSubmit={add} noValidate><h3>Set homework</h3>
          <div className="two"><label>Subject<input list="hw-subjects" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} maxLength={60} /></label><datalist id="hw-subjects">{subjects.map((s) => <option key={s} value={s} />)}</datalist>
            <label>Due on<input type="date" value={f.due} min={todayText()} onChange={(e) => setF({ ...f, due: e.target.value })} /></label></div>
          <label>What to do<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={120} placeholder="Page 40, questions 1 to 10" /></label>
          <label>More details (optional)<textarea rows={2} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} maxLength={1000} /></label>
          <div className="row"><button className="btn gold">Set homework</button></div><Err msg={err} />{msg && <p role="status">{msg}</p>}</form>
        <section className="card"><h3>Set so far</h3>{rows.length === 0 ? <p className="muted">Nothing yet.</p> : (
          <div className="table-wrap"><table className="table"><tbody>{rows.map((r) => (<tr key={r.id}><td><strong>{r.subject}</strong>: {r.title}{r.details && <div className="muted small">{r.details}</div>}</td><td>{dueWord(r.due_date, todayText())}</td><td>{done[r.id] ?? 0} of {size} done</td>
            <td>{sure === r.id ? <><button className="btn gold" onClick={() => remove(r.id)}>Yes, remove</button> <button className="btn" onClick={() => setSure(null)}>Keep</button></> : <button className="btn" onClick={() => setSure(r.id)}>Remove</button>}</td></tr>))}</tbody></table></div>)}</section></>)}
    </div>
  );
}

/** Parent and student: the homework for each child's class, with a tick when it is done. */
export function FamilyHomework() {
  const { school } = useSchool();
  const [d, setD] = useState<{ kids: { id: string; full_name: string; class_id: string | null }[]; rows: HomeworkRow[]; done: Set<string> } | null>(null); const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    const k = await supabase.from('students').select('id,full_name,class_id').eq('school_id', school!.id);
    const h = await supabase.from('homework').select(COLS).eq('school_id', school!.id);
    const dn = await supabase.from('homework_done').select('homework_id,student_id');
    setD({ kids: ((k.data ?? []) as { id: string; full_name: string; class_id: string | null }[]).filter((x) => x.class_id), rows: sortHomework((h.data ?? []) as HomeworkRow[], todayText()), done: new Set(((dn.data ?? []) as { homework_id: string; student_id: string }[]).map((x) => `${x.homework_id}:${x.student_id}`)) });
  }, [school]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <p>Loading...</p>;
  async function toggle(hw: string, kid: string, isDone: boolean) {
    setErr(null);
    const r = isDone ? await supabase.from('homework_done').delete().eq('homework_id', hw).eq('student_id', kid) : await supabase.from('homework_done').insert({ homework_id: hw, student_id: kid });
    if (r.error) setErr('Could not save that. Please try again.'); else load();
  }
  if (d.kids.length === 0 || d.rows.length === 0) return <div className="card"><p>No homework has been set.</p></div>;
  return (
    <div style={{ display: 'grid', gap: 16 }}>{d.kids.map((k) => { const mine = d.rows.filter((r) => r.class_id === k.class_id); return (
      <section className="card" key={k.id}><h3>{k.full_name}</h3>{mine.length === 0 ? <p className="muted">No homework for this class.</p> : (
        <div className="table-wrap"><table className="table"><tbody>{mine.map((r) => { const isDone = d.done.has(`${r.id}:${k.id}`); return (
          <tr key={r.id}><td><strong>{r.subject}</strong>: {r.title}{r.details && <div className="muted small">{r.details}</div>}</td><td>{dueWord(r.due_date, todayText())}</td>
            <td><button className={isDone ? 'btn' : 'btn gold'} aria-label={`${isDone ? 'Undo done' : 'Mark done'}: ${k.full_name}, ${r.title}`} onClick={() => toggle(r.id, k.id, isDone)}>{isDone ? 'Done. Undo' : 'Mark done'}</button></td></tr>); })}</tbody></table></div>)}</section>); })}<Err msg={err} /></div>
  );
}
