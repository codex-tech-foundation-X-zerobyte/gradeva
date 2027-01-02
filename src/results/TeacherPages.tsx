import { memo, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useSchool } from '../auth/SchoolContext';
import { saveOrQueue, withCache, withCacheValue } from '../lib/offline';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { askAi, useAi } from '../ai/api';
import { AiNotice } from '../ai/AiNotice';
import { gradeFor } from '../setup/logic';
import { loadAssignments, loadClasses, loadPupils, loadScores, loadSubjects, loadTerm, type ClassLite, type Pupil, type ScoreRow, type TermInfo } from './api';
import { groupStatus, parseScore, ranks, STATUS_LABEL } from './logic';

/**
 * One pupil's line on the score sheet. Memoised and given only plain values plus one handler that never changes, so typing in one cell
 * re-renders that row and any row whose position moved, not the whole class (a class of 300 used to re-render 600 inputs per keystroke).
 */
const ScoreRow = memo(function ScoreRow({ id, name, ca, exam, locked, total, grade, position, onChange }: {
  id: string; name: string; ca: string; exam: string; locked: boolean; total: number | null; grade: string | null; position: number | null;
  onChange: (id: string, field: 'ca' | 'exam', value: string) => void;
}) {
  return (
    <tr>
      <td><strong>{name}</strong></td>
      <td><input className="sc" aria-label={`CA for ${name}`} inputMode="numeric" disabled={locked} value={ca} onChange={(e) => onChange(id, 'ca', e.target.value)} /></td>
      <td><input className="sc" aria-label={`Exam for ${name}`} inputMode="numeric" disabled={locked} value={exam} onChange={(e) => onChange(id, 'exam', e.target.value)} /></td>
      <td>{total ?? '-'}</td><td>{grade ?? '-'}</td><td>{position ?? '-'}</td>
    </tr>
  );
});

function useTeacherSetup() {
  const { school } = useSchool();
  const { session } = useAuth();
  const [state, setState] = useState<{ term: TermInfo | null; classes: ClassLite[]; subjectsByClass: Record<string, string[]> } | null>(null);
  useEffect(() => {
    (async () => {
      const uid = session!.user.id;
      const [term, all, asg, subs] = await Promise.all([withCacheValue(uid, `term:${school!.id}`, () => loadTerm(school!.id)), withCache(uid, `classes:${school!.id}`, () => loadClasses(school!.id)), withCache(uid, `assign:${school!.id}`, () => loadAssignments(school!.id, uid)), withCache(uid, `subjects:${school!.id}`, () => loadSubjects(school!.id))]);
      const mine = all.filter((c) => asg.some((a) => a.class_id === c.id));
      const subjectsByClass: Record<string, string[]> = {};
      for (const c of mine) {
        const list = asg.filter((a) => a.class_id === c.id);
        subjectsByClass[c.id] = list.some((a) => a.subject === null)
          ? subs.filter((s) => s.section === c.section).map((s) => s.name)
          : [...new Set(list.map((a) => a.subject as string))];
      }
      setState({ term, classes: mine, subjectsByClass });
    })();
  }, [school, session]);
  return state;
}

type Entry = { ca: string; exam: string };

