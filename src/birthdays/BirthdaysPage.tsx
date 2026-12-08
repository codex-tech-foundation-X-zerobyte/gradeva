import { useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { lagosDay } from '../fees/logic';
import { supabase } from '../lib/supabase';
import { loadStudents } from '../people/api';
import type { StudentRowData } from '../people/logic';
import { Err } from '../setup/shared';
import { birthdays } from './logic';

const dayText = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/** Birthdays today and this week. The principal or proprietor sends a greeting to the parents in the app. */
export function BirthdaysPage() {
  const { school } = useSchool();
  const [students, setStudents] = useState<StudentRowData[] | null>(null);
  const [error, setError] = useState<string | null>(null); const [note, setNote] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const today = lagosDay(new Date().toISOString());
  useEffect(() => { if (school) loadStudents(school.id).then(setStudents).catch(() => setError('Could not load the pupils. Check your connection and try again.')); }, [school]);
  if (error && !students) return <p role="alert" className="error">{error}</p>;
  if (!students) return <p>Loading...</p>;
  const b = birthdays(students, today);

  async function greet(ids?: string[]) {
    setBusy(true); setError(null); setNote(null);
    const { data, error: e } = await supabase.rpc('send_birthday_greetings', { p_school: school!.id, p_students: ids ?? null });
    setBusy(false);
    if (e) { setError('Could not send the greetings. Only the proprietor or principal can.'); return; }
    const n = Number(data ?? 0);
    setNote(n === 0 ? 'Those parents were already greeted today.' : `Greeting sent to the parents of ${n} pupil${n === 1 ? '' : 's'}.`);
  }
  const row = (x: ReturnType<typeof birthdays>['today'][number], withButton: boolean) => (
    <tr key={x.id + x.date}><td><strong>{x.name}</strong><div className="muted small">{x.className}{x.date !== today ? ` · ${dayText(x.date)}` : ''}</div></td><td>turns {x.turns}</td>
      <td>{withButton && <button className="btn" disabled={busy} onClick={() => greet([x.id])} aria-label={`Greet the parent of ${x.name}`}>Greet parent</button>}</td></tr>
  );
  return (
    <div>
      <div className="kpis" style={{ marginBottom: 16 }}>
        <div className="card kpi-card"><div><p className="muted small">Today</p><p className="kpi">{b.today.length}</p></div></div>
        <div className="card kpi-card"><div><p className="muted small">Next 7 days</p><p className="kpi">{b.soon.length}</p></div></div>
        <div className="card kpi-card"><div><p className="muted small">No date of birth yet</p><p className="kpi">{b.missing}</p></div></div>
      </div>
      <div className="two-col" style={{ marginTop: 0 }}>
        <section className="card"><h3>Today, {dayText(today)}</h3>
          <div className="table-wrap"><table className="table"><tbody>{b.today.map((x) => row(x, true))}{b.today.length === 0 && <tr><td>No birthdays today.</td></tr>}</tbody></table></div>
          {b.today.length > 0 && <button className="btn gold" disabled={busy} onClick={() => greet()}>{`Send greetings to ${b.today.length} parent${b.today.length === 1 ? '' : 's'}`}</button>}
          <Err msg={error} />{note && <p role="status">{note}</p>}</section>
        <section className="card"><h3>Next 7 days</h3>
          <div className="table-wrap"><table className="table"><tbody>{b.soon.map((x) => row(x, false))}{b.soon.length === 0 && <tr><td>No birthdays in the next 7 days.</td></tr>}</tbody></table></div></section>
      </div>
      <p className="muted small">A greeting goes to the parent in the app, from the school, once a year for each pupil. Pupils without a date of birth are not listed. Add it on the pupil's page, or in the import file.</p>
    </div>
  );
}
