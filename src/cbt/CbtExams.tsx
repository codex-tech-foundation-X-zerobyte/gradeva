import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useSchool } from '../auth/SchoolContext';
import { askAi, useAi } from '../ai/api';
import { AiNotice } from '../ai/AiNotice';
import { parseQuestions } from '../../supabase/functions/_shared/ai';
import { fileToCsv } from '../lib/spreadsheet';
import { supabase } from '../lib/supabase';
import { loadClasses, loadSubjects, type ClassLite } from '../results/api';
import { Err } from '../setup/shared';
import { checkQuestion, MAX_QUESTIONS, parseQuestionSheet, TEMPLATE, type Q } from './logic';
import { CbtLive } from './CbtLive';

export interface Exam { id: string; kind?: 'class' | 'entrance'; class_id: string | null; subject: string; title: string; minutes: number; shuffle: boolean; code: string; state: 'draft' | 'ready' | 'live' | 'finished'; scheduled_for: string | null; sent_target: string | null; sent_at: string | null }
const WORD = { draft: 'Draft', ready: 'Ready', live: 'Live now', finished: 'Finished' } as const; const DOT = { draft: 'warn', ready: 'ok', live: 'ok', finished: '' } as const;
const when = (s: string | null) => s ? new Date(s).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'Not scheduled';
const blankQ = (): Q => ({ body: '', options: ['', '', '', ''], answer: -1, marks: 1 });

