import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useSchool } from '../auth/SchoolContext';
import { localDate } from '../attendance/logic';
import { supabase } from '../lib/supabase';
import { loadClasses, loadSubjects, type ClassLite } from '../results/api';
import { Err } from '../setup/shared';
import { askAi, useAi } from '../ai/api';
import { AiNotice } from '../ai/AiNotice';
import { splitPlan } from '../../supabase/functions/_shared/ai';

/** The Monday of the week a date falls in (Monday to Sunday weeks), as yyyy-mm-dd. */
export function mondayOf(day: string): string {
  const d = new Date(`${day}T12:00:00Z`); const back = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - back); return d.toISOString().slice(0, 10);
}
export const addWeeks = (monday: string, n: number) => { const d = new Date(`${monday}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 7 * n); return d.toISOString().slice(0, 10); };
export interface Plan { id: string; user_id: string; class_id: string; subject: string; week_of: string; topic: string; objectives: string; activities: string; materials: string; assessment: string; status: 'draft' | 'sent' | 'seen'; principal_note: string | null }
const WORD = { draft: 'Draft', sent: 'Waiting', seen: 'Seen' } as const; const DOT = { draft: 'warn', sent: 'warn', seen: 'ok' } as const;
const blank = { class_id: '', subject: '', topic: '', objectives: '', activities: '', materials: '', assessment: '' };
const wk = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Who has not sent a plan this week: every teacher assigned to a class who has no sent or seen plan for it. */
export function missingPlans(assigns: { user_id: string; class_id: string }[], plans: Pick<Plan, 'user_id' | 'class_id' | 'status'>[]): { user_id: string; class_id: string }[] {
  const seen = new Set<string>(); const out: { user_id: string; class_id: string }[] = [];
  for (const a of assigns) {
    const k = a.user_id + '|' + a.class_id; if (seen.has(k)) continue; seen.add(k);
    if (!plans.some((p) => p.user_id === a.user_id && p.class_id === a.class_id && p.status !== 'draft')) out.push(a);
  }
  return out;
}

/** Teachers write a weekly plan and send it to the principal. The principal and proprietor see every plan for the week and mark them seen. */
export function LessonPlans({ role }: { role: string }) {
  const { school } = useSchool(); const { session } = useAuth(); const me = session?.user.id;
  const reviewer = role === 'owner' || role === 'principal';
  const thisMonday = mondayOf(localDate()); const [week, setWeek] = useState(addWeeks(thisMonday, 0));
  const [plans, setPlans] = useState<Plan[] | null>(null); const [classes, setClasses] = useState<ClassLite[]>([]); const [subjects, setSubjects] = useState<{ section: string; name: string }[]>([]);
  const [assigns, setAssigns] = useState<{ user_id: string; class_id: string }[]>([]); const [names, setNames] = useState<Record<string, string>>({});
  const [f, setF] = useState(blank); const [editing, setEditing] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({}); const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null);
  const { status: ai, refresh: refreshAi } = useAi(); const [aiBusy, setAiBusy] = useState(false);

  const load = useCallback(async () => {
    if (!school) return;
    const [p, c, s, a, m] = await Promise.all([supabase.from('lesson_plans').select('id,user_id,class_id,subject,week_of,topic,objectives,activities,materials,assessment,status,principal_note').eq('school_id', school.id).eq('week_of', week).order('topic'),
      loadClasses(school.id), loadSubjects(school.id), supabase.from('teacher_assignments').select('user_id,class_id').eq('school_id', school.id), supabase.from('members').select('user_id,full_name').eq('school_id', school.id)]);
    setPlans((p.data ?? []) as Plan[]); setClasses(c); setSubjects(s); setAssigns((a.data ?? []) as { user_id: string; class_id: string }[]);
    setNames(Object.fromEntries(((m.data ?? []) as { user_id: string; full_name: string | null }[]).map((x) => [x.user_id, x.full_name ?? 'Unnamed'])));
  }, [school, week]);
  useEffect(() => { load(); }, [load]);
  if (!plans) return <p>Loading...</p>;
  const myClassIds = new Set(assigns.filter((a) => a.user_id === me).map((a) => a.class_id));
  const myClasses = classes.filter((c) => myClassIds.has(c.id)); const cls = (id: string) => classes.find((c) => c.id === id);
  const sectionOf = cls(f.class_id)?.section; const subjectChoices = [...new Set(subjects.filter((s) => s.section === sectionOf).map((s) => s.name))];
  const mine = plans.filter((p) => p.user_id === me); const set = (k: keyof typeof blank, v: string) => setF({ ...f, [k]: v });

  async function draftWithAi() {
    if (!f.class_id || !f.subject.trim() || !f.topic.trim()) { setError('Choose the class and the subject and write the topic first. The draft is built from them.'); setMsg(null); return; }
    setError(null); setMsg(null); setAiBusy(true);
    const r = await askAi(school!.id, 'lesson_plan', { class_name: cls(f.class_id)?.name, subject: f.subject.trim(), topic: f.topic.trim() });
    setAiBusy(false); refreshAi();
    if ('error' in r) { setError(r.error); return; }
    const parts = splitPlan(r.text);
    if (!parts.objectives && !parts.activities && !parts.materials && !parts.assessment) { setError('The draft came back in a shape we could not read. Try again.'); return; }
    setF((x) => ({ ...x, ...parts })); setMsg(r.cached ? 'Draft added from the shared library (no AI use spent). Read it and change what you need before you save.' : r.backup ? 'Draft added (drafted by backup AI — check carefully). Read it and change what you need before you save.' : 'Draft added to the boxes below. Read it and change what you need before you save.');
  }

  async function save(send: boolean) {
    if (!f.class_id || !f.subject.trim() || !f.topic.trim()) { setError('Choose the class, the subject and write the topic.'); setMsg(null); return; }
    setError(null); setMsg(null);
    const body = { school_id: school!.id, class_id: f.class_id, subject: f.subject.trim(), week_of: week, topic: f.topic.trim(), objectives: f.objectives, activities: f.activities, materials: f.materials, assessment: f.assessment, status: send ? 'sent' : 'draft' };
    const r = editing ? await supabase.from('lesson_plans').update(body).eq('id', editing) : await supabase.from('lesson_plans').insert(body);
    if (r.error) { setError(r.error.message.includes('duplicate') ? 'You already have a plan for this class and subject this week. Open it from the list to change it.' : 'Could not save the plan. Check that you teach this class.'); return; }
    setMsg(send ? 'Plan sent to the principal.' : 'Draft saved.'); setF(blank); setEditing(null); load();
  }
  function edit(p: Plan) { setEditing(p.id); setF({ class_id: p.class_id, subject: p.subject, topic: p.topic, objectives: p.objectives, activities: p.activities, materials: p.materials, assessment: p.assessment }); setMsg(null); setError(null); }
  async function remove(p: Plan) { if (!window.confirm('Delete this draft?')) return; const { error: e } = await supabase.from('lesson_plans').delete().eq('id', p.id); if (e) setError('Could not delete it.'); else load(); }
  async function seen(p: Plan) {
    const { error: e } = await supabase.rpc('mark_plan_seen', { p_id: p.id, p_note: notes[p.id] || null });
    if (e) setError('Could not mark it seen.'); else { setMsg('Marked seen. The teacher has been told.'); load(); }
  }
  const missing = missingPlans(assigns, plans);

  return (
    <div>
      <div className="row"><button className="btn" onClick={() => setWeek(addWeeks(week, -1))}>Earlier week</button><strong>Week of {wk(week)}</strong><button className="btn" onClick={() => setWeek(addWeeks(week, 1))}>Later week</button></div>
      <div className="two-col ai-start">
        {(myClasses.length > 0 || !reviewer) && (
          <section className="card"><h3>{editing ? 'Change the plan' : 'Lesson plan'}</h3>
            {myClasses.length === 0 && <p>You are not assigned to a class yet. Ask the proprietor.</p>}
            <div className="row">
              <label>Class<select aria-label="Class" value={f.class_id} onChange={(e) => setF({ ...f, class_id: e.target.value, subject: '' })} disabled={Boolean(editing)}><option value="">Choose</option>{myClasses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
              <label>Subject<input aria-label="Subject" list="lp-subjects" value={f.subject} onChange={(e) => set('subject', e.target.value)} disabled={Boolean(editing)} /><datalist id="lp-subjects">{subjectChoices.map((s) => <option key={s} value={s} />)}</datalist></label>
            </div>
            <label htmlFor="lp-topic">Topic</label><input id="lp-topic" maxLength={120} value={f.topic} onChange={(e) => set('topic', e.target.value)} />
            {ai.enabled && <><div className="row"><button type="button" className="btn" disabled={aiBusy || ai.resting} onClick={draftWithAi}>{aiBusy ? 'Writing...' : 'Draft with AI'}</button><span className="muted small">Fills the four boxes. You can change everything.</span></div><AiNotice status={ai} /></>}
            <label htmlFor="lp-obj">What pupils will learn</label><textarea id="lp-obj" rows={3} maxLength={2000} value={f.objectives} onChange={(e) => set('objectives', e.target.value)} />
            <label htmlFor="lp-act">What we will do</label><textarea id="lp-act" rows={3} maxLength={2000} value={f.activities} onChange={(e) => set('activities', e.target.value)} />
            <label htmlFor="lp-mat">Materials</label><input id="lp-mat" maxLength={500} value={f.materials} onChange={(e) => set('materials', e.target.value)} />
            <label htmlFor="lp-ass">How I will check learning</label><input id="lp-ass" maxLength={500} value={f.assessment} onChange={(e) => set('assessment', e.target.value)} />
            <Err msg={error} />{msg && <p role="status">{msg}</p>}
            <div className="row"><button className="btn" onClick={() => save(false)}>Save draft</button><button className="btn primary" onClick={() => save(true)}>Send to principal</button>{editing && <button className="btn" onClick={() => { setEditing(null); setF(blank); }}>Cancel</button>}</div>
            <h3>My plans this week</h3>
            <table className="table"><tbody>{mine.map((p) => (
              <tr key={p.id}><td><strong>{p.topic}</strong><div className="muted small">{cls(p.class_id)?.name} · {p.subject}{p.principal_note && ` · Principal: ${p.principal_note}`}</div></td><td><span className={`dot ${DOT[p.status]}`} />{WORD[p.status]}</td>
                <td className="row">{p.status !== 'seen' && <button className="btn" onClick={() => edit(p)} aria-label={`Change ${p.topic}`}>Change</button>}{p.status === 'draft' && <button className="btn" onClick={() => remove(p)} aria-label={`Delete ${p.topic}`}>Delete</button>}</td></tr>
            ))}{mine.length === 0 && <tr><td>No plans yet this week.</td></tr>}</tbody></table>
          </section>
        )}
        {reviewer && (
          <section className="card"><h3>Lesson plans this week</h3>
            <table className="table"><tbody>
              {plans.filter((p) => p.status !== 'draft').map((p) => (
                <tr key={p.id}><td><strong>{names[p.user_id] ?? 'Unnamed'}</strong><div className="muted small">{cls(p.class_id)?.name} · {p.subject} · {p.topic}</div>
                  {open === p.id && <div className="small mt-8"><p><strong>Learn:</strong> {p.objectives || '-'}</p><p><strong>Do:</strong> {p.activities || '-'}</p><p><strong>Materials:</strong> {p.materials || '-'}</p><p><strong>Check:</strong> {p.assessment || '-'}</p>
                    {p.status === 'sent' && <><input aria-label={`Comment on ${p.topic}`} placeholder="Short comment (optional)" maxLength={300} value={notes[p.id] ?? ''} onChange={(e) => setNotes({ ...notes, [p.id]: e.target.value })} /><button className="btn primary" onClick={() => seen(p)}>Mark seen</button></>}
                    {p.status === 'seen' && p.principal_note && <p className="muted">Comment: {p.principal_note}</p>}</div>}</td>
                  <td><span className={`dot ${DOT[p.status]}`} />{WORD[p.status]}</td><td><button className="btn" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)} aria-label={`${open === p.id ? 'Close' : 'Open'} ${p.topic}`}>{open === p.id ? 'Close' : 'Open'}</button></td></tr>
              ))}
              {missing.map((m) => <tr key={m.user_id + m.class_id}><td><strong>{names[m.user_id] ?? 'Unnamed'}</strong><div className="muted small">{cls(m.class_id)?.name} · no plan sent</div></td><td><span className="dot bad" />Missing</td><td /></tr>)}
              {plans.every((p) => p.status === 'draft') && missing.length === 0 && <tr><td>No plans this week.</td></tr>}
            </tbody></table>
            {error && !myClasses.length && <p role="alert" className="error">{error}</p>}{msg && !myClasses.length && <p role="status">{msg}</p>}
          </section>
        )}
      </div>
    </div>
  );
}
