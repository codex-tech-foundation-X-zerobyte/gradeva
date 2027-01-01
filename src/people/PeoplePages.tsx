import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { PupilDocuments } from '../storage/PupilDocuments';
import { useSchool } from '../auth/SchoolContext';
import { fetchAll } from '../lib/fetchAll';
import { supabase } from '../lib/supabase';
import { normalizePhone } from '../lib/identity';
import { SECTIONS } from '../setup/logic';
import { Err, Field } from '../setup/shared';
import { CredentialTable, type Cred } from './Credentials';
import { loadClasses, loadStudents, makeLogins } from './api';
import { accessLabel, STATUS_LABEL, filterStudents, nextAdmissionNo, parentsOf, validateNewStudent, type StudentRowData } from './logic';
import { ImportPupils } from './ImportPupils';

type Cls = { id: string; name: string; section: string };

function useStudentData(schoolId: string) {
  const [students, setStudents] = useState<StudentRowData[] | null>(null);
  const [classes, setClasses] = useState<Cls[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setStudents(await loadStudents(schoolId));
      setClasses(await loadClasses(schoolId));
      setLoadError(null);
    } catch { setLoadError('Could not load the pupils. Check your connection and try again.'); }
  }, [schoolId]);
  useEffect(() => { reload(); }, [reload]);
  return { students, classes, reload, loadError };
}

async function linkParent(schoolId: string, studentId: string, name: string, phone: string): Promise<string | null> {
  const p = await supabase.from('parents').upsert({ school_id: schoolId, phone: normalizePhone(phone), full_name: name.trim() }, { onConflict: 'school_id,phone' }).select('id').single();
  if (p.error || !p.data) return 'Could not save the parent.';
  const l = await supabase.from('student_parents').upsert({ school_id: schoolId, student_id: studentId, parent_id: p.data.id }, { onConflict: 'student_id,parent_id' });
  return l.error ? 'Could not link the parent to the pupil.' : null;
}

/** Withdraw or transfer a pupil, or bring a pupil who left back into a class. Records and fees are kept. */
function LeaveCard({ s, classes, onChanged }: { s: StudentRowData; classes: Cls[]; onChanged: () => void }) {
  const [why, setWhy] = useState('withdrawn'); const [note, setNote] = useState(''); const [back, setBack] = useState('');
  const [sure, setSure] = useState(false); const [err, setErr] = useState<string | null>(null);
  const status = s.status ?? 'active';
  async function leave() {
    const { error } = await supabase.rpc('leave_school', { p_id: s.id, p_status: why, p_note: note });
    if (error) setErr('Could not do that. Only the proprietor, principal or registrar can.'); else { setErr(null); setSure(false); onChanged(); }
  }
  async function reinstate() {
    if (!back) { setErr('Choose the class to put the pupil in.'); return; }
    const { error } = await supabase.rpc('reinstate_student', { p_id: s.id, p_class: back });
    if (error) setErr('Could not bring the pupil back.'); else { setErr(null); onChanged(); }
  }
  return (
    <div className="card mt-12">
      <h3>School status: {STATUS_LABEL[status]}</h3>
      {status === 'active' ? (<>
        <p className="muted small">The pupil's records and any unpaid fees are kept. The pupil leaves the class lists and the active count.</p>
        <div className="two"><label>Reason<select aria-label="Reason" value={why} onChange={(e) => setWhy(e.target.value)}><option value="withdrawn">Withdrawn</option><option value="transferred">Transferred to another school</option></select></label>
          <label>Note (optional)<input aria-label="Note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label></div>
        {!sure ? <button className="btn" onClick={() => setSure(true)}>Mark as {why}</button>
          : <div className="row"><span>Mark {s.full_name} as {why}?</span><button className="btn primary" onClick={leave}>Yes, confirm</button><button className="btn" onClick={() => setSure(false)}>Cancel</button></div>}
      </>) : (<div className="row">
        <select aria-label="Class to return to" value={back} onChange={(e) => setBack(e.target.value)} className="w-240"><option value="">Choose a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <button className="btn" onClick={reinstate}>Bring back to school</button></div>)}
      <Err msg={err} />
    </div>
  );
}