/** Teachers, the principal and the proprietor write exams and run them in the lab. */
export function CbtExams({ role }: { role: string }) {
  const { school } = useSchool(); const { session } = useAuth(); const me = session?.user.id;
  const [exams, setExams] = useState<Exam[] | null>(null); const [counts, setCounts] = useState<Record<string, number>>({});
  const [classes, setClasses] = useState<ClassLite[]>([]); const [subjects, setSubjects] = useState<{ section: string; name: string }[]>([]); const [mine, setMine] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null); const [creating, setCreating] = useState(false);
  const [f, setF] = useState({ class_id: '', subject: '', title: '', minutes: '40', shuffle: true, when: '' }); const [error, setError] = useState<string | null>(null);
  const reviewer = role === 'owner' || role === 'principal';

  const load = useCallback(async () => {
    if (!school) return;
    const [e, q, c, s, a] = await Promise.all([supabase.from('cbt_exams').select('id,class_id,subject,title,minutes,shuffle,code,state,scheduled_for,sent_target,sent_at').eq('school_id', school.id).eq('kind', 'class').order('created_at', { ascending: false }),
      supabase.from('cbt_questions').select('exam_id').eq('school_id', school.id), loadClasses(school.id), loadSubjects(school.id), supabase.from('teacher_assignments').select('class_id').eq('school_id', school.id).eq('user_id', me ?? '')]);
    setExams((e.data ?? []) as Exam[]); setClasses(c); setSubjects(s); setMine(new Set(((a.data ?? []) as { class_id: string }[]).map((x) => x.class_id)));
    const n: Record<string, number> = {}; for (const r of (q.data ?? []) as { exam_id: string }[]) n[r.exam_id] = (n[r.exam_id] ?? 0) + 1; setCounts(n);
  }, [school, me]);
  useEffect(() => { load(); }, [load]);

  async function create() {
    setError(null);
    const minutes = Number(f.minutes);
    if (!f.class_id) { setError('Choose the class.'); return; } if (!f.subject.trim()) { setError('Write the subject.'); return; } if (f.title.trim().length < 2) { setError('Give the exam a name, for example "1st term test".'); return; }
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 240) { setError('Minutes allowed must be between 5 and 240.'); return; }
    const r = await supabase.from('cbt_exams').insert({ school_id: school!.id, kind: 'class', class_id: f.class_id, subject: f.subject.trim(), title: f.title.trim(), minutes, shuffle: f.shuffle, scheduled_for: f.when ? new Date(f.when).toISOString() : null }).select('id').single();
    if (r.error || !r.data) { setError('Could not create the exam. You can only make exams for your own class and subject, and the CBT switch must be on.'); return; }
    setCreating(false); setF({ class_id: '', subject: '', title: '', minutes: '40', shuffle: true, when: '' }); await load(); setOpen((r.data as { id: string }).id);
  }

  if (!exams) return <p>Loading...</p>;
  const current = exams.find((x) => x.id === open);
  if (current) return <ExamScreen exam={current} className={classes.find((c) => c.id === current.class_id)?.name ?? ''} back={() => { setOpen(null); load(); }} reload={load} />;
  const myClasses = reviewer ? classes : classes.filter((c) => mine.has(c.id)); const section = classes.find((c) => c.id === f.class_id)?.section;
  const choices = [...new Set(subjects.filter((s) => s.section === section).map((s) => s.name))];
  return (
    <div>
      <section className="card"><div className="row between"><h3 className="m-0">Your exams</h3><button className="btn primary" onClick={() => setCreating(!creating)}>New exam</button></div>
        <table className="table"><thead><tr><th>Exam</th><th>Class</th><th>Questions</th><th>When</th><th>Status</th><th /></tr></thead><tbody>
          {exams.map((x) => <tr key={x.id}><td><strong>{x.title}</strong><div className="muted small">{x.subject}</div></td><td>{classes.find((c) => c.id === x.class_id)?.name}</td><td>{counts[x.id] ?? 0}</td><td>{when(x.scheduled_for)}</td>
            <td><span className={`dot ${DOT[x.state]}`} />{WORD[x.state]}</td><td><button className="btn" onClick={() => setOpen(x.id)} aria-label={`Open ${x.title}`}>Open</button></td></tr>)}
          {exams.length === 0 && <tr><td colSpan={6}>No exams yet. Press New exam.</td></tr>}
        </tbody></table>
        <p className="muted small">{reviewer ? 'You see every exam in the school.' : 'You see your own classes and subjects.'}</p>
      </section>
      {creating && <section className="card mt-16"><h3>New exam</h3>
        <div className="two"><div><label htmlFor="cx-class">Class</label><select id="cx-class" value={f.class_id} onChange={(e) => setF({ ...f, class_id: e.target.value, subject: '' })}><option value="">Choose</option>{myClasses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div><label htmlFor="cx-subject">Subject</label><input id="cx-subject" list="cx-subjects" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /><datalist id="cx-subjects">{choices.map((s) => <option key={s} value={s} />)}</datalist></div></div>
        <label htmlFor="cx-title">Name of the exam</label><input id="cx-title" value={f.title} maxLength={100} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <div className="two"><div><label htmlFor="cx-min">Minutes allowed</label><input id="cx-min" inputMode="numeric" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></div>
          <div><label htmlFor="cx-when">Day and time (optional)</label><input id="cx-when" type="datetime-local" value={f.when} onChange={(e) => setF({ ...f, when: e.target.value })} /></div></div>
        <label className="check"><input type="checkbox" checked={f.shuffle} onChange={(e) => setF({ ...f, shuffle: e.target.checked })} />Mix the questions and options for each pupil</label>
        <Err msg={error} /><p><button className="btn primary" onClick={create}>Create and add questions</button></p></section>}
    </div>
  );
}

