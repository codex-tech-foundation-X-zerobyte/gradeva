import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { toCsv } from '../results/logic';
import { useAuth } from '../auth/AuthContext';
import { useSchool } from '../auth/SchoolContext';
import { fetchAll } from '../lib/fetchAll';
import { supabase } from '../lib/supabase';
import { CredentialTable, type Cred } from '../people/Credentials';
import { useFeeData } from '../fees/useFeeData';
import { totals } from '../fees/logic';
import { formatNaira } from '../lib/format';
import { actionLabel } from '../admin/logic';
import { loadClasses as loadClassList, loadStudents } from '../people/api';
import type { SchoolRow } from '../setup/shared';
import { Branding, ClassesAndTerms } from '../setup/StepsA';
import { Payments } from '../setup/StepsB';
import { SetupWizard } from '../setup/SetupWizard';
import { PaystackCard } from './PaystackCard';
import { PayoutCard } from './PayoutCard';
import { Billing } from './Billing';
import { useAi } from '../ai/api';
import { AiNotice } from '../ai/AiNotice';
import { ROLE_LABEL, type WorkspaceKey } from '../lib/roles';

const useSchoolRow = () => {
  const { school } = useSchool();
  const [row, setRow] = useState<SchoolRow | null>(null);
  const load = useCallback(async () => { if (!school) return; const { data } = await supabase.from('schools').select('*').eq('id', school.id).single(); setRow(data as SchoolRow); }, [school]);
  useEffect(() => { load(); }, [load]);
  return { row, reload: load };
};
const noop = () => undefined;

export function OwnerOverview() {
  const { school } = useSchool();
  const { data } = useFeeData(school?.id ?? '');
  const [extra, setExtra] = useState<{ staff: number; today: number | null; activity: { id: number; created_at: string; action: string }[] }>({ staff: 0, today: null, activity: [] });
  useEffect(() => {
    if (!school) return;
    const day = new Date().toISOString().slice(0, 10);
    (async () => {
      const [m, att, log] = await Promise.all([
        supabase.from('members').select('id', { count: 'exact', head: true }).eq('school_id', school.id).eq('active', true),
        supabase.from('attendance').select('status').eq('school_id', school.id).eq('day', day),
        supabase.from('audit_log').select('id,created_at,action').eq('school_id', school.id).order('created_at', { ascending: false }).limit(5),
      ]);
      const rows = (att.data ?? []) as { status: string }[];
      setExtra({ staff: m.count ?? 0, today: rows.length ? Math.round((rows.filter((r) => r.status !== 'absent').length / rows.length) * 100) : null, activity: log.data ?? [] });
    })();
  }, [school]);
  if (!data) return <p>Loading...</p>;
  const t = totals(data.rows);
  const owing = data.rows.filter((r) => r.balance > 0).length;
  const bySection = new Map<string, { due: number; paid: number }>();
  data.kids.forEach((k) => {
    const r = data.rows.find((x) => x.id === k.id); if (!r) return;
    const key = k.class_name ?? 'No class'; const cur = bySection.get(key) ?? { due: 0, paid: 0 };
    bySection.set(key, { due: cur.due + r.due, paid: cur.paid + Math.min(r.paid, r.due) });
  });
  return (
    <div>
      <section className="hero-banner"><h2>{data.info?.current_session ? `Term ${data.info.current_term}` : 'Setup'}</h2><p>{data.info?.current_session ? `${data.info.current_session} session at ${school?.name}` : 'Finish setup to start your term.'}</p></section>
      <div className="kpis">
        <div className="card"><p className="muted small">Pupils</p><p className="kpi">{data.kids.length}</p><p className="muted small">{extra.staff} active staff</p></div>
        <div className="card"><p className="muted small">Fees collected this term</p><p className="kpi">{t.percent}%</p><p className="muted small">{formatNaira(t.collected)} of {formatNaira(t.expected)}</p></div>
        <div className="card"><p className="muted small">Outstanding fees</p><p className="kpi">{formatNaira(t.outstanding)}</p><p className="muted small">{owing} pupils</p></div>
        <div className="card"><p className="muted small">Attendance today</p><p className="kpi">{extra.today === null ? 'None yet' : `${extra.today}%`}</p></div>
      </div>
      <div className="two-col">
        <div className="card"><h3>Fee collection by class</h3>{bySection.size === 0 && <p className="muted">No fees set yet.</p>}
          {[...bySection.entries()].map(([k, v]) => { const pct = v.due ? Math.round((v.paid / v.due) * 100) : 0; return (
            <div key={k} className="bar-row"><span>{k}</span><div className="bar" role="img" aria-label={`${k}: ${pct}% collected`}><i style={{ width: `${pct}%` }} /></div><b>{pct}%</b></div>); })}</div>
        <div className="card"><h3>Recent activity</h3>{extra.activity.length === 0 && <p className="muted">Nothing recorded yet.</p>}
          {extra.activity.map((a) => <p key={a.id} className="small"><strong>{actionLabel(a.action)}</strong> · {new Date(a.created_at).toLocaleDateString('en-GB')}</p>)}</div>
      </div>
    </div>
  );
}

