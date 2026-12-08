import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { loadClasses, loadSubjects, type ClassLite } from '../results/api';
import { DAYS, friendlySlotError, gridOf, slotKey, timeText, validatePeriods, type Period, type Slot } from './logic';

async function loadPeriods(schoolId: string): Promise<Period[]> {
  const { data } = await supabase.from('timetable_periods').select('period,label,starts,ends,is_break').eq('school_id', schoolId).order('period');
  return (data ?? []) as Period[];
}
async function loadSlots(schoolId: string, by: { class_id?: string; teacher_id?: string }): Promise<Slot[]> {
  let q = supabase.from('timetable_slots').select('id,class_id,day,period,subject,teacher_id').eq('school_id', schoolId);
  if (by.class_id) q = q.eq('class_id', by.class_id); if (by.teacher_id) q = q.eq('teacher_id', by.teacher_id);
  const { data } = await q; return (data ?? []) as Slot[];
}

/** Days across, periods down. Break periods are shaded and have no lessons. */
function Grid({ periods, cell }: { periods: Period[]; cell: (day: number, p: Period) => React.ReactNode }) {
  return (
    <div className="sheet" style={{ overflowX: 'auto' }}><div className="table-wrap"><table className="table timetable"><thead><tr><th>Period</th>{DAYS.map((d) => <th key={d}>{d}</th>)}</tr></thead><tbody>
      {periods.map((p) => (
        <tr key={p.period} className={p.is_break ? 'tt-break' : undefined}>
          <th scope="row">{p.label || `Period ${p.period}`}<div className="muted small">{timeText(p.starts)} to {timeText(p.ends)}</div></th>
          {p.is_break ? <td colSpan={5} className="muted">Break</td> : DAYS.map((_, i) => <td key={i}>{cell(i + 1, p)}</td>)}</tr>))}
    </tbody></table></div></div>
  );
}

/** Principal and proprietor: set the periods, then fill each class's week. Saves as you choose. */
export function TimetableEditor() {
  const { school } = useSchool();
  const [periods, setPeriods] = useState<Period[] | null>(null); const [classes, setClasses] = useState<ClassLite[]>([]);
  const [teachers, setTeachers] = useState<{ user_id: string; full_name: string | null }[]>([]); const [subjects, setSubjects] = useState<string[]>([]);
  const [classId, setClassId] = useState(''); const [slots, setSlots] = useState<Slot[]>([]); const [err, setErr] = useState<string | null>(null);
  const [editPeriods, setEditPeriods] = useState(false);
  const reload = useCallback(async () => setPeriods(await loadPeriods(school!.id)), [school]);
  useEffect(() => { (async () => {
    await reload(); setClasses(await loadClasses(school!.id));
    const t = await supabase.from('members').select('user_id,full_name').eq('school_id', school!.id).eq('role', 'teacher'); setTeachers((t.data ?? []) as { user_id: string; full_name: string | null }[]);
    setSubjects([...new Set((await loadSubjects(school!.id)).map((s) => s.name))].sort());
  })(); }, [school, reload]);
  useEffect(() => { if (classId) loadSlots(school!.id, { class_id: classId }).then(setSlots); else setSlots([]); }, [school, classId]);
  const grid = useMemo(() => gridOf(slots), [slots]);
  if (!periods) return <p>Loading...</p>;
  async function save(day: number, period: number, subject: string, teacher: string) {
    setErr(null); const have = grid.get(slotKey(day, period));
    if (!subject) { if (have?.id) { const r = await supabase.from('timetable_slots').delete().eq('id', have.id); if (r.error) setErr(friendlySlotError(r.error.message)); else setSlots(slots.filter((s) => s.id !== have.id)); } return; }
    const row = { school_id: school!.id, class_id: classId, day, period, subject, teacher_id: teacher || null };
    const r = await supabase.from('timetable_slots').upsert(row, { onConflict: 'class_id,day,period' }).select('id,class_id,day,period,subject,teacher_id').single();
    if (r.error) { setErr(friendlySlotError(r.error.message)); return; }
    setSlots([...slots.filter((s) => !(s.day === day && s.period === period)), r.data as Slot]);
  }
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="card"><div className="row"><h3 style={{ margin: 0 }}>Periods</h3><button className="btn" onClick={() => setEditPeriods(!editPeriods)}>{editPeriods ? 'Close' : periods.length ? 'Change periods' : 'Set up periods'}</button></div>
        {periods.length === 0 && !editPeriods && <p className="muted">Start by setting up the school day: the periods, their times and the breaks.</p>}
        {editPeriods && <PeriodsEditor initial={periods} onSaved={() => { setEditPeriods(false); reload(); }} />}</section>
      {periods.length > 0 && (
        <section className="card no-print"><select aria-label="Class" value={classId} onChange={(e) => setClassId(e.target.value)} style={{ maxWidth: 260 }}><option value="">Choose a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          {classId && <>
            <Grid periods={periods} cell={(day, p) => { const s = grid.get(slotKey(day, p.period)); return (
              <div className="tt-cell"><select aria-label={`${DAYS[day - 1]} ${p.label || 'period ' + p.period} subject`} value={s?.subject ?? ''} onChange={(e) => save(day, p.period, e.target.value, s?.teacher_id ?? '')}>
                <option value="">-</option>{[...new Set([...subjects, ...(s?.subject ? [s.subject] : [])])].map((n) => <option key={n} value={n}>{n}</option>)}</select>
                {s && <select aria-label={`${DAYS[day - 1]} ${p.label || 'period ' + p.period} teacher`} value={s.teacher_id ?? ''} onChange={(e) => save(day, p.period, s.subject, e.target.value)}><option value="">No teacher</option>{teachers.map((t) => <option key={t.user_id} value={t.user_id}>{t.full_name ?? 'Teacher'}</option>)}</select>}</div>); }} />
            <div className="row"><button className="btn" onClick={() => window.print()}>Print</button></div></>}
          <Err msg={err} /></section>)}
    </div>
  );
}