/** One exam: write the questions, make it ready, then run it. Questions are locked once it is live. */
export function ExamScreen({ exam, className, back, reload }: { exam: Exam; className: string; back: () => void; reload: () => void }) {
  const { school } = useSchool();
  const [qs, setQs] = useState<(Q & { id: string; position: number })[] | null>(null); const [sel, setSel] = useState<string | 'new'>('new'); const [draft, setDraft] = useState<Q>(blankQ());
  const [error, setError] = useState<string | null>(null); const [note, setNote] = useState<string | null>(null); const [problems, setProblems] = useState<string[]>([]); const [state, setState] = useState(exam.state);
  const locked = state === 'live' || state === 'finished';
  const { status: ai, refresh: refreshAi } = useAi();
  const [aiOpen, setAiOpen] = useState(false); const [aiTopic, setAiTopic] = useState(''); const [aiCount, setAiCount] = useState('5'); const [aiDifficulty, setAiDifficulty] = useState('medium'); const [aiBusy, setAiBusy] = useState(false); const [aiDrafts, setAiDrafts] = useState<Q[] | null>(null); const [aiKeep, setAiKeep] = useState<boolean[]>([]);

  const loadQs = useCallback(async () => {
    const r = await supabase.from('cbt_questions').select('id,position,body,options,answer,marks').eq('exam_id', exam.id).order('position');
    const rows = (r.data ?? []) as (Q & { id: string; position: number })[]; setQs(rows);
    const e = await supabase.from('cbt_exams').select('state').eq('id', exam.id).single(); if (e.data) setState((e.data as { state: Exam['state'] }).state);
  }, [exam.id]);
  useEffect(() => { loadQs(); }, [loadQs]);

  const choose = (q: (Q & { id: string }) | null) => { setError(null); setNote(null); if (q) { setSel(q.id); setDraft({ body: q.body, options: [...q.options], answer: q.answer, marks: q.marks }); } else { setSel('new'); setDraft(blankQ()); } };
  async function save() {
    setError(null); setNote(null); const bad = checkQuestion(draft); if (bad) { setError(bad); return; }
    if (sel === 'new' && (qs?.length ?? 0) >= MAX_QUESTIONS) { setError(`An exam can have up to ${MAX_QUESTIONS} questions.`); return; }
    const next = Math.max(0, ...(qs ?? []).map((x) => x.position)) + 1;
    const r = sel === 'new' ? await supabase.from('cbt_questions').insert({ exam_id: exam.id, school_id: school!.id, position: next, ...draft, body: draft.body.trim(), options: draft.options.map((o) => o.trim()) })
      : await supabase.from('cbt_questions').update({ body: draft.body.trim(), options: draft.options.map((o) => o.trim()), answer: draft.answer, marks: draft.marks }).eq('id', sel);
    if (r.error) { setError('Could not save the question. It may be locked because the exam has started.'); return; }
    choose(null); setNote('Question saved.'); await loadQs(); reload();
  }
  async function remove() { if (sel === 'new') return; const r = await supabase.from('cbt_questions').delete().eq('id', sel); if (r.error) { setError('Could not delete it.'); return; } choose(null); await loadQs(); reload(); }

  async function upload(file: File | undefined) {
    if (!file) return; setError(null); setNote(null); setProblems([]);
    try {
      const r = parseQuestionSheet(await fileToCsv(file)); setProblems(r.problems);
      const room = MAX_QUESTIONS - (qs?.length ?? 0); const take = r.questions.slice(0, Math.max(0, room));
      if (r.questions.length > take.length) setProblems((p) => [...p, `Only ${take.length} more fit. An exam can have up to ${MAX_QUESTIONS} questions.`]);
      if (take.length === 0) { setError(r.problems.length ? 'No question could be read from this file.' : 'There is nothing to add.'); return; }
      const start = Math.max(0, ...(qs ?? []).map((x) => x.position));
      const ins = await supabase.from('cbt_questions').insert(take.map((q, i) => ({ exam_id: exam.id, school_id: school!.id, position: start + i + 1, ...q })));
      if (ins.error) { setError('Could not add the questions. Nothing was added.'); return; }
      setNote(`${take.length} question${take.length === 1 ? '' : 's'} added.`); await loadQs(); reload();
    } catch { setError('We could not read that file. Save it as .xlsx or .csv and try again.'); }
  }
  async function draftWithAi() {
    setError(null); setNote(null); const count = Number(aiCount);
    if (aiTopic.trim().length < 3) { setError('Write the topic the questions should cover.'); return; }
    if (!Number.isInteger(count) || count < 1 || count > 15) { setError('Ask for between 1 and 15 questions.'); return; }
    setAiBusy(true); const r = await askAi(school!.id, 'cbt_questions', { class_name: className, subject: exam.subject, topic: aiTopic.trim(), count, difficulty: aiDifficulty }); setAiBusy(false); refreshAi();
    if ('error' in r) { setError(r.error); return; }
    const good = (r.questions ?? parseQuestions(r.text)).map((x) => ({ body: x.q, options: x.options, answer: x.answer, marks: 1 }));
    if (good.length === 0) { setError('The draft came back in a shape we could not read. Try again.'); return; }
    setAiDrafts(good); setAiKeep(good.map(() => true));
    setNote([good.length < count ? `${good.length} of ${count} questions were usable. The rest were not well formed and were left out.` : '',
      r.cached ? 'From the shared library — no AI use spent.' : '', r.backup ? 'Drafted by backup AI — check carefully.' : ''].filter(Boolean).join(' ') || null);
  }
  async function addDrafts() {
    if (!aiDrafts) return; const chosen = aiDrafts.filter((_, i) => aiKeep[i]);
    if (chosen.length === 0) { setError('Tick at least one question to add, or throw the draft away.'); return; }
    const room = MAX_QUESTIONS - (qs?.length ?? 0); const take = chosen.slice(0, Math.max(0, room));
    if (take.length === 0) { setError(`An exam can have up to ${MAX_QUESTIONS} questions.`); return; }
    const start = Math.max(0, ...(qs ?? []).map((x) => x.position));
    const ins = await supabase.from('cbt_questions').insert(take.map((q, i) => ({ exam_id: exam.id, school_id: school!.id, position: start + i + 1, ...q })));
    if (ins.error) { setError('Could not add the questions. Nothing was added.'); return; }
    setAiDrafts(null); setAiOpen(false); setAiTopic(''); setNote(`${take.length} drafted question${take.length === 1 ? '' : 's'} added. Check every correct answer before you make the exam ready.`); await loadQs(); reload();
  }
  function template() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' })); a.download = 'gradeva-cbt-template.csv'; a.click(); URL.revokeObjectURL(a.href); }

  async function ready() { setError(null); const r = await supabase.rpc('cbt_make_ready', { p_exam: exam.id }); if (r.error) { setError(r.error.message.includes('at least one') ? 'Add at least one question first.' : 'Could not make it ready.'); return; } await loadQs(); reload(); }
  async function removeExam() { const r = await supabase.from('cbt_exams').delete().eq('id', exam.id); if (r.error) { setError('Only a draft or ready exam can be deleted.'); return; } back(); }

  if (!qs) return <p>Loading...</p>;
  const total = qs.reduce((a, q) => a + q.marks, 0);
  return (
    <div>
      <div className="row"><button className="btn" onClick={back}>All exams</button><h3 className="m-0">{exam.title}</h3><span className="muted">{exam.subject} · {className} · {exam.minutes} minutes</span></div>
      {(state === 'ready' || state === 'live' || state === 'finished') && <CbtLive entrance={exam.kind === 'entrance'} exam={{ ...exam, state }} onChange={() => { loadQs(); reload(); }} />}
      {!locked && (
        <div className="cbt-wrap cbt-builder mt-16">
          <section className="card"><div className="row"><label className="btn pointer">Upload Excel<input aria-label="Upload questions" type="file" accept=".csv,.xlsx,text/csv" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} /></label><button className="btn" onClick={template}>Download template</button>{ai.enabled && <button className="btn" onClick={() => { setAiOpen(!aiOpen); setAiDrafts(null); }}>Draft with AI</button>}</div>
            {aiOpen && <div className="card my-8">{!aiDrafts ? <><label htmlFor="ai-topic">Topic</label><input id="ai-topic" value={aiTopic} maxLength={120} onChange={(e) => setAiTopic(e.target.value)} /><label htmlFor="ai-count">How many questions</label><input id="ai-count" inputMode="numeric" className="wd-70" value={aiCount} onChange={(e) => setAiCount(e.target.value.replace(/\D/g, '').slice(0, 2))} /><label htmlFor="ai-difficulty">Difficulty</label><select id="ai-difficulty" value={aiDifficulty} onChange={(e) => setAiDifficulty(e.target.value)}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select><AiNotice status={ai} /><p><button className="btn primary" disabled={aiBusy || ai.resting} onClick={draftWithAi}>{aiBusy ? 'Writing...' : 'Write the draft'}</button></p></> : <><p><strong>Read these first.</strong> AI can be wrong. The correct answer is marked.</p>{aiDrafts.map((d, i) => <div key={i} className="my-8"><label className="check"><input type="checkbox" aria-label={`Keep question ${i + 1}`} checked={aiKeep[i] ?? true} onChange={(e) => setAiKeep(aiKeep.map((v, k) => (k === i ? e.target.checked : v)))} /><strong>{i + 1}. {d.body}</strong></label>{d.options.map((o, k) => <div key={k} className={k === d.answer ? 'small fw-700' : 'small'}>{'ABCD'[k]}. {o}{k === d.answer ? '  (correct)' : ''}</div>)}</div>)}<div className="row"><button className="btn primary" onClick={addDrafts}>Add selected questions</button><button className="btn" onClick={() => setAiDrafts(null)}>Throw away</button></div></>}</div>}
            <p className="muted small">Columns: Question, A, B, C, D, Answer, Marks. Uploaded questions are added to the end.</p>
            {problems.length > 0 && <ul role="alert" className="error small">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
            {qs.map((q, i) => <button key={q.id} className={sel === q.id ? 'btn list-btn on' : 'btn list-btn'} onClick={() => choose(q)} aria-label={`Question ${i + 1}: ${q.body}`}><strong>{i + 1}.</strong> {q.body.slice(0, 60)}</button>)}
            <p className="muted small">{qs.length} question{qs.length === 1 ? '' : 's'} · {total} mark{total === 1 ? '' : 's'}</p><button className="btn" onClick={() => choose(null)}>Add a question</button></section>
          <section className="card"><h3>{sel === 'new' ? 'New question' : `Question ${qs.findIndex((x) => x.id === sel) + 1}`}</h3>
            <label htmlFor="cq-body">Question</label><textarea id="cq-body" rows={3} maxLength={500} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
            {draft.options.map((o, i) => <div className="row" key={i}><input type="radio" name="cq-ans" aria-label={`Option ${'ABCD'[i]} is correct`} checked={draft.answer === i} onChange={() => setDraft({ ...draft, answer: i })} /><span className="wd-20">{'ABCD'[i]}</span><input aria-label={`Option ${'ABCD'[i]}`} className="flex-1" value={o} maxLength={200} onChange={(e) => setDraft({ ...draft, options: draft.options.map((x, k) => (k === i ? e.target.value : x)) })} /></div>)}
            <div className="row"><label htmlFor="cq-marks">Marks</label><input id="cq-marks" inputMode="numeric" className="wd-70" value={String(draft.marks)} onChange={(e) => setDraft({ ...draft, marks: Number(e.target.value.replace(/\D/g, '').slice(0, 2)) })} />
              <span className="flex-1" />{sel !== 'new' && <button className="btn" onClick={remove}>Delete</button>}<button className="btn primary" onClick={save}>Save question</button></div>
            {note && <p role="status">{note}</p>}
          </section>
        </div>
      )}
      <Err msg={error} />
      {!locked && <div className="row mt-16">{state === 'draft' ? <button className="btn primary" onClick={ready}>Make exam ready</button> : <span role="status"><span className="dot ok" />Ready. Open it again and press Start when the pupils are at their computers.</span>}
        <button className="btn" onClick={removeExam}>Delete exam</button></div>}
    </div>
  );
}