function StudentProfile({ s, classes, schoolId, onBack, onChanged }: { s: StudentRowData; classes: Cls[]; schoolId: string; onBack: () => void; onChanged: () => void }) {
  const [name, setName] = useState(s.full_name);
  const [dob, setDob] = useState(s.date_of_birth ?? '');
  const [classId, setClassId] = useState(s.class_id ?? '');
  const [pn, setPn] = useState('');
  const [pp, setPp] = useState('');
  const [creds, setCreds] = useState<Cred[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const r = await supabase.from('students').update({ full_name: name.trim(), class_id: classId || null, date_of_birth: dob || null }).eq('id', s.id);
    if (r.error) setError('Could not save.'); else { setError(null); setMsg('Saved.'); onChanged(); }
  }
  async function addParent(e: FormEvent) {
    e.preventDefault();
    if (!pn.trim() || !/^234\d{10}$/.test(normalizePhone(pp))) { setError('Enter the parent\'s name and a valid phone number.'); return; }
    const err = await linkParent(schoolId, s.id, pn, pp);
    setError(err); if (!err) { setPn(''); setPp(''); onChanged(); }
  }
  async function login(kind: 'parent' | 'student', id: string, exists: boolean) {
    const r = await makeLogins(exists ? 'reset' : 'create', kind, schoolId, [id]);
    if (r.error) setError(r.error); else { setError(null); setCreds([...creds, ...r.creds]); onChanged(); }
  }

  return (
    <div>
      <button className="btn" onClick={onBack}>Back to pupils</button>
      <div className="card mt-12">
        <h2>{s.full_name}</h2>
        <p className="muted">Admission number {s.admission_no}</p>
        <div className="two">
          <Field id="pname" label="Full name"><input id="pname" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field id="pclass" label="Class"><select id="pclass" value={classId} onChange={(e) => setClassId(e.target.value)}><option value="">No class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field id="pdob" label="Date of birth"><input id="pdob" type="date" min="1990-01-01" max={new Date().toISOString().slice(0, 10)} value={dob} onChange={(e) => setDob(e.target.value)} /></Field>
        </div>
        <div className="row"><button className="btn primary" onClick={save}>Save changes</button>
          <button className="btn" onClick={() => login('student', s.id, Boolean(s.user_id))}>{s.user_id ? 'Reset PIN' : 'Create student PIN'}</button></div>
        {msg && <p role="status">{msg}</p>}
      </div>
      <PupilDocuments schoolId={schoolId} studentId={s.id} pupilName={s.full_name} />
      <LeaveCard s={s} classes={classes} onChanged={onChanged} />
      <div className="card mt-12">
        <h3>Parents</h3>
        {parentsOf(s).length === 0 && <p className="muted">No parent added yet.</p>}
        <table className="table"><tbody>
          {parentsOf(s).map((p) => (
            <tr key={p.id}><td>{p.full_name}</td><td>{p.phone}</td><td>{p.user_id ? 'Has a login' : 'No login yet'}</td>
              <td><button className="btn" onClick={() => login('parent', p.id, Boolean(p.user_id))}>{p.user_id ? 'Reset password' : 'Create login'}</button></td></tr>
          ))}
        </tbody></table>
        <form onSubmit={addParent} className="three">
          <input aria-label="Parent name" placeholder="Parent name" value={pn} onChange={(e) => setPn(e.target.value)} />
          <input aria-label="Parent phone" placeholder="Parent phone" inputMode="tel" value={pp} onChange={(e) => setPp(e.target.value)} />
          <button className="btn">Add parent</button>
        </form>
      </div>
      <Err msg={error} />
      <CredentialTable title="New login" creds={creds} />
    </div>
  );
}

