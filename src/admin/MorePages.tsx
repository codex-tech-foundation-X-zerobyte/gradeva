import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { useSchools } from './hooks';
import { summarise } from './logic';
import { formatNaira } from '../lib/format';
import { BarChart, Donut, monthlyCounts } from './Dashboard';

const Msg = ({ text }: { text: string | null }) => (text ? <p role="status">{text}</p> : null);
interface Ticket { id: string; school_id: string; subject: string; status: string; created_at: string }
interface TMsg { id: string; ticket_id: string; from_platform: boolean; body: string; created_at: string }

export function SupportTickets() {
  const { list } = useSchools();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<TMsg[]>([]);
  const [reply, setReply] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => { const { data } = await supabase.from('tickets').select('*').order('created_at', { ascending: false }); setTickets((data ?? []) as Ticket[]); }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!open) return; supabase.from('ticket_messages').select('id,ticket_id,from_platform,body,created_at').eq('ticket_id', open).order('created_at').then(({ data }) => setMsgs((data ?? []) as TMsg[])); }, [open]);
  const t = tickets.find((x) => x.id === open);
  const school = (id: string) => (list ?? []).find((s) => s.id === id)?.name ?? '';

  async function send(e: FormEvent) {
    e.preventDefault(); if (!t || !reply.trim()) return;
    const { error } = await supabase.from('ticket_messages').insert({ ticket_id: t.id, school_id: t.school_id, from_platform: true, body: reply.trim() });
    if (error) { setNote('Could not send the reply.'); return; }
    setReply(''); setNote(null); setOpen(null); setTimeout(() => setOpen(t.id), 0);
  }
  async function setStatus(status: 'open' | 'solved') { if (!t) return; await supabase.from('tickets').update({ status }).eq('id', t.id); load(); }

  return (
    <div className="two-col wide-left">
      <div className="card"><h3>Tickets</h3>
        {tickets.length === 0 && <p className="muted">No support tickets yet.</p>}
        <div className="table-wrap"><table className="table"><tbody>{tickets.map((x) => (
          <tr key={x.id}><td><button className="linkish" onClick={() => setOpen(x.id)}>{x.subject}</button><br /><span className="muted small">{school(x.school_id)}</span></td>
            <td><span className={`dot ${x.status === 'open' ? 'warn' : 'ok'}`} />{x.status === 'open' ? 'Open' : 'Solved'}</td></tr>))}</tbody></table></div></div>
      <div className="card">{!t ? <p className="muted">Choose a ticket to read and reply.</p> : (
        <><h3>{t.subject}</h3><p className="muted small">{school(t.school_id)}</p>
          {msgs.map((m) => <p key={m.id} className={m.from_platform ? 'bubble me' : 'bubble'}>{m.body}</p>)}
          <form onSubmit={send}><label htmlFor="rep">Reply</label><textarea id="rep" rows={3} value={reply} onChange={(e) => setReply(e.target.value)} />
            <div className="row"><button className="btn gold" disabled={!reply.trim()}>Send reply</button>
              <button type="button" className="btn" onClick={() => setStatus(t.status === 'open' ? 'solved' : 'open')}>{t.status === 'open' ? 'Mark solved' : 'Reopen'}</button></div></form>
          <Msg text={note} /></>)}</div>
    </div>
  );
}

