import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useSchool } from '../auth/SchoolContext';
import { localDate } from '../attendance/logic';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';

export const LEAVE_KINDS: { key: string; label: string }[] = [{ key: 'sick', label: 'Sick leave' }, { key: 'casual', label: 'Casual leave' }, { key: 'maternity', label: 'Maternity leave' }, { key: 'paternity', label: 'Paternity leave' }, { key: 'other', label: 'Other' }];
export interface LeaveRow { id: string; user_id: string; kind: string; from_day: string; to_day: string; reason: string; status: 'waiting' | 'approved' | 'declined'; decision_note: string | null }
const kindLabel = (k: string) => LEAVE_KINDS.find((x) => x.key === k)?.label ?? k;
const dText = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
/** Inclusive number of days. */
export const leaveDays = (from: string, to: string) => Math.round((new Date(`${to}T12:00:00Z`).getTime() - new Date(`${from}T12:00:00Z`).getTime()) / 86400000) + 1;
export function validateLeave(from: string, to: string, reason: string, today: string): string | null {
  if (!from || !to) return 'Choose the first and last day.';
  if (to < from) return 'The last day cannot be before the first day.';
  if (leaveDays(from, to) > 90) return 'Leave cannot be longer than 90 days.';
  if (to < today) return 'The leave has already ended. Ask the proprietor to mark it on the register instead.';
  if (reason.length > 300) return 'Keep the reason under 300 letters.';
  return null;
}
const DOT: Record<LeaveRow['status'], string> = { waiting: 'warn', approved: 'ok', declined: 'bad' };
const WORD: Record<LeaveRow['status'], string> = { waiting: 'Waiting', approved: 'Approved', declined: 'Declined' };

/** Every staff member can ask for leave. The principal and proprietor also see the requests waiting for them. */
export function StaffLeave({ role }: { role: string }) {
  const { school } = useSchool(); const { session } = useAuth(); const me = session?.user.id;
  const decider = role === 'owner' || role === 'principal';
  const [rows, setRows] = useState<LeaveRow[] | null>(null); const [names, setNames] = useState<Record<string, string>>({});
  const [kind, setKind] = useState('sick'); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [reason, setReason] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null); const today = localDate();

  const load = useCallback(async () => {
    if (!school) return;
    const [l, m] = await Promise.all([supabase.from('staff_leave').select('id,user_id,kind,from_day,to_day,reason,status,decision_note').eq('school_id', school.id).order('from_day', { ascending: false }),
      supabase.from('members').select('user_id,full_name').eq('school_id', school.id)]);
    setRows((l.data ?? []) as LeaveRow[]); setNames(Object.fromEntries(((m.data ?? []) as { user_id: string; full_name: string | null }[]).map((x) => [x.user_id, x.full_name ?? 'Unnamed'])));
  }, [school]);
  useEffect(() => { load(); }, [load]);
  if (!rows) return <p>Loading...</p>;
  const mine = rows.filter((r) => r.user_id === me); const waiting = rows.filter((r) => r.status === 'waiting' && (r.user_id !== me || role === 'owner'));

  async function ask() {
    const problem = validateLeave(from, to, reason, today); if (problem) { setError(problem); setMsg(null); return; }
    setError(null); setMsg(null);
    const { error: e } = await supabase.from('staff_leave').insert({ school_id: school!.id, kind, from_day: from, to_day: to, reason: reason.trim() });
    if (e) { setError('Could not send the request. Try again.'); return; }
    setMsg('Request sent. You will be told when it is decided.'); setFrom(''); setTo(''); setReason(''); load();
  }
  async function cancel(id: string) { const { error: e } = await supabase.from('staff_leave').delete().eq('id', id); if (e) setError('Could not withdraw the request.'); else load(); }
  async function decide(id: string, approve: boolean) {
    setError(null); setMsg(null);
    const { error: e } = await supabase.rpc('decide_leave', { p_id: id, p_approve: approve, p_note: notes[id] || null });
    if (e) { setError(e.message.includes('already decided') ? 'That request was already decided.' : 'Could not save the decision.'); return; }
    setMsg(approve ? 'Leave approved. The person has been told.' : 'Leave declined. The person has been told.'); load();
  }

  return (
    <div className="two-col" style={{ marginTop: 0, alignItems: 'start' }}>
      <section className="card"><h3>Request leave</h3>
        <div className="row">
          <label>Type<select aria-label="Type of leave" value={kind} onChange={(e) => setKind(e.target.value)}>{LEAVE_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}</select></label>
          <label>From<input type="date" aria-label="From" value={from} min={today} onChange={(e) => { setFrom(e.target.value); if (!to || to < e.target.value) setTo(e.target.value); }} /></label>
          <label>To<input type="date" aria-label="To" value={to} min={from || today} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
        <label htmlFor="lr">Reason</label><textarea id="lr" rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Err msg={error} />{msg && <p role="status">{msg}</p>}
        <p><button className="btn gold" onClick={ask}>Send request</button></p>
        <h3>My requests</h3>
        <div className="table-wrap"><table className="table"><tbody>
          {mine.map((r) => (
            <tr key={r.id}><td>{kindLabel(r.kind)} · {dText(r.from_day)}{r.to_day !== r.from_day ? ` to ${dText(r.to_day)}` : ''}, {leaveDays(r.from_day, r.to_day)} day{leaveDays(r.from_day, r.to_day) === 1 ? '' : 's'}{r.decision_note && <div className="muted small">{r.decision_note}</div>}</td>
              <td><span className={`dot ${DOT[r.status]}`} />{WORD[r.status]}</td><td>{r.status === 'waiting' && <button className="btn" onClick={() => cancel(r.id)} aria-label={`Withdraw request from ${dText(r.from_day)}`}>Withdraw</button>}</td></tr>
          ))}
          {mine.length === 0 && <tr><td>No requests yet.</td></tr>}
        </tbody></table></div>
      </section>
      {decider && (
        <section className="card"><h3>Waiting for approval</h3>
          {waiting.map((r) => (
            <div key={r.id} style={{ borderBottom: '1px solid var(--line)', padding: '10px 0' }}>
              <strong>{names[r.user_id] ?? 'Unnamed'}</strong>
              <div className="muted small">{kindLabel(r.kind)} · {dText(r.from_day)}{r.to_day !== r.from_day ? ` to ${dText(r.to_day)}` : ''}, {leaveDays(r.from_day, r.to_day)} day{leaveDays(r.from_day, r.to_day) === 1 ? '' : 's'}</div>
              {r.reason && <div className="small">{r.reason}</div>}
              <input aria-label={`Note for ${names[r.user_id] ?? 'staff'}`} placeholder="Short note (optional)" maxLength={300} value={notes[r.id] ?? ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
              <div className="row"><button className="btn gold" onClick={() => decide(r.id, true)} aria-label={`Approve leave for ${names[r.user_id] ?? 'staff'}`}>Approve</button><button className="btn" onClick={() => decide(r.id, false)} aria-label={`Decline leave for ${names[r.user_id] ?? 'staff'}`}>Decline</button></div>
            </div>
          ))}
          {waiting.length === 0 && <p>Nothing is waiting.</p>}
          <p className="muted small">Approved leave shows on the staff register, so the person is not marked absent.</p>
        </section>
      )}
    </div>
  );
}