export function StudentsPage() {
  const { school } = useSchool();
  const { students, classes, reload, loadError } = useStudentData(school!.id);
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('');
  const [status, setStatus] = useState('active');
  const [open, setOpen] = useState<string | null>(null);
  if (!students) return loadError ? <p role="alert" className="error">{loadError}</p> : <p>Loading...</p>;
  const current = students.find((s) => s.id === open);
  if (current) return <StudentProfile s={current} classes={classes} schoolId={school!.id} onBack={() => setOpen(null)} onChanged={reload} />;
  const shown = filterStudents(students, q, cls, status);
  return (
    <div className="card">
      <div className="row">
        <input aria-label="Search pupils" placeholder="Search by name, admission number or parent phone" value={q} onChange={(e) => setQ(e.target.value)} className="w-380" />
        <select aria-label="Class" value={cls} onChange={(e) => setCls(e.target.value)} className="w-200"><option value="">All classes</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="w-180"><option value="active">In school</option><option value="graduated">Graduated</option><option value="withdrawn">Withdrawn</option><option value="transferred">Transferred</option><option value="all">Everyone</option></select>
      </div>
      <p className="muted small">{shown.length} pupils shown, {students.filter((x) => (x.status ?? 'active') === 'active').length} in school</p>
      <table className="table"><thead><tr><th>Pupil</th><th>Class</th><th>Admission no.</th><th>Parent access</th><th /></tr></thead><tbody>
        {shown.map((s) => (
          <tr key={s.id}><td><strong>{s.full_name}</strong></td><td>{s.classes?.name ?? '-'}</td><td>{s.admission_no}</td><td>{accessLabel(s)}</td>
            <td><button className="btn" onClick={() => setOpen(s.id)}>Open</button></td></tr>
        ))}
        {shown.length === 0 && <tr><td colSpan={5}>No pupils found. Add one or import a list.</td></tr>}
      </tbody></table>
    </div>
  );
}

export function AddStudentPage() {
  const { school } = useSchool();
  const { classes } = useStudentData(school!.id);
  const [f, setF] = useState({ name: '', classId: '', admission: '', parentName: '', parentPhone: '' });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = validateNewStudent(f);
    if (problem) { setError(problem); return; }
    setBusy(true); setError(null);
    let ex: { admission_no: string }[];
    try { ex = await fetchAll((a, b) => supabase.from('students').select('admission_no').eq('school_id', school!.id).order('id').range(a, b)); }
    catch { setError('Could not check the admission numbers. Check your connection and try again.'); setBusy(false); return; }
    const adm = f.admission.trim() || nextAdmissionNo(ex.map((r: { admission_no: string }) => r.admission_no), new Date().getFullYear());
    const st = await supabase.from('students').insert({ school_id: school!.id, full_name: f.name.trim(), class_id: f.classId, admission_no: adm }).select('id').single();
    if (st.error || !st.data) { setError('Could not save. That admission number may already be used.'); setBusy(false); return; }
    const err = await linkParent(school!.id, st.data.id, f.parentName, f.parentPhone);
    setBusy(false);
    if (err) { setError(`The pupil was saved (${adm}) but: ${err}`); return; }
    setSaved(`${f.name.trim()} was added with admission number ${adm}.`);
    setF({ name: '', classId: f.classId, admission: '', parentName: '', parentPhone: '' });
  }

  return (
    <form className="card w-780" onSubmit={submit} noValidate>
      <div className="two">
        <Field id="n" label="Pupil's full name"><input id="n" value={f.name} onChange={set('name')} /></Field>
        <Field id="c" label="Class"><select id="c" value={f.classId} onChange={set('classId')}><option value="">Choose a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field id="pn" label="Parent's name"><input id="pn" value={f.parentName} onChange={set('parentName')} /></Field>
        <Field id="pp" label="Parent's phone (WhatsApp)"><input id="pp" type="tel" value={f.parentPhone} onChange={set('parentPhone')} /></Field>
        <Field id="a" label="Admission number (leave empty to generate)"><input id="a" value={f.admission} onChange={set('admission')} /></Field>
      </div>
      <Err msg={error} />
      {saved && <p role="status">{saved}</p>}
      <button className="btn primary mt-12" disabled={busy}>{busy ? 'Saving...' : 'Save pupil'}</button>
    </form>
  );
}