export function Analytics() {
  const { list, error } = useSchools();
  const [paid, setPaid] = useState<{ amount: number; paid_at: string }[]>([]);
  useEffect(() => { supabase.from('billing_payments').select('amount,paid_at').eq('status', 'paid').then(({ data }) => setPaid((data ?? []) as { amount: number; paid_at: string }[])); }, []);
  if (error) return <p role="alert" className="error">{error}</p>;
  if (!list) return <p>Loading...</p>;
  const s = summarise(list);
  const byState = new Map<string, number>();
  list.forEach((x) => byState.set(x.state, (byState.get(x.state) ?? 0) + 1));
  const states = [...byState.entries()].sort((a, b) => b[1] - a[1]);
  const plans = new Map<string, number>();
  list.filter((x) => x.status === 'active').forEach((x) => plans.set(x.plan_name ?? 'No plan', (plans.get(x.plan_name ?? 'No plan') ?? 0) + 1));
  const decided = s.active + s.ended; const conv = decided ? Math.round((s.active / decided) * 100) : 0;
  const months = monthlyCounts(list);
  const now = new Date();
  const revenue = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
    const n = paid.filter((p) => { const t = new Date(p.paid_at); return t.getFullYear() === d.getFullYear() && t.getMonth() === d.getMonth(); }).reduce((a, p) => a + p.amount, 0);
    return { label: d.toLocaleString('en-GB', { month: 'short' }), n: Math.round(n / 1000) };
  });
  const total = paid.reduce((a, p) => a + p.amount, 0);
  const avg = list.length ? Math.round(s.students / list.length) : 0;
  const parts = [{ label: 'Active', n: s.active, color: '#4457D6' }, { label: 'Trial', n: s.trials, color: '#F6B042' }, { label: 'Waiting', n: s.waiting, color: '#9AA3C7' }, { label: 'Ended', n: s.ended, color: '#D0463B' }];
  return (
    <div>
      <div className="kpis">
        <div className="card kpi-card"><p className="muted small">Schools in total</p><p className="kpi">{list.length}</p></div>
        <div className="card kpi-card"><p className="muted small">Pupils on the platform</p><p className="kpi">{s.students}</p><p className="muted small">About {avg} per school</p></div>
        <div className="card kpi-card"><p className="muted small">Trial to paid</p><p className="kpi">{conv}%</p><p className="muted small">Active out of active plus ended</p></div>
        <div className="card kpi-card"><p className="muted small">Paid to Gradeva</p><p className="kpi">{formatNaira(total)}</p><p className="muted small">All time, through Paystack</p></div>
      </div>
      <div className="two-col">
        <div className="card"><h3>New schools per month</h3><BarChart data={months} /></div>
        <div className="card"><h3>Money received per month (₦ thousands)</h3><BarChart data={revenue} /></div>
      </div>
      <div className="two-col">
        <div className="card"><h3>Schools by status</h3><Donut parts={parts} /></div>
        <div className="card"><h3>Active schools by plan</h3><div className="table-wrap"><table className="table"><tbody>{[...plans.entries()].map(([k, n]) => <tr key={k}><td>{k}</td><td>{n}</td></tr>)}
          {plans.size === 0 && <tr><td className="muted">No active schools yet.</td></tr>}</tbody></table></div></div>
      </div>
      <div className="card" style={{ marginTop: 16 }}><h3>Schools by state</h3><div className="table-wrap"><table className="table"><tbody>{states.map(([k, n]) => <tr key={k}><td>{k}</td><td>{n}</td></tr>)}</tbody></table></div></div>
    </div>
  );
}

export function Announcements() {
  const [rows, setRows] = useState<{ id: string; title: string; audience: string; created_at: string }[]>([]);
  const [f, setF] = useState({ title: '', body: '', audience: 'all' });
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => { const { data } = await supabase.from('announcements').select('id,title,audience,created_at').order('created_at', { ascending: false }).limit(20); setRows(data ?? []); }, []);
  useEffect(() => { load(); }, [load]);
  async function send(e: FormEvent) {
    e.preventDefault();
    const { data, error } = await supabase.rpc('announce', { p_title: f.title, p_body: f.body, p_audience: f.audience });
    if (error) { setNote(error.message.includes('write') ? 'Write a title and a message.' : 'You are not allowed to send announcements, or it failed.'); return; }
    setNote(`Sent to ${data as number} school owner${data === 1 ? '' : 's'}.`); setF({ title: '', body: '', audience: 'all' }); load();
  }
  return (
    <div className="two-col">
      <form className="card" onSubmit={send}><h3>New announcement</h3>
        <label htmlFor="at">Title</label><input id="at" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
        <label htmlFor="ab">Message</label><textarea id="ab" rows={4} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        <label htmlFor="aa">Send to</label><select id="aa" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}>
          <option value="all">All school owners</option><option value="trial">Schools on trial</option><option value="active">Active schools</option></select>
        <p><button className="btn gold" disabled={!f.title.trim() || !f.body.trim()}>Send announcement</button></p><Msg text={note} /></form>
      <div className="card"><h3>Sent so far</h3>{rows.length === 0 && <p className="muted">Nothing sent yet.</p>}
        <div className="table-wrap"><table className="table"><tbody>{rows.map((r) => <tr key={r.id}><td>{r.title}</td><td>{r.audience}</td><td>{new Date(r.created_at).toLocaleDateString('en-GB')}</td></tr>)}</tbody></table></div></div>
    </div>
  );
}

