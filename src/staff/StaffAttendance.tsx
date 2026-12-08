import { useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { daysAgo, localDate, summarise, type Mark } from '../attendance/logic';
import { useModules } from '../lib/modules';
import { ROLE_LABEL, type WorkspaceKey } from '../lib/roles';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';

interface Person { user_id: string; full_name: string | null; role: WorkspaceKey }
type StaffMark = Mark | 'leave';
const LABEL: Record<StaffMark, string> = { present: 'Present', late: 'Late', absent: 'Absent', leave: 'On leave' };

/** What is still unmarked, so the register is never saved half done. */
export const unmarked = (people: Person[], marks: Record<string, StaffMark>) => people.filter((p) => !marks[p.user_id]);

export function StaffAttendance() {
  const { school } = useSchool();
  const { off, ready } = useModules();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [day, setDay] = useState(localDate());
  const [marks, setMarks] = useState<Record<string, StaffMark>>({});
  const [onLeave, setOnLeave] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!school) return;
    supabase.from('members').select('user_id,full_name,role').eq('school_id', school.id).eq('active', true).order('full_name')
      .then(({ data }) => setPeople((data ?? []) as Person[]));
  }, [school?.id]);

  useEffect(() => {
    if (!school) return;
    let live = true; setMarks({}); setOnLeave(new Set());
    Promise.all([supabase.from('staff_attendance').select('user_id,status').eq('school_id', school.id).eq('day', day),
      supabase.from('staff_leave').select('user_id').eq('school_id', school.id).eq('status', 'approved').lte('from_day', day).gte('to_day', day)]).then(([a, l]) => {
      const saved = Object.fromEntries(((a.data ?? []) as { user_id: string; status: StaffMark }[]).map((r) => [r.user_id, r.status]));
      const leave = new Set(((l.data ?? []) as { user_id: string }[]).map((r) => r.user_id)); setOnLeave(leave);
      for (const u of leave) if (!saved[u]) saved[u] = 'leave'; // approved leave is marked for them, and can still be changed
      if (live) { setMarks((cur) => ({ ...saved, ...cur })); setNote(null); setError(null); } // what the person already clicked wins over a slow load
    });
    return () => { live = false; };
  }, [school?.id, day]);

  if (!people || !ready) return <p>Loading...</p>;
  if (off.includes('staff_attendance')) return <div className="card"><p>Staff attendance is switched off. The proprietor can switch it on under Modules.</p></div>;
  const s = summarise(Object.values(marks).filter((m): m is Mark => Boolean(m) && m !== 'leave')); const away = Object.values(marks).filter((m) => m === 'leave').length;

  async function save() {
    const missing = unmarked(people!, marks);
    if (missing.length) { setError(`Mark everyone first. ${missing.length} not marked yet.`); return; }
    setError(null); setNote(null);
    const { error: e } = await supabase.from('staff_attendance').upsert(people!.map((p) => ({ school_id: school!.id, user_id: p.user_id, day, status: marks[p.user_id] })), { onConflict: 'school_id,user_id,day' });
    if (e) { setError('Could not save the register. Try again.'); return; }
    setNote('Register saved.');
  }

  return (
    <div>
      <div className="kpis" style={{ marginBottom: 16 }}>
        {(['present', 'late', 'absent', 'leave'] as StaffMark[]).map((m) => (
          <div key={m} className="card kpi-card"><span className="kpi-ico"><i className={`dot ${m === 'present' ? 'ok' : m === 'late' ? 'warn' : m === 'leave' ? 'ok' : 'bad'}`} style={{ margin: 0 }} /></span><div><p className="muted small">{LABEL[m]}</p><p className="kpi">{m === 'leave' ? away : s[m]}</p></div></div>
        ))}
      </div>
      <div className="row"><input aria-label="Date" type="date" value={day} min={daysAgo(60)} max={localDate()} onChange={(e) => setDay(e.target.value)} style={{ maxWidth: 190 }} />
        <button className="btn" onClick={() => setMarks(Object.fromEntries(people.map((p) => [p.user_id, 'present' as Mark])))}>Mark everyone present</button></div>
      <section className="card">
        <div className="table-wrap"><table className="table"><tbody>
          {people.map((p) => (
            <tr key={p.user_id}>
              <td><span className="avatar" aria-hidden="true">{(p.full_name ?? '?').slice(0, 1).toUpperCase()}</span><strong>{p.full_name ?? 'Unnamed'}</strong><div className="muted small">{ROLE_LABEL[p.role]}{onLeave.has(p.user_id) ? ' · approved leave today' : ''}</div></td>
              <td className="row" style={{ justifyContent: 'flex-end' }}>
                {(['present', 'late', 'absent', 'leave'] as StaffMark[]).map((m) => (
                  <button key={m} className={marks[p.user_id] === m ? 'btn gold' : 'btn'} aria-pressed={marks[p.user_id] === m} aria-label={`${LABEL[m]}: ${p.full_name ?? 'Unnamed'}`} onClick={() => setMarks({ ...marks, [p.user_id]: m })}>{LABEL[m]}</button>
                ))}
              </td>
            </tr>
          ))}
        </tbody></table></div>
      </section>
      <Err msg={error} />
      {note && <p role="status">{note}</p>}
      <p><button className="btn gold" onClick={save}>Save register</button></p>
    </div>
  );
}
