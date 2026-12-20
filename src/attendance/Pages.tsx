import { useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useSchool } from '../auth/SchoolContext';
import { loadKids, type Kid } from '../fees/api';
import { saveOrQueue, withCache } from '../lib/offline';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { loadAssignments, loadClasses, loadPupils, type ClassLite, type Pupil } from '../results/api';
import { daysAgo, localDate, percentFromCounts, summarise, type Mark, type OverviewData } from './logic';

const LABEL: Record<Mark, string> = { present: 'Present', late: 'Late', absent: 'Absent' };

export function Register() {
  const { school } = useSchool();
  const { session } = useAuth();
  const [classes, setClasses] = useState<ClassLite[] | null>(null);
  const [classId, setClassId] = useState('');
  const [day, setDay] = useState(localDate());
  const [pupils, setPupils] = useState<Pupil[]>([]);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [all, asg] = await Promise.all([withCache(session!.user.id, `classes:${school!.id}`, () => loadClasses(school!.id)), withCache(session!.user.id, `assign:${school!.id}`, () => loadAssignments(school!.id, session!.user.id))]);
      setClasses(all.filter((c) => asg.some((a) => a.class_id === c.id)));
    })();
  }, [school, session]);

  const uid = session?.user.id;
  useEffect(() => {
    if (!classId || !uid) return;
    let live = true; // a quick change of class or date must not let the old answer land on the new screen
    setMarks({});
    (async () => {
      const p = await withCache(uid, `pupils:${classId}`, () => loadPupils(school!.id, classId));
      if (!live) return;
      setPupils(p); setNote(null); // show the pupils now; the marks already saved for today follow when the server answers
      const { data } = await supabase.from('attendance').select('student_id,status').eq('class_id', classId).eq('day', day);
      if (!live) return;
      const saved = Object.fromEntries(((data ?? []) as { student_id: string; status: Mark }[]).map((r) => [r.student_id, r.status]));
      setMarks((mine) => ({ ...saved, ...mine })); // what the teacher has tapped meanwhile wins
    })();
    return () => { live = false; };
  }, [school, uid, classId, day]);

  if (!classes) return <p>Loading...</p>;
  if (classes.length === 0) return <div className="card"><p>You have no classes yet. Ask the school to assign you to a class.</p></div>;
  const s = summarise(Object.values(marks));

  async function save() {
    const missing = pupils.filter((p) => !marks[p.id]);
    if (missing.length) { setError(`Mark every pupil first. ${missing.length} not marked yet.`); return; }
    setError(null);
    const r = await saveOrQueue(session!.user.id, `Register ${day}`, 'attendance', pupils.map((p) => ({ school_id: school!.id, student_id: p.id, class_id: classId, day, status: marks[p.id] })), 'student_id,day');
    window.dispatchEvent(new Event('gradeva-queue'));
    if (r === 'saved') setNote('Register saved. Parents of absent pupils are notified.');
    else if (r === 'queued') setNote('Saved on this phone, waiting to sync. It will send when you are back online.');
    else if (r === 'full') setError('Could not save: this phone has no space left. Free some space and try again.');
    else setError('Could not save the register.');
  }

  return (
    <div>
      <div className="row">
        <select aria-label="Class" value={classId} onChange={(e) => setClassId(e.target.value)} className="w-240"><option value="">Choose a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <input aria-label="Date" type="date" value={day} max={localDate()} onChange={(e) => setDay(e.target.value)} className="w-190" />
      </div>
      {classId && (
        <div className="card">
          <div className="row"><button className="btn" onClick={() => setMarks(Object.fromEntries(pupils.map((p) => [p.id, 'present' as Mark])))}>Mark everyone present</button>
            <span className="muted small">{s.present} present, {s.late} late, {s.absent} absent</span></div>
          <table className="table"><tbody>
            {pupils.map((p) => (
              <tr key={p.id}><td><strong>{p.full_name}</strong></td>
                <td className="row nowrap">{(['present', 'late', 'absent'] as Mark[]).map((m) => (
                  <button key={m} type="button" aria-pressed={marks[p.id] === m} className={marks[p.id] === m ? 'btn primary' : 'btn'} onClick={() => setMarks({ ...marks, [p.id]: m })}>{LABEL[m]}</button>))}</td></tr>
            ))}
            {pupils.length === 0 && <tr><td>No pupils in this class yet.</td></tr>}
          </tbody></table>
          <Err msg={error} />{note && <p role="status">{note}</p>}
          <button className="btn primary" onClick={save}>Save register</button>
        </div>
      )}
    </div>
  );
}