export function PlatformSettings() {
  const [days, setDays] = useState('30');
  const [team, setTeam] = useState<{ user_id: string; email: string; role: string }[]>([]);
  const [add, setAdd] = useState({ email: '', role: 'support' });
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    const [d, t] = await Promise.all([supabase.from('platform_settings').select('value').eq('key', 'trial_days').maybeSingle(), supabase.rpc('platform_team')]);
    if (d.data) setDays(d.data.value); setTeam((t.data ?? []) as typeof team);
  }, []);
  useEffect(() => { load(); }, [load]);
  async function saveDays() {
    const n = Number(days);
    if (!Number.isInteger(n) || n < 1 || n > 365) { setNote('Trial length must be a whole number of days from 1 to 365.'); return; }
    const { error } = await supabase.from('platform_settings').upsert({ key: 'trial_days', value: String(n) });
    setNote(error ? 'Only the super admin can change this.' : 'Saved. It applies to schools whose trial starts from now.');
  }
  async function addMember(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.rpc('add_platform_admin', { p_email: add.email.trim(), p_role: add.role });
    setNote(error ? 'Could not add. The person needs a Gradeva login first, and only the super admin can add people.' : 'Added.'); if (!error) { setAdd({ email: '', role: 'support' }); load(); }
  }
  async function remove(id: string) { if (!window.confirm('Remove this person from the platform team?')) return; const { error } = await supabase.rpc('remove_platform_admin', { p_user: id }); setNote(error ? 'That did not work.' : 'Removed.'); load(); }
  return (
    <div className="two-col">
      <div className="card"><h3>Free trial</h3><label htmlFor="td">Trial length in days</label><input id="td" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
        <p><button className="btn gold" onClick={saveDays}>Save</button></p><Msg text={note} /></div>
      <div className="card"><h3>Platform team</h3>
        <div className="table-wrap"><table className="table"><tbody>{team.map((m) => <tr key={m.user_id}><td>{m.email}</td><td>{m.role}</td><td><button className="btn" onClick={() => remove(m.user_id)}>Remove</button></td></tr>)}</tbody></table></div>
        <form onSubmit={addMember} className="two"><input aria-label="Email" type="email" placeholder="Email" value={add.email} onChange={(e) => setAdd({ ...add, email: e.target.value })} />
          <select aria-label="Role" value={add.role} onChange={(e) => setAdd({ ...add, role: e.target.value })}><option value="support">Support</option><option value="billing">Billing</option></select>
          <button className="btn" disabled={!add.email.trim()}>Add person</button></form></div>
    </div>
  );
}

export function BillingPayments() {
  const { list } = useSchools();
  const [rows, setRows] = useState<{ id: string; school_id: string; period: string; amount: number; status: string; reference: string; created_at: string }[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => { const { data } = await supabase.from('billing_payments').select('*').order('created_at', { ascending: false }).limit(100); setRows(data ?? []); }, []);
  useEffect(() => { load(); }, [load]);
  const name = (id: string) => (list ?? []).find((s) => s.id === id)?.name ?? '';
  async function check(id: string) {
    const { data, error } = await supabase.functions.invoke('paystack-verify', { body: { kind: 'billing', id } });
    setNote(error || data?.error ? (data?.error ?? 'Could not check with Paystack.') : data.message); load();
  }
  return (
    <div className="card"><Msg text={note} />
      <div className="table-wrap"><table className="table"><thead><tr><th>School</th><th>Period</th><th>Amount</th><th>When</th><th>Status</th><th /></tr></thead><tbody>
        {rows.map((r) => (
          <tr key={r.id}><td>{name(r.school_id)}</td><td>{r.period === 'year' ? 'Year' : 'Term'}</td><td>{formatNaira(r.amount)}</td><td>{new Date(r.created_at).toLocaleDateString('en-GB')}</td>
            <td>{r.status === 'paid' ? <><span className="dot ok" />Paid</> : <><span className="dot warn" />Waiting</>}</td>
            <td>{r.status !== 'paid' && <button className="btn" onClick={() => check(r.id)}>Check with Paystack</button>}</td></tr>))}
        {rows.length === 0 && <tr><td colSpan={6}>No payments yet.</td></tr>}</tbody></table></div>
      <p className="muted small">A payment that stays Waiting for more than a few minutes usually means the parent did not finish paying. Check with Paystack to be sure.</p></div>
  );
}