type ParentRow = { id: string; full_name: string; phone: string; user_id: string | null; student_parents: { students: { full_name: string; classes: { name: string } | null } | null }[] };

export function ParentsPage() {
  const { school } = useSchool();
  const [rows, setRows] = useState<ParentRow[] | null>(null);
  const [q, setQ] = useState('');
  const [creds, setCreds] = useState<Cred[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const data = await fetchAll((a, b) => supabase.from('parents').select('id,full_name,phone,user_id,student_parents(students(full_name,classes(name)))').eq('school_id', school!.id).order('full_name').order('id').range(a, b));
      setRows(data as unknown as ParentRow[]); setError(null);
    } catch { setError('Could not load the parents. Check your connection and try again.'); }
  }, [school]);
  useEffect(() => { load(); }, [load]);
  if (!rows) return error ? <p role="alert" className="error">{error}</p> : <p>Loading...</p>;

  const needle = q.trim().toLowerCase(); const digits = needle.replace(/\D/g, '');
  const shown = rows.filter((p) => !needle || p.full_name.toLowerCase().includes(needle) || (digits.length >= 4 && p.phone.includes(normalizePhone(digits))));
  const without = rows.filter((p) => !p.user_id);

  async function run(action: 'create' | 'reset', ids: string[]) {
    setBusy(true);
    const r = await makeLogins(action, 'parent', school!.id, ids);
    setBusy(false);
    if (r.error) setError(r.error); else { setError(null); setCreds([...creds, ...r.creds]); load(); }
  }

  return (
    <div className="card">
      <div className="row">
        <input aria-label="Search parents" placeholder="Search by name or phone" value={q} onChange={(e) => setQ(e.target.value)} className="w-320" />
        <button className="btn primary" disabled={busy || without.length === 0} onClick={() => run('create', without.slice(0, 200).map((p) => p.id))}>
          {without.length > 200 ? `Create logins for the next 200 of ${without.length} parents without one` : `Create logins for ${without.length} parent${without.length === 1 ? '' : 's'} without one`}
        </button>
      </div>
      <Err msg={error} />
      <CredentialTable title="New logins" creds={creds} />
      <table className="table"><thead><tr><th>Parent</th><th>Phone</th><th>Children</th><th>Login</th><th /></tr></thead><tbody>
        {shown.map((p) => (
          <tr key={p.id}><td><strong>{p.full_name}</strong></td><td>{p.phone}</td>
            <td>{p.student_parents.map((x) => x.students?.full_name).filter(Boolean).join(', ') || '-'}</td>
            <td>{p.user_id ? 'Has a login' : 'Not invited'}</td>
            <td><button className="btn" disabled={busy} onClick={() => run(p.user_id ? 'reset' : 'create', [p.id])}>{p.user_id ? 'Reset password' : 'Create login'}</button></td></tr>
        ))}
        {shown.length === 0 && <tr><td colSpan={5}>No parents found.</td></tr>}
      </tbody></table>
    </div>
  );
}

type Assignment = { id: string; user_id: string; class_id: string; subject: string | null };
type Teacher = { user_id: string; full_name: string | null };