function PeriodsEditor({ initial, onSaved }: { initial: Period[]; onSaved: () => void }) {
  const { school } = useSchool();
  const [rows, setRows] = useState<Period[]>(initial.length ? initial : [{ period: 1, label: '', starts: '08:00', ends: '08:40', is_break: false }]);
  const [err, setErr] = useState<string | null>(null);
  const set = (i: number, p: Partial<Period>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  async function save() {
    const bad = validatePeriods(rows); if (bad) { setErr(bad); return; }
    const removed = initial.filter((o) => !rows.some((r) => r.period === o.period)).map((o) => o.period);
    if (removed.length) { const used = await supabase.from('timetable_slots').select('id').eq('school_id', school!.id).in('period', removed); if ((used.data ?? []).length > 0) { setErr('A period you removed still has lessons. Clear those lessons first.'); return; } for (const n of removed) await supabase.from('timetable_periods').delete().eq('school_id', school!.id).eq('period', n); }
    const r = await supabase.from('timetable_periods').upsert(rows.map((x) => ({ ...x, school_id: school!.id, label: x.label.trim() })), { onConflict: 'school_id,period' });
    if (r.error) setErr('Could not save the periods.'); else onSaved();
  }
  return (
    <div>
      <div className="table-wrap"><table className="table"><thead><tr><th>#</th><th>Name</th><th>Starts</th><th>Ends</th><th>Break</th><th /></tr></thead><tbody>{rows.map((r, i) => (
        <tr key={r.period}><td>{r.period}</td><td><input aria-label={`Period ${r.period} name`} value={r.label} maxLength={30} onChange={(e) => set(i, { label: e.target.value })} /></td>
          <td><input type="time" aria-label={`Period ${r.period} starts`} value={r.starts.slice(0, 5)} onChange={(e) => set(i, { starts: e.target.value })} /></td>
          <td><input type="time" aria-label={`Period ${r.period} ends`} value={r.ends.slice(0, 5)} onChange={(e) => set(i, { ends: e.target.value })} /></td>
          <td><input type="checkbox" aria-label={`Period ${r.period} is a break`} checked={r.is_break} onChange={(e) => set(i, { is_break: e.target.checked })} /></td>
          <td><button className="btn" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</button></td></tr>))}</tbody></table></div>
      <div className="row">{rows.length < 12 && <button className="btn" onClick={() => { const last = rows[rows.length - 1]; setRows([...rows, { period: Math.max(0, ...rows.map((r) => r.period)) + 1, label: '', starts: last?.ends.slice(0, 5) ?? '08:00', ends: '', is_break: false }]); }}>Add a period</button>}
        <button className="btn gold" onClick={save}>Save periods</button></div><Err msg={err} />
    </div>
  );
}

/** Teacher: all the lessons they teach, across classes. */
export function MyTimetable() {
  const { school } = useSchool(); const { session } = useAuth();
  const [d, setD] = useState<{ periods: Period[]; slots: Slot[]; classes: ClassLite[] } | null>(null);
  useEffect(() => { (async () => setD({ periods: await loadPeriods(school!.id), slots: await loadSlots(school!.id, { teacher_id: session!.user.id }), classes: await loadClasses(school!.id) }))(); }, [school, session]);
  if (!d) return <p>Loading...</p>;
  if (d.periods.length === 0) return <div className="card"><p>The timetable has not been set up yet. Ask the school to set it up.</p></div>;
  const g = gridOf(d.slots);
  return (
    <div className="card"><h3>My timetable</h3>{d.slots.length === 0 && <p className="muted">No lessons have been given to you yet.</p>}
      <Grid periods={d.periods} cell={(day, p) => { const s = g.get(slotKey(day, p.period)); return s ? <div><strong>{s.subject}</strong><div className="muted small">{d.classes.find((c) => c.id === s.class_id)?.name}</div></div> : <span className="muted">-</span>; }} />
      <div className="row no-print"><button className="btn" onClick={() => window.print()}>Print</button></div></div>
  );
}

/** Parent and student: the week of each child's class. */
export function FamilyTimetable() {
  const { school } = useSchool();
  const [d, setD] = useState<{ periods: Period[]; kids: { id: string; full_name: string; class_id: string | null }[]; slots: Slot[] } | null>(null);
  useEffect(() => { (async () => {
    const k = await supabase.from('students').select('id,full_name,class_id').eq('school_id', school!.id); const kids = ((k.data ?? []) as { id: string; full_name: string; class_id: string | null }[]).filter((x) => x.class_id);
    const slots = (await Promise.all([...new Set(kids.map((x) => x.class_id!))].map((c) => loadSlots(school!.id, { class_id: c })))).flat();
    setD({ periods: await loadPeriods(school!.id), kids, slots });
  })(); }, [school]);
  if (!d) return <p>Loading...</p>;
  if (d.periods.length === 0 || d.slots.length === 0) return <div className="card"><p>The timetable has not been set up yet. Ask the school to set it up.</p></div>;
  const classes = [...new Set(d.kids.map((k) => k.class_id!))];
  return <div style={{ display: 'grid', gap: 16 }}>{classes.map((c) => { const g = gridOf(d.slots.filter((s) => s.class_id === c)); return (
    <div className="card" key={c}><h3>{d.kids.filter((k) => k.class_id === c).map((k) => k.full_name).join(' and ')}</h3>
      <Grid periods={d.periods} cell={(day, p) => <span>{g.get(slotKey(day, p.period))?.subject ?? '-'}</span>} /></div>); })}</div>;
}