export function Overview() {
  const { school } = useSchool();
  const [d, setD] = useState<{ classes: ClassLite[]; data: OverviewData } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      // The server adds up the last 30 days (thousands of marks for a school) and sends only the totals.
      const [classes, res] = await Promise.all([loadClasses(school!.id), supabase.rpc('attendance_overview', { p_school: school!.id, p_days: 30 })]);
      if (!live) return;
      if (res.error || !res.data) { setError('Could not load the attendance overview. Check your connection and try again.'); return; }
      setError(null); setD({ classes, data: res.data as OverviewData });
    })();
    return () => { live = false; };
  }, [school]);
  if (error) return <div className="card"><Err msg={error} /></div>;
  if (!d) return <p>Loading...</p>;
  const counts = new Map(d.data.classes.map((c) => [c.class_id, c]));
  return (
    <div className="stack-16">
      <div className="card"><h3>Last 30 days, by class</h3><table className="table"><tbody>
        {d.classes.map((c) => { const pct = counts.has(c.id) ? percentFromCounts(counts.get(c.id)!) : null;
          return <tr key={c.id}><td><strong>{c.name}</strong></td><td className="half">{pct === null ? <span className="muted">No register yet</span> : <div className="bar"><i style={{ width: `${pct}%` }} /></div>}</td><td>{pct === null ? '' : `${pct}%`}</td></tr>; })}
      </tbody></table></div>
      <div className="card"><h3>Often absent (3 or more days)</h3><table className="table"><tbody>
        {d.data.often.map((x) => <tr key={x.student_id}><td>{x.full_name}</td><td>{d.classes.find((c) => c.id === x.class_id)?.name}</td><td>{x.days} days</td></tr>)}
        {d.data.often.length === 0 && <tr><td>No one yet.</td></tr>}
      </tbody></table></div>
    </div>
  );
}

export function MyAttendance() {
  const { school } = useSchool();
  const [kids, setKids] = useState<Kid[] | null>(null);
  const [rows, setRows] = useState<{ student_id: string; day: string; status: Mark }[]>([]);
  useEffect(() => {
    (async () => {
      const k = await loadKids(school!.id);
      const { data } = await supabase.from('attendance').select('student_id,day,status').in('student_id', k.map((x) => x.id)).gte('day', daysAgo(90)).order('day', { ascending: false });
      setKids(k); setRows((data ?? []) as { student_id: string; day: string; status: Mark }[]);
    })();
  }, [school]);
  if (!kids) return <p>Loading...</p>;
  if (kids.length === 0) return <div className="card"><p>No pupil is linked to your account yet.</p></div>;
  return (
    <div className="stack-12">
      {kids.map((k) => { const mine = rows.filter((r) => r.student_id === k.id); const s = summarise(mine.map((r) => r.status)); return (
        <div className="card" key={k.id}><strong>{k.full_name}</strong><div className="muted small">Last 90 days</div>
          <p className="kpi">{s.percent === null ? '-' : `${s.percent}%`}</p><p className="small">{s.present} present, {s.late} late, {s.absent} absent</p>
          <table className="table"><tbody>{mine.slice(0, 15).map((r) => <tr key={r.day}><td>{new Date(r.day).toLocaleDateString('en-GB')}</td><td>{LABEL[r.status]}</td></tr>)}</tbody></table></div>); })}
    </div>
  );
}