export function ClassesPage() {
  const { school } = useSchool();
  const { students, classes, reload, loadError } = useStudentData(school!.id);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [assign, setAssign] = useState<Assignment[]>([]);
  const [nc, setNc] = useState({ name: '', section: 'primary' });
  const [na, setNa] = useState({ user_id: '', class_id: '', subject: '' });
  const [error, setError] = useState<string | null>(null);

  const loadMore = useCallback(async () => {
    const t = await supabase.from('members').select('user_id,full_name').eq('school_id', school!.id).eq('role', 'teacher').eq('active', true);
    const a = await supabase.from('teacher_assignments').select('id,user_id,class_id,subject').eq('school_id', school!.id);
    setTeachers((t.data ?? []) as Teacher[]); setAssign((a.data ?? []) as Assignment[]);
  }, [school]);
  useEffect(() => { loadMore(); }, [loadMore]);
  if (!students) return loadError ? <p role="alert" className="error">{loadError}</p> : <p>Loading...</p>;

  const count = (id: string) => students.filter((s) => s.class_id === id).length;
  const tname = (uid: string) => teachers.find((t) => t.user_id === uid)?.full_name ?? 'Teacher';
  const cname = (id: string) => classes.find((c) => c.id === id)?.name ?? '';

  async function addClass(e: FormEvent) {
    e.preventDefault();
    if (!nc.name.trim()) { setError('Enter a class name.'); return; }
    const r = await supabase.from('classes').insert({ school_id: school!.id, name: nc.name.trim(), section: nc.section });
    if (r.error) setError('Could not add the class. The name may already exist.'); else { setError(null); setNc({ ...nc, name: '' }); reload(); }
  }
  async function addAssign(e: FormEvent) {
    e.preventDefault();
    if (!na.user_id || !na.class_id) { setError('Choose a teacher and a class.'); return; }
    const r = await supabase.from('teacher_assignments').insert({ school_id: school!.id, user_id: na.user_id, class_id: na.class_id, subject: na.subject.trim() || null });
    if (r.error) setError('Could not assign. That teacher may already have this class and subject.'); else { setError(null); setNa({ ...na, subject: '' }); loadMore(); }
  }
  async function removeAssign(id: string) { await supabase.from('teacher_assignments').delete().eq('id', id); loadMore(); }

  return (
    <div>
      <Err msg={error} />
      <div className="card"><h3>Classes</h3>
        <table className="table"><thead><tr><th>Class</th><th>Section</th><th>Pupils</th></tr></thead><tbody>
          {classes.map((c) => <tr key={c.id}><td><strong>{c.name}</strong></td><td>{SECTIONS.find((s) => s.key === c.section)?.label}</td><td>{count(c.id)}</td></tr>)}
        </tbody></table>
        <form onSubmit={addClass} className="three"><input aria-label="Class name" placeholder="Class name" value={nc.name} onChange={(e) => setNc({ ...nc, name: e.target.value })} />
          <select aria-label="Section" value={nc.section} onChange={(e) => setNc({ ...nc, section: e.target.value })}>{SECTIONS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
          <button className="btn">Add class</button></form>
      </div>
      <div className="card mt-12"><h3>Teachers and their classes</h3>
        <p className="muted small">A teacher can only see the classes and subjects assigned here.</p>
        <table className="table"><tbody>
          {assign.map((a) => <tr key={a.id}><td>{tname(a.user_id)}</td><td>{cname(a.class_id)}</td><td>{a.subject ?? 'All subjects'}</td><td><button className="btn" onClick={() => removeAssign(a.id)}>Remove</button></td></tr>)}
          {assign.length === 0 && <tr><td>No assignments yet.</td></tr>}
        </tbody></table>
        <form onSubmit={addAssign} className="three">
          <select aria-label="Teacher" value={na.user_id} onChange={(e) => setNa({ ...na, user_id: e.target.value })}><option value="">Teacher</option>{teachers.map((t) => <option key={t.user_id} value={t.user_id}>{t.full_name ?? 'Teacher'}</option>)}</select>
          <select aria-label="Class" value={na.class_id} onChange={(e) => setNa({ ...na, class_id: e.target.value })}><option value="">Class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <input aria-label="Subject" placeholder="Subject (empty for all)" value={na.subject} onChange={(e) => setNa({ ...na, subject: e.target.value })} />
          <button className="btn">Assign</button>
        </form>
      </div>
    </div>
  );
}

export function PeopleSection({ section }: { section: string }) {
  const { school } = useSchool();
  if (!school) return null;
  switch (section) {
    case 'Students': return <StudentsPage />;
    case 'Add student': return <AddStudentPage />;
    case 'Import from Excel': return <div className="card"><ImportPupils school={school} /></div>;
    case 'Parents': return <ParentsPage />;
    case 'Classes': return <ClassesPage />;
    default: return null;
  }
}