export function EnterScores() {
  const { school } = useSchool();
  const { session } = useAuth();
  const setup = useTeacherSetup();
  const [classId, setClassId] = useState('');
  const [subject, setSubject] = useState('');
  const [pupils, setPupils] = useState<Pupil[]>([]);
  const [saved, setSaved] = useState<ScoreRow[]>([]);
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!setup?.term || !classId || !subject) return;
    const uid = session!.user.id; const { term } = setup;
    // Both come from a saved copy when the server cannot be reached, so the sheet opens with the last scores this phone saw instead of a long wait and then blanks.
    const [p, s] = await Promise.all([withCache(uid, `pupils:${classId}`, () => loadPupils(school!.id, classId)), withCache(uid, `scores:${classId}:${term.session}:${term.term}`, () => loadScores(school!.id, term, classId))]);
    const mine = s.filter((r) => r.subject === subject);
    setPupils(p); setSaved(mine);
    setEntries(Object.fromEntries(p.map((x) => { const r = mine.find((m) => m.student_id === x.id); return [x.id, { ca: r ? String(r.ca) : '', exam: r ? String(r.exam) : '' }]; })));
  }, [school, setup, classId, subject]);
  useEffect(() => { load(); }, [load]);
  const edit = useCallback((id: string, field: 'ca' | 'exam', value: string) => setEntries((cur) => ({ ...cur, [id]: { ...(cur[id] ?? { ca: '', exam: '' }), [field]: value } })), []);

  if (!setup) return <p>Loading...</p>;
  if (!setup.term) return <div className="card"><p>The school has not set the current session and term yet.</p></div>;
  if (setup.classes.length === 0) return <div className="card"><p>You have no classes yet. Ask the school to assign you to a class.</p></div>;
  const { grading } = setup.term;
  const subjects = setup.subjectsByClass[classId] ?? [];

  const savedStatus = new Map(saved.map((r) => [r.student_id, r.status]));
  const parsed = pupils.map((p) => {
    const e = entries[p.id] ?? { ca: '', exam: '' };
    const ca = parseScore(e.ca, grading.ca); const ex = parseScore(e.exam, grading.exam);
    return { p, ca, ex, total: ca.value !== null && ex.value !== null ? ca.value + ex.value : null, locked: savedStatus.get(p.id) === 'approved' };
  });
  const totals = parsed.filter((r) => r.total !== null).map((r) => r.total as number);
  const positions = ranks(totals);
  const positionOf = new Map<number, number>(); totals.forEach((t, i) => { if (!positionOf.has(t)) positionOf.set(t, positions[i]); }); // equal totals share the first one's position
  const status = groupStatus(saved.map((r) => r.status), pupils.length);
  const returned = saved.find((r) => r.review_note && r.status === 'draft');
  const allLocked = parsed.length > 0 && parsed.every((r) => r.locked);

  async function save(submit: boolean) {
    setNote(null);
    const bad = parsed.find((r) => r.ca.error || r.ex.error);
    if (bad) { setError(`${bad.p.full_name}: ${bad.ca.error ?? bad.ex.error}`); return; }
    const rows = parsed.filter((r) => !r.locked && r.total !== null);
    if (submit && parsed.some((r) => !r.locked && r.total === null)) { setError('Enter CA and exam scores for every pupil before you submit. Use 0 for an absent pupil.'); return; }
    if (rows.length === 0) { setError('Nothing to save yet.'); return; }
    setBusy(true); setError(null);
    const r = await saveOrQueue(session!.user.id, `Scores ${subject}`, 'scores', rows.map((x) => ({
      school_id: school!.id, student_id: x.p.id, class_id: classId, subject, session: setup!.term!.session, term: setup!.term!.term,
      ca: x.ca.value, exam: x.ex.value, status: submit ? 'submitted' : 'draft', review_note: null,
    })), 'student_id,subject,session,term');
    window.dispatchEvent(new Event('gradeva-queue'));
    setBusy(false);
    if (r === 'error') setError('Could not save. Check the scores are within the limits and try again.');
    else if (r === 'full') setError('Could not save: this phone has no space left. Free some space and try again.');
    else if (r === 'queued') setNote('Saved on this phone, waiting to sync. It will send when you are back online.');
    else { setNote(submit ? 'Submitted to the principal.' : 'Draft saved.'); load(); }
  }

  return (
    <div>
      <div className="row">
        <select aria-label="Class" value={classId} onChange={(e) => { setClassId(e.target.value); setSubject(''); setPupils([]); }} className="w-240">
          <option value="">Choose a class</option>{setup.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="Subject" value={subject} disabled={!classId} onChange={(e) => setSubject(e.target.value)} className="w-260">
          <option value="">Choose a subject</option>{subjects.map((s) => <option key={s} value={s}>{s}</option>)}</select>
      </div>
      {classId && subjects.length === 0 && <p className="notice">No subjects are set for this class yet. Ask the school to add them in Setup.</p>}
      {subject && (
        <div className="card">
          <p><strong>{STATUS_LABEL[status]}</strong> | CA out of {grading.ca}, exam out of {grading.exam}</p>
          {returned && <p className="notice">The principal sent this back: {returned.review_note}</p>}
          <table className="table scoresheet"><thead><tr><th>Pupil</th><th>CA ({grading.ca})</th><th>Exam ({grading.exam})</th><th>Total</th><th>Grade</th><th>Pos.</th></tr></thead><tbody>
            {parsed.map((r) => (
              <ScoreRow key={r.p.id} id={r.p.id} name={r.p.full_name} ca={entries[r.p.id]?.ca ?? ''} exam={entries[r.p.id]?.exam ?? ''} locked={r.locked}
                total={r.total} grade={r.total !== null ? gradeFor(r.total, grading.bands).grade : null} position={r.total !== null ? positionOf.get(r.total) ?? null : null} onChange={edit} />
            ))}
            {parsed.length === 0 && <tr><td colSpan={6}>No pupils in this class yet.</td></tr>}
          </tbody></table>
          <Err msg={error} />{note && <p role="status">{note}</p>}
          {allLocked ? <p className="muted">These scores are approved and locked. Ask the principal if a correction is needed.</p> : (
            <div className="row"><button className="btn" disabled={busy} onClick={() => save(false)}>Save draft</button><button className="btn primary" disabled={busy} onClick={() => save(true)}>Submit for approval</button></div>)}
        </div>
      )}
    </div>
  );
}

