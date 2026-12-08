import { useCallback, useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { ROOT_DOMAIN, supabase } from '../lib/supabase';
import { schoolHomeUrl } from '../lib/tenant';
import { CredentialTable, type Cred } from '../people/Credentials';
import { loadClasses, loadStudents, makeLogins } from '../people/api';
import { nextAdmissionNo } from '../people/logic';
import { Err } from '../setup/shared';
import { STATUS_DOT, STATUS_WORD, type ApplicationRow } from './logic';

/** Registrar and proprietor: switch applications on, share the link, decide and admit. */
export function AdmissionsPage() {
  const { school } = useSchool();
  const [rows, setRows] = useState<ApplicationRow[] | null>(null); const [open, setOpen] = useState<boolean | null>(null);
  const [filter, setFilter] = useState<'open' | 'all'>('open'); const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [withLogin, setWithLogin] = useState(true); const [creds, setCreds] = useState<Cred[]>([]);
  const [admitting, setAdmitting] = useState<string | null>(null); const [cls, setCls] = useState(''); const [adm, setAdm] = useState('');
  const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    const [a, s] = await Promise.all([supabase.from('applications').select('id,child_name,date_of_birth,class_wanted,parent_name,parent_phone,note,status,decision_note,created_at').eq('school_id', school!.id).order('created_at', { ascending: false }), supabase.from('schools').select('admissions_open').eq('id', school!.id).single()]);
    setRows((a.data ?? []) as ApplicationRow[]); setOpen(Boolean(s.data?.admissions_open));
  }, [school]);
  useEffect(() => { load(); loadClasses(school!.id).then((c) => setClasses(c as { id: string; name: string }[])); }, [school, load]);
  if (!rows || open === null) return <p>Loading...</p>;
  const link = schoolHomeUrl(school!.slug, ROOT_DOMAIN, window.location).replace(/\/(\?|$)/, '/apply$1');
  async function toggle() {
    const { error } = await supabase.from('schools').update({ admissions_open: !open }).eq('id', school!.id);
    if (error) setErr('Could not change this. Only the proprietor can.'); else { setErr(null); setOpen(!open); }
  }
  async function decide(id: string, status: 'waitlist' | 'declined' | 'new') {
    setErr(null); setMsg(null);
    const { error } = await supabase.rpc('decide_application', { p_id: id, p_status: status, p_note: null });
    if (error) setErr('Could not save that decision.'); else load();
  }
  async function startAdmit(a: ApplicationRow) {
    setAdmitting(a.id); setErr(null); setMsg(null);
    const guess = classes.find((c) => c.name.toLowerCase() === a.class_wanted.toLowerCase())?.id ?? '';
    setCls(guess);
    const students = await loadStudents(school!.id); setAdm(nextAdmissionNo(students.map((s) => s.admission_no), new Date().getFullYear()));
  }
  async function admit(a: ApplicationRow) {
    if (!cls) { setErr('Choose the class.'); return; }
    const { data: studentId, error } = await supabase.rpc('admit_application', { p_id: a.id, p_class: cls, p_admission_no: adm });
    if (error) setErr(error.message.startsWith('that admission number') ? 'That admission number is already used. Change it.' : error.message.startsWith('enter an admission') ? 'Enter an admission number.' : 'Could not admit this child.');
    else {
      setAdmitting(null); load();
      if (!withLogin) { setMsg(`${a.child_name} is admitted. Create the parent's login later from Students.`); return; }
      const link = await supabase.from('student_parents').select('parent_id,parents(id,user_id)').eq('student_id', studentId).limit(1);
      const parent = ((link.data ?? [])[0] as unknown as { parent_id: string; parents: { id: string; user_id: string | null } | null } | undefined)?.parents;
      if (!parent) { setMsg(`${a.child_name} is admitted. Create the parent's login from Students.`); return; }
      if (parent.user_id) { setMsg(`${a.child_name} is admitted. This phone number already has a parent login, so the child is added to it.`); return; }
      const r = await makeLogins('create', 'parent', school!.id, [parent.id]);
      if (r.error || !r.creds.length) { setMsg(`${a.child_name} is admitted, but the parent's login could not be made. Create it from Students.`); return; }
      setMsg(`${a.child_name} is admitted and the parent's login is ready. Give it to the parent now: it cannot be shown again.`); setCreds(r.creds);
    }
  }
  async function remove(id: string) { const { error } = await supabase.from('applications').delete().eq('id', id); if (error) setErr('Could not delete.'); else load(); }
  const shown = rows.filter((r) => filter === 'all' || r.status === 'new' || r.status === 'waitlist');
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="card"><h3>Online admission</h3>
        <p><span className={`dot ${open ? 'ok' : 'warn'}`} />{open ? 'Parents can apply online.' : 'Applications are switched off. Parents cannot apply.'}</p>
        <div className="row"><button className="btn" onClick={toggle}>{open ? 'Stop taking applications' : 'Start taking applications'}</button></div>
        {open && <p className="muted small" style={{ overflowWrap: 'anywhere' }}>Share this link: <strong>{link}</strong></p>}
        <p className="muted small">Applicants' details are private to your school. Delete an application once you no longer need it.</p></section>
      <section className="card"><div className="row"><h3 style={{ margin: 0 }}>Applicants</h3>
        <select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as 'open' | 'all')} style={{ maxWidth: 200 }}><option value="open">Needs a decision</option><option value="all">Everyone</option></select></div>
        {shown.length === 0 ? <p className="muted">No applications here.</p> : (
          <div className="table-wrap"><table className="table"><thead><tr><th>Child</th><th>Class</th><th>Parent</th><th>Status</th><th /></tr></thead><tbody>
            {shown.map((a) => (<tr key={a.id}>
              <td><strong>{a.child_name}</strong><div className="muted small">{a.date_of_birth ?? 'Date of birth not given'} · {new Date(a.created_at).toLocaleDateString('en-GB')}</div>{a.note && <div className="small">{a.note}</div>}</td>
              <td>{a.class_wanted}</td><td>{a.parent_name}<div className="muted small"><a href={`tel:+${a.parent_phone}`}>0{a.parent_phone.slice(3)}</a></div></td>
              <td><span className={`dot ${STATUS_DOT[a.status]}`} />{STATUS_WORD[a.status]}</td>
              <td>{a.status === 'admitted' ? <span className="muted small">In Students</span> : admitting === a.id ? (
                <div style={{ display: 'grid', gap: 6, minWidth: 190 }}>
                  <select aria-label="Class to admit to" value={cls} onChange={(e) => setCls(e.target.value)}><option value="">Choose a class</option>{classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                  <input aria-label="Admission number" value={adm} onChange={(e) => setAdm(e.target.value)} />
                  <label className="check"><input type="checkbox" checked={withLogin} onChange={(e) => setWithLogin(e.target.checked)} />Create the parent's login</label>
                  <div className="row"><button className="btn gold" onClick={() => admit(a)}>Admit</button><button className="btn" onClick={() => setAdmitting(null)}>Cancel</button></div></div>
              ) : (<div className="row"><button className="btn gold" onClick={() => startAdmit(a)}>Admit</button>
                {a.status !== 'waitlist' && <button className="btn" onClick={() => decide(a.id, 'waitlist')}>Waiting list</button>}
                {a.status !== 'declined' && <button className="btn" onClick={() => decide(a.id, 'declined')}>Decline</button>}
                {a.status === 'declined' && <button className="btn" onClick={() => remove(a.id)}>Delete</button>}</div>)}</td></tr>))}
          </tbody></table></div>)}
        <Err msg={err} />{msg && <p role="status">{msg}</p>}
        <CredentialTable title="Parent login, shown once" creds={creds} /></section>
    </div>
  );
}