interface Member { id: string; user_id: string; role: WorkspaceKey; full_name: string | null; active: boolean }

export function StaffAndRoles() {
  const { school } = useSchool();
  const { session } = useAuth();
  const [list, setList] = useState<Member[]>([]);
  const [f, setF] = useState({ name: '', identifier: '', role: 'teacher' });
  const [creds, setCreds] = useState<Cred[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => { if (!school) return; const { data } = await supabase.from('members').select('id,user_id,role,full_name,active').eq('school_id', school.id).order('role'); setList((data ?? []) as Member[]); }, [school]);
  useEffect(() => { load(); }, [load]);

  async function add(e: FormEvent) {
    e.preventDefault(); if (!school) return;
    const { data, error } = await supabase.functions.invoke('create-login', { body: { action: 'staff', school_id: school.id, full_name: f.name, identifier: f.identifier, role: f.role } });
    if (error || data?.error) { setMsg(data?.error ?? 'Could not add this person.'); return; }
    setCreds([{ ...data.results[0], login: `${f.name} (${f.identifier})` }]); setMsg(null); setF({ name: '', identifier: '', role: 'teacher' }); load();
  }
  async function reset(m: Member) {
    if (!school || !window.confirm(`Reset the password for ${m.full_name ?? 'this person'}?`)) return;
    const { data, error } = await supabase.functions.invoke('create-login', { body: { action: 'reset', kind: 'staff', school_id: school.id, target_ids: [m.user_id] } });
    if (error || data?.error) { setMsg(data?.error ?? 'Could not reset.'); return; }
    setCreds(data.results as Cred[]); setMsg(null);
  }
  async function toggle(m: Member) { const { error } = await supabase.from('members').update({ active: !m.active }).eq('id', m.id); setMsg(error ? 'That did not work.' : null); load(); }

  return (
    <div>
      <div className="card"><table className="table"><thead><tr><th>Name</th><th>Role</th><th>Status</th><th /></tr></thead><tbody>
        {list.map((m) => { const me = m.user_id === session?.user.id; return (
          <tr key={m.id}><td><span className="avatar" aria-hidden="true">{(m.full_name ?? '?').slice(0, 1).toUpperCase()}</span>{m.full_name ?? 'Unnamed'}</td><td>{ROLE_LABEL[m.role]}</td>
            <td><span className={`dot ${m.active ? 'ok' : 'bad'}`} />{m.active ? 'Active' : 'Disabled'}</td>
            <td>{m.role !== 'owner' && !me && <><button className="btn" onClick={() => reset(m)}>Reset password</button> <button className="btn" onClick={() => toggle(m)}>{m.active ? 'Disable' : 'Enable'}</button></>}</td></tr>); })}</tbody></table></div>
      <form className="card mt-16" onSubmit={add}><h3>Add a person</h3>
        <div className="three"><input aria-label="Name" placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <input aria-label="Phone or email" placeholder="Phone or email" value={f.identifier} onChange={(e) => setF({ ...f, identifier: e.target.value })} />
          <select aria-label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="teacher">Teacher</option><option value="bursar">Bursar</option><option value="principal">Principal</option><option value="registrar">Registrar</option></select></div>
        <p><button className="btn primary" disabled={!f.name.trim() || !f.identifier.trim()}>Create login</button></p></form>
      {msg && <p role="alert" className="error">{msg}</p>}
      <CredentialTable title="New login" creds={creds} />
    </div>
  );
}