const QUICK = ['A hardworking pupil. Keep it up.', 'Good performance. Aim higher next term.', 'Needs to improve. Please encourage more reading at home.', 'Well behaved and respectful.'];

export function Comments({ mode }: { mode: 'teacher' | 'principal' }) {
  const { school } = useSchool();
  const { session } = useAuth();
  const [term, setTerm] = useState<TermInfo | null | undefined>(undefined);
  const [classes, setClasses] = useState<ClassLite[]>([]);
  const [classId, setClassId] = useState('');
  const [pupils, setPupils] = useState<Pupil[]>([]);
  const [text, setText] = useState<Record<string, string>>({});
  const [orig, setOrig] = useState<Record<string, string>>({});
  const [teacherSaid, setTeacherSaid] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { status: ai, refresh: refreshAi } = useAi();
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [tone, setTone] = useState<'warm' | 'formal' | 'firm'>('warm');
  const [totals, setTotals] = useState<Record<string, { subject: string; total: number }[]>>({});

  useEffect(() => {
    (async () => {
      const [t, all] = await Promise.all([loadTerm(school!.id), loadClasses(school!.id)]);
      const asg = mode === 'teacher' ? await loadAssignments(school!.id, session!.user.id) : null;
      setTerm(t); setClasses(asg ? all.filter((c) => asg.some((a) => a.class_id === c.id)) : all);
    })();
  }, [school, session, mode]);

  useEffect(() => {
    if (!term || !classId) return;
    (async () => {
      const p = await loadPupils(school!.id, classId);
      const { data } = await supabase.from('report_comments').select('student_id,teacher_comment,principal_comment').eq('school_id', school!.id).eq('session', term.session).eq('term', term.term).in('student_id', p.map((x) => x.id));
      const mine: Record<string, string> = {}; const theirs: Record<string, string> = {};
      for (const r of (data ?? []) as { student_id: string; teacher_comment: string | null; principal_comment: string | null }[]) {
        mine[r.student_id] = (mode === 'teacher' ? r.teacher_comment : r.principal_comment) ?? ''; theirs[r.student_id] = r.teacher_comment ?? '';
      }
      setPupils(p); setText(mine); setOrig(mine); setTeacherSaid(theirs);
      const sc = (await loadScores(school!.id, term)).filter((x) => x.class_id === classId && x.status === 'approved'); const t: Record<string, { subject: string; total: number }[]> = {};
      for (const x of sc) (t[x.student_id] ??= []).push({ subject: x.subject, total: x.ca + x.exam });
      setTotals(t);
    })();
  }, [school, term, classId, mode]);

  if (term === undefined) return <p>Loading...</p>;
  if (!term) return <div className="card"><p>The school has not set the current session and term yet.</p></div>;

  async function suggest(p: Pupil) {
    setError(null); setNote(null); setAiBusy(p.id);
    const r = await askAi(school!.id, 'report_comment', { pupils: [{ first_name: p.full_name.trim().split(/\s+/)[0], subjects: totals[p.id] ?? [] }], by: mode, tone });
    setAiBusy(null); refreshAi();
    if ('error' in r) { setError(`${p.full_name}: ${r.error}`); return; }
    const comment = r.comments?.[0]?.comment ?? r.text;
    setText((t) => ({ ...t, [p.id]: comment.slice(0, 500) }));
    setNote(r.backup ? 'Suggestion added (drafted by backup AI — check carefully). Read it, change it if you want, then press Save comments.' : 'Suggestion added. Read it, change it if you want, then press Save comments.');
  }

  // Whole class in batches of 20 pupils per AI request. Drafts land in the boxes only;
  // nothing saves until the teacher presses Save comments.
  async function draftAll() {
    const ready = pupils.filter((p) => totals[p.id]?.length);
    if (ready.length === 0) { setError('No pupil in this class has approved scores yet.'); return; }
    setError(null); setNote(null); setAiBusy('all');
    let drafted = 0; let backup = false;
    for (let i = 0; i < ready.length; i += 20) {
      const batch = ready.slice(i, i + 20);
      const r = await askAi(school!.id, 'report_comment', {
        pupils: batch.map((p) => ({ first_name: p.full_name.trim().split(/\s+/)[0], subjects: totals[p.id] ?? [] })), by: mode, tone,
      });
      if ('error' in r) { setAiBusy(null); refreshAi(); setError(r.error); return; }
      backup = backup || r.backup === true;
      const byRef = new Map((r.comments ?? []).map((c) => [c.ref, c.comment]));
      setText((t) => { const next = { ...t }; batch.forEach((p, ref) => { const c = byRef.get(ref); if (c) { next[p.id] = c.slice(0, 500); drafted++; } }); return next; });
    }
    setAiBusy(null); refreshAi();
    setNote(`${drafted} draft comment${drafted === 1 ? '' : 's'} added${backup ? ' (drafted by backup AI — check carefully)' : ''}. Read each one, change what you want, then press Save comments. Pupils without a draft could not be drafted — write theirs yourself.`);
  }

  async function saveAll() {
    setError(null); setNote(null);
    const changed = pupils.filter((p) => (text[p.id] ?? '') !== (orig[p.id] ?? ''));
    for (const p of changed) {
      const r = await supabase.rpc('save_comment', { p_student: p.id, p_session: term!.session, p_term: term!.term, p_kind: mode, p_text: text[p.id] ?? '' });
      if (r.error) { setError(`${p.full_name}: could not save (comments must be under 500 characters).`); return; }
    }
    setOrig({ ...text }); setNote(changed.length ? `Saved ${changed.length} comment(s).` : 'Nothing changed.');
  }

  return (
    <div>
      <select aria-label="Class" value={classId} onChange={(e) => setClassId(e.target.value)} className="w-260 mb-12">
        <option value="">Choose a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      {classId && ai.enabled && (
        <div className="card mb-12">
          <div className="row">
            <label>Tone<select aria-label="Comment tone" value={tone} onChange={(e) => setTone(e.target.value as typeof tone)}>
              <option value="warm">Warm</option><option value="formal">Formal</option><option value="firm">Encouraging but firm</option></select></label>
            <button type="button" className="btn primary" disabled={aiBusy !== null || ai.resting} onClick={draftAll}>{aiBusy === 'all' ? 'Drafting...' : 'Draft all comments with AI'}</button>
          </div>
          <AiNotice status={ai} />
        </div>
      )}
      {classId && (
        <div className="stack-12">
          {pupils.map((p) => (
            <div className="card" key={p.id}><strong>{p.full_name}</strong>
              {mode === 'principal' && teacherSaid[p.id] && <p className="small muted">Teacher: {teacherSaid[p.id]}</p>}
              <textarea aria-label={`Comment for ${p.full_name}`} rows={2} maxLength={500} value={text[p.id] ?? ''} onChange={(e) => setText({ ...text, [p.id]: e.target.value })} />
              {ai.enabled && <div className="row"><button type="button" className="btn" disabled={aiBusy !== null || !(totals[p.id]?.length)} onClick={() => suggest(p)} aria-label={`Suggest a comment for ${p.full_name}`}>{aiBusy === p.id ? 'Writing...' : 'Suggest with AI'}</button>{!(totals[p.id]?.length) && <span className="muted small">Needs approved scores</span>}</div>}
              {mode === 'teacher' && <div className="row">{QUICK.map((q) => <button key={q} type="button" className="btn" onClick={() => setText({ ...text, [p.id]: q })}>{q.split('.')[0]}</button>)}</div>}
            </div>
          ))}
          <Err msg={error} />{note && <p role="status">{note}</p>}
          <div><button className="btn primary" onClick={saveAll}>Save comments</button></div>
        </div>
      )}
    </div>
  );
}
