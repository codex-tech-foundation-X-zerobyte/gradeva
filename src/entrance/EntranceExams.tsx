import { useCallback, useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { ExamScreen, type Exam } from '../cbt/CbtExams';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { EntranceCandidates } from './EntranceCandidates';
import { EntranceResults } from './EntranceResults';
import { suggestPrefix, validPrefix } from './logic';
import '../cbt/cbt.css';

export interface EntranceExam extends Exam { class_label: string; pass_mark: number; instructions: string | null; number_prefix: string }
const COLS = 'id,kind,class_id,subject,title,minutes,shuffle,code,state,scheduled_for,sent_target,sent_at,class_label,pass_mark,instructions,number_prefix';
const WORD = { draft: 'Draft', ready: 'Ready', live: 'Live now', finished: 'Finished' } as const; const DOT = { draft: 'warn', ready: 'ok', live: 'ok', finished: '' } as const;
const when = (s: string | null) => s ? new Date(s).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Not scheduled';
const localInput = (s: string | null) => { if (!s) return ''; const d = new Date(s); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

/** The proprietor, principal and registrar set an entrance exam, add candidates, run it, and decide who is admitted. */
export function EntranceExams({ role }: { role: string }) {
  const { school } = useSchool();
  const [exams, setExams] = useState<EntranceExam[] | null>(null); const [open, setOpen] = useState<string | null>(null); const [creating, setCreating] = useState(false);
  const load = useCallback(async () => {
    if (!school) return;
    const r = await supabase.from('cbt_exams').select(COLS).eq('school_id', school.id).eq('kind', 'entrance').order('created_at', { ascending: false });
    setExams((r.data ?? []) as EntranceExam[]);
  }, [school]);
  useEffect(() => { load(); }, [load]);
  if (!exams) return <p>Loading...</p>;
  const current = exams.find((x) => x.id === open);
  if (current) return <ExamTabs exam={current} role={role} back={() => { setOpen(null); load(); }} reload={load} />;
  return (
    <div>
      <section className="card"><div className="row" style={{ justifyContent: 'space-between' }}><h3 style={{ margin: 0 }}>Entrance exams</h3><button className="btn primary" onClick={() => setCreating(!creating)}>New entrance exam</button></div>
        <table className="table"><thead><tr><th>Exam</th><th>Class applying for</th><th>When</th><th>Pass mark</th><th>Status</th><th /></tr></thead><tbody>
          {exams.map((x) => <tr key={x.id}><td><strong>{x.title}</strong></td><td>{x.class_label}</td><td>{when(x.scheduled_for)}</td><td>{x.pass_mark}%</td><td><span className={`dot ${DOT[x.state]}`} />{WORD[x.state]}</td><td><button className="btn" aria-label={`Open ${x.title}`} onClick={() => setOpen(x.id)}>Open</button></td></tr>)}
          {exams.length === 0 && <tr><td colSpan={6}>No entrance exams yet. Press New entrance exam.</td></tr>}
        </tbody></table>
        <p className="muted small">Candidates are applicants for a place. Each gets an exam number and a PIN, and signs in on the school's computer exam page.</p>
      </section>
      {creating && <ExamForm onSaved={async (id) => { setCreating(false); await load(); setOpen(id); }} />}
    </div>
  );
}

/** The settings of an entrance exam: used to create one and to change it until it starts. */
function ExamForm({ exam, onSaved }: { exam?: EntranceExam; onSaved: (id: string) => void }) {
  const { school } = useSchool();
  const year = new Date().getFullYear() + (new Date().getMonth() >= 8 ? 1 : 0);
  const [f, setF] = useState({ title: exam?.title ?? '', label: exam?.class_label ?? '', when: localInput(exam?.scheduled_for ?? null), minutes: String(exam?.minutes ?? 60), pass: String(exam?.pass_mark ?? 50), instructions: exam?.instructions ?? '', prefix: exam?.number_prefix ?? suggestPrefix(school?.name ?? '', year), shuffle: exam?.shuffle ?? true });
  const [error, setError] = useState<string | null>(null); const [note, setNote] = useState<string | null>(null);
  const locked = exam && (exam.state === 'live' || exam.state === 'finished');
  async function save() {
    setError(null); setNote(null);
    const minutes = Number(f.minutes), pass = Number(f.pass);
    if (f.title.trim().length < 2) { setError('Give the exam a name, for example "JSS 1 Entrance Exam 2027".'); return; }
    if (!f.label.trim()) { setError('Write the class the candidates are applying for, for example JSS 1.'); return; }
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240) { setError('Minutes allowed must be between 5 and 240.'); return; }
    if (!Number.isInteger(pass) || pass < 1 || pass > 100) { setError('The pass mark must be between 1 and 100.'); return; }
    if (!exam && !validPrefix(f.prefix.trim())) { setError('The exam number prefix must be 2 to 30 letters, numbers, / or -. For example GF/ENT/2027.'); return; }
    const common = { title: f.title.trim(), class_label: f.label.trim(), minutes, pass_mark: pass, shuffle: f.shuffle, instructions: f.instructions.trim() || null, scheduled_for: f.when ? new Date(f.when).toISOString() : null };
    if (exam) {
      const r = await supabase.from('cbt_exams').update(common).eq('id', exam.id);
      if (r.error) { setError('Could not save. An exam that has started cannot be changed.'); return; }
      setNote('Settings saved.'); onSaved(exam.id); return;
    }
    const r = await supabase.from('cbt_exams').insert({ school_id: school!.id, kind: 'entrance', subject: 'Entrance exam', number_prefix: f.prefix.trim().toUpperCase(), ...common }).select('id').single();
    if (r.error || !r.data) { setError('Could not create the exam. Only the proprietor, principal and registrar can, and the Entrance exam switch must be on.'); return; }
    onSaved((r.data as { id: string }).id);
  }
  return (
    <section className="card" style={{ marginTop: 16 }}><h3>{exam ? 'Settings' : 'New entrance exam'}</h3>
      <label htmlFor="ee-title">Name of the exam</label><input id="ee-title" value={f.title} maxLength={100} disabled={locked} onChange={(e) => setF({ ...f, title: e.target.value })} />
      <div className="two"><div><label htmlFor="ee-class">Class they are applying for</label><input id="ee-class" value={f.label} maxLength={40} disabled={locked} onChange={(e) => setF({ ...f, label: e.target.value })} /></div>
        <div><label htmlFor="ee-when">Day and time</label><input id="ee-when" type="datetime-local" value={f.when} disabled={locked} onChange={(e) => setF({ ...f, when: e.target.value })} /></div></div>
      <div className="two"><div><label htmlFor="ee-min">Minutes allowed</label><input id="ee-min" inputMode="numeric" value={f.minutes} disabled={locked} onChange={(e) => setF({ ...f, minutes: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></div>
        <div><label htmlFor="ee-pass">Pass mark (%)</label><input id="ee-pass" inputMode="numeric" value={f.pass} disabled={locked} onChange={(e) => setF({ ...f, pass: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></div></div>
      {!exam && <><label htmlFor="ee-prefix">Exam number prefix</label><input id="ee-prefix" value={f.prefix} maxLength={30} onChange={(e) => setF({ ...f, prefix: e.target.value })} /><p className="muted small">Exam numbers are made from this: {f.prefix || 'GF/ENT/2027'}/001, /002 and so on. It cannot be changed later.</p></>}
      <label htmlFor="ee-ins">Instructions shown to candidates</label><textarea id="ee-ins" rows={3} maxLength={500} value={f.instructions} disabled={locked} onChange={(e) => setF({ ...f, instructions: e.target.value })} />
      <label className="check"><input type="checkbox" checked={f.shuffle} disabled={locked} onChange={(e) => setF({ ...f, shuffle: e.target.checked })} />Mix the questions and options for each candidate</label>
      <Err msg={error} />{note && <p role="status">{note}</p>}
      {!locked && <p><button className="btn primary" onClick={save}>{exam ? 'Save settings' : 'Save and add questions'}</button></p>}
    </section>
  );
}

type Tab = 'settings' | 'run' | 'candidates' | 'results';
function ExamTabs({ exam, role, back, reload }: { exam: EntranceExam; role: string; back: () => void; reload: () => void }) {
  const [tab, setTab] = useState<Tab>('run');
  const tabs: [Tab, string][] = [['settings', 'Settings'], ['run', 'Questions and run'], ['candidates', 'Candidates'], ['results', 'Results']];
  return (
    <div>
      <div className="row" role="tablist" aria-label="Entrance exam">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'btn primary' : 'btn'} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'settings' && <><div className="row" style={{ marginTop: 12 }}><button className="btn" onClick={back}>All entrance exams</button><strong>{exam.title}</strong></div><ExamForm exam={exam} onSaved={() => reload()} /></>}
      {tab === 'run' && <ExamScreen exam={exam} className={exam.class_label} back={back} reload={reload} />}
      {tab === 'candidates' && <EntranceCandidates exam={exam} />}
      {tab === 'results' && <EntranceResults exam={exam} role={role} />}
    </div>
  );
}