export function SchoolAuditLog() {
  const { school } = useSchool();
  const [rows, setRows] = useState<{ id: number; created_at: string; action: string }[] | null>(null);
  useEffect(() => { if (school) supabase.from('audit_log').select('id,created_at,action').eq('school_id', school.id).order('created_at', { ascending: false }).limit(100).then(({ data }) => setRows(data ?? [])); }, [school]);
  if (!rows) return <p>Loading...</p>;
  return <div className="card"><table className="table"><thead><tr><th>When</th><th>What happened</th></tr></thead><tbody>
    {rows.map((r) => <tr key={r.id}><td>{new Date(r.created_at).toLocaleString('en-GB')}</td><td>{actionLabel(r.action)}</td></tr>)}{rows.length === 0 && <tr><td colSpan={2}>Nothing recorded yet.</td></tr>}</tbody></table></div>;
}

export function PaymentSettings() {
  const { row, reload } = useSchoolRow();
  if (!row) return <p>Loading...</p>;
  return <div><section className="card"><h3>Payment methods</h3><p className="muted">Turn on only what your school wants. All three are optional.</p>
    <p><span className={`dot ${row.paystack_enabled ? 'ok' : 'warn'}`} />Own Paystack: {row.paystack_enabled ? 'on' : 'off'}</p>
    <p><span className={`dot ${row.paystack_subaccount_enabled ? 'ok' : 'warn'}`} />Paystack subaccount (parents pay one account, Gradeva settles to your bank): {row.paystack_subaccount_enabled ? 'on' : 'off. Gradeva switches it on once your bank account is checked.'}</p>
    <p><span className={`dot ${row.payment_methods.transfer.enabled ? 'ok' : 'warn'}`} />Your own bank account, paid offline with proof: {row.payment_methods.transfer.enabled ? 'on' : 'off'}</p>
    <p className="muted small">Your school pays Paystack's fee. Parents only pay the invoice amount.</p></section><PaystackCard row={row} reload={reload} /><PayoutCard /><div className="card"><h3>Bank transfer, cash and POS</h3><Payments school={row} refresh={reload} next={noop} /></div></div>;
}


/** Owner view of today's AI use against the plan's free daily cap. */
function AiUsageCard() {
  const { status } = useAi();
  if (!status.enabled) return null;
  return (
    <section className="card mt-16"><h3>AI helper</h3>
      <p>AI today: <strong>{status.usedToday} of {status.dailyCap}</strong> free requests used
        {status.remainingKobo > 0 ? `, with ${formatNaira(status.remainingKobo / 100)} of AI credit for overflow.` : '.'}</p>
      <AiNotice status={status} />
    </section>
  );
}

interface Ticket { id: string; subject: string; status: string }

export function SchoolSettings() {
  const { school } = useSchool();
  const { row, reload } = useSchoolRow();
  const [tab, setTab] = useState<'setup' | 'profile' | 'term' | 'billing' | 'export' | 'support'>(new URLSearchParams(window.location.search).get('tab') === 'setup' ? 'setup' : new URLSearchParams(window.location.search).has('reference') ? 'billing' : 'profile');
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [subject, setSubject] = useState(''); const [body, setBody] = useState(''); const [msg, setMsg] = useState<string | null>(null);
  const loadT = useCallback(async () => { const { data } = await supabase.from('tickets').select('id,subject,status').order('created_at', { ascending: false }); setTickets((data ?? []) as Ticket[]); }, []);
  useEffect(() => { loadT(); }, [loadT]);
  if (!row || !school) return <p>Loading...</p>;

  async function exportCsv() {
    const [students, classes] = await Promise.all([loadStudents(school!.id), loadClassList(school!.id)]);
    const cn = new Map(classes.map((c) => [c.id, c.name]));
    const csv = toCsv([['admission_no', 'full_name', 'class', 'parent_phone'], ...students.map((s) => [s.admission_no, s.full_name, cn.get(s.class_id ?? '') ?? '', s.student_parents[0]?.parents?.phone ?? ''])]);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `${school!.slug}-pupils.csv`; a.click(); URL.revokeObjectURL(a.href);
  }
  async function raise(e: FormEvent) {
    e.preventDefault();
    const t = await supabase.from('tickets').insert({ school_id: school!.id, subject: subject.trim() }).select('id').single();
    if (t.error || !t.data) { setMsg('Could not send. The subject needs at least 3 letters.'); return; }
    await supabase.from('ticket_messages').insert({ ticket_id: t.data.id, school_id: school!.id, from_platform: false, body: body.trim() || subject.trim() });
    setSubject(''); setBody(''); setMsg('Sent. We will reply here.'); loadT();
  }
  const tabs: [typeof tab, string][] = [['setup', 'Setup'], ['profile', 'School profile'], ['term', 'Term and classes'], ['billing', 'Plan and billing'], ['export', 'Export pupils'], ['support', 'Support']];
  return (
    <div>
      <div className="row">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'btn primary' : 'btn'} onClick={() => setTab(k)}>{l}</button>)}</div>
      <div className="card">
        {tab === 'setup' && <SetupWizard />}
        {tab === 'profile' && <Branding school={row} refresh={reload} next={noop} />}
        {tab === 'term' && <ClassesAndTerms school={row} refresh={reload} next={noop} />}
        {tab === 'billing' && <><Billing row={row} reload={reload} /><AiUsageCard /></>}
        {tab === 'export' && <><p>Download every pupil with class and a parent phone number as a CSV file that opens in Excel.</p><button className="btn primary" onClick={exportCsv}>Download pupils</button></>}
        {tab === 'support' && <>
          <form onSubmit={raise}><label htmlFor="ts">Subject</label><input id="ts" value={subject} onChange={(e) => setSubject(e.target.value)} />
            <label htmlFor="tb">What do you need help with?</label><textarea id="tb" rows={3} value={body} onChange={(e) => setBody(e.target.value)} />
            <p><button className="btn primary" disabled={subject.trim().length < 3}>Send to Gradeva support</button></p></form>
          {msg && <p role="status">{msg}</p>}
          <table className="table"><tbody>{tickets.map((t) => <tr key={t.id}><td>{t.subject}</td><td><span className={`dot ${t.status === 'open' ? 'warn' : 'ok'}`} />{t.status === 'open' ? 'Open' : 'Solved'}</td></tr>)}</tbody></table></>}
      </div>
    </div>
  );
}

interface Assign { class_id: string; subject: string | null }

export function MyClasses() {
  const { school } = useSchool();
  const { session } = useAuth();
  const [rows, setRows] = useState<{ name: string; subject: string | null; pupils: number }[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    if (!school || !session) return;
    (async () => { try {
      const [a, c, s] = await Promise.all([
        supabase.from('teacher_assignments').select('class_id,subject').eq('school_id', school.id).eq('user_id', session.user.id),
        loadClassList(school.id), fetchAll((p, q) => supabase.from('students').select('class_id').eq('school_id', school.id).order('id').range(p, q)),
      ]);
      const cn = new Map(c.map((x) => [x.id, x.name]));
      const count = new Map<string, number>(); s.forEach((x: { class_id: string | null }) => { if (x.class_id) count.set(x.class_id, (count.get(x.class_id) ?? 0) + 1); });
      setRows(((a.data ?? []) as Assign[]).map((x) => ({ name: cn.get(x.class_id) ?? '', subject: x.subject, pupils: count.get(x.class_id) ?? 0 })));
      } catch { setLoadError('Could not load your classes. Check your connection and try again.'); }
    })();
  }, [school, session]);
  if (!rows) return loadError ? <p role="alert" className="error">{loadError}</p> : <p>Loading...</p>;
  if (rows.length === 0) return <div className="card"><p>You have not been given a class yet. Ask the proprietor or registrar.</p></div>;
  return <div className="kpis">{rows.map((r, i) => <div className="card" key={i}><h3>{r.name}</h3><p className="muted">{r.subject ?? 'Class teacher'}</p><p>{r.pupils} pupils</p></div>)}</div>;
}

export function StudentHome() {
  const { school } = useSchool();
  const [name, setName] = useState<string | null>(null);
  useEffect(() => { supabase.from('students').select('full_name').limit(1).maybeSingle().then(({ data }) => setName(data?.full_name ?? null)); }, []);
  return (
    <div>
      <section className="hero-banner"><h2>{name ? `Hello, ${name.split(' ')[0]}` : 'Hello'}</h2><p>{school?.name}</p></section>
      <div className="kpis"><div className="card"><h3>Results</h3><p className="muted">See your report card once your school releases it.</p></div>
        <div className="card"><h3>Attendance</h3><p className="muted">See the days you were present or absent.</p></div>
        <div className="card"><h3>Notices</h3><p className="muted">Read messages from your school.</p></div></div>
    </div>
  );
}
