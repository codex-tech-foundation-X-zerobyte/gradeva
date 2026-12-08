import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { formatNaira } from '../lib/format';
import { supabase } from '../lib/supabase';
import { defaultTemplate, fillReminder, hasPlaceholders, lagosDay, reminderRows, whatsappLink, type Audience, type ReminderRow } from './logic';
import { useFeeData } from './useFeeData';

const PAGE = 50;
interface Log { id: string; created_at: string; channel: string; student_id: string }
const AUDIENCES: { key: Audience; label: string }[] = [{ key: 'overdue', label: 'Overdue now' }, { key: 'soon', label: 'Due within 7 days' }, { key: 'all', label: 'Everyone with a balance' }];
const dateText = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** Fee reminders. In the app and WhatsApp links are free. Email and automatic WhatsApp wait until the school pays for a provider.
 *  The bursar picks who to remind from the payment plan: overdue now, due within 7 days, or everyone with a balance. */
export function Messages() {
  const { school } = useSchool();
  const { data } = useFeeData(school?.id ?? '');
  const schoolName = school?.name ?? 'the school';
  const [audience, setAudience] = useState<Audience>('overdue');
  const hasPlan = (data?.parts.length ?? 0) > 0;
  const [text, setText] = useState('');
  const [edited, setEdited] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<Log[]>([]);
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const today = lagosDay(new Date().toISOString());

  useEffect(() => { if (!edited) setText(defaultTemplate(audience, hasPlan, schoolName)); }, [audience, hasPlan, schoolName, edited]);
  const pick = (a: Audience) => { setAudience(a); setEdited(false); setNote(null); setError(null); };

  const loadLog = useCallback(async () => {
    if (!school) return;
    const { data: rows, count } = await supabase.from('message_log').select('id,created_at,channel,student_id', { count: 'exact' })
      .eq('school_id', school.id).order('created_at', { ascending: false }).order('id').range(page * PAGE, page * PAGE + PAGE - 1);
    setLog((rows ?? []) as Log[]); setTotal(count ?? 0);
  }, [school, page]);
  useEffect(() => { loadLog(); }, [loadLog]);

  const lists = useMemo(() => data ? Object.fromEntries(AUDIENCES.map((a) => [a.key, reminderRows(data.rows, data.parts, today, a.key)])) as Record<Audience, ReminderRow[]> : null, [data, today]);
  if (!data || !lists) return <p>Loading...</p>;
  const rows = lists[audience];
  const kidOf = (id: string) => data.kids.find((k) => k.id === id);
  const nameOf = (id: string) => kidOf(id)?.full_name ?? '';
  const messageFor = (r: ReminderRow) => fillReminder(text, { amount: r.amount, child: nameOf(r.id), date: r.nextDue });
  const preview = rows[0] ? messageFor(rows[0]) : text;

  async function sendApp() {
    const tooLong = rows.find((r) => messageFor(r).length > 500);
    if (tooLong) { setError(`The message for ${nameOf(tooLong.id)} is over 500 letters. Shorten it.`); return; }
    if (text.trim().length < 5) { setError('The message needs 5 to 500 letters.'); return; }
    setBusy(true); setNote(null); setError(null);
    // a message with {amount}, {child} or {date} is different for every parent, so it goes out one pupil at a time
    const jobs = hasPlaceholders(text) ? rows.map((r) => ({ ids: [r.id], msg: messageFor(r) })) : [{ ids: rows.map((r) => r.id), msg: text }];
    let sent = 0, failed = 0;
    for (let i = 0; i < jobs.length; i += 5) {
      const results = await Promise.all(jobs.slice(i, i + 5).map((j) => supabase.rpc('send_fee_reminders', { p_students: j.ids, p_message: j.msg })));
      results.forEach((r) => { if (r.error) failed++; else sent += Number(r.data ?? 0); });
    }
    setBusy(false);
    if (failed) setError(`${failed} reminder${failed === 1 ? '' : 's'} could not be sent. ${sent} went out.`);
    else setNote(`Sent to the parents of ${sent} pupil${sent === 1 ? '' : 's'}.`);
    setPage(0); loadLog();
  }
  function opened(studentId: string, msg: string) {
    supabase.from('message_log').insert({ school_id: school!.id, student_id: studentId, channel: 'whatsapp', body: msg }).then(() => loadLog());
  }

  return (
    <div>
      <div className="row" role="group" aria-label="Who to remind" style={{ gap: 0, marginBottom: 12 }}>
        {AUDIENCES.map((a, i) => (
          <button key={a.key} className={audience === a.key ? 'btn gold' : 'btn'} aria-pressed={audience === a.key} onClick={() => pick(a.key)}
            style={{ borderRadius: i === 0 ? '12px 0 0 12px' : i === AUDIENCES.length - 1 ? '0 12px 12px 0' : 0, marginLeft: i === 0 ? 0 : -1 }}>{a.label} ({lists[a.key].length})</button>
        ))}
      </div>
      <div className="two-col" style={{ marginTop: 0 }}>
        <div className="card"><h3>Remind in the app</h3>
          {!hasPlan && <p className="muted small">This term has no payment plan, so "Overdue now" means everyone with a balance.</p>}
          <label htmlFor="rm">Message</label><textarea id="rm" rows={4} maxLength={500} value={text} onChange={(e) => { setText(e.target.value); setEdited(true); }} />
          <p className="muted small">{'{amount}'}, {'{child}'} and {'{date}'} are filled in for each parent.</p>
          <p className="muted small"><strong>Preview{rows[0] ? ` for ${nameOf(rows[0].id)}` : ''}:</strong> {preview}</p>
          <p><button className="btn gold" disabled={busy || rows.length === 0 || text.trim().length < 5} onClick={sendApp}>Send {rows.length} reminder{rows.length === 1 ? '' : 's'} in the app</button></p>
          {error && <p role="alert" className="error">{error}</p>}{note && <p role="status">{note}</p>}</div>
        <div className="card"><h3>Channels</h3>
          <p><span className="dot ok" />In the app: free</p>
          <p><span className="dot ok" />WhatsApp links: free. You tap Send for each parent.</p>
          <p><span className="dot warn" />Email: coming later</p>
          <p><span className="dot warn" />WhatsApp sent automatically: coming later. Meta charges for each message.</p></div>
      </div>
      <div className="card" style={{ marginTop: 16 }}><h3>Remind on WhatsApp</h3>
        <div className="table-wrap"><table className="table"><thead><tr><th>Pupil</th><th>Overdue now</th><th>Next part due</th><th>Balance</th><th /></tr></thead><tbody>
          {rows.map((r) => { const kid = kidOf(r.id); if (!kid) return null; const phone = kid.parents[0]?.phone; const msg = messageFor(r); return (
            <tr key={r.id}><td>{kid.full_name}<div className="muted small">{kid.class_name}</div></td>
              <td>{hasPlan ? (r.overdue > 0 ? formatNaira(r.overdue) : '-') : 'Whole balance'}</td><td>{hasPlan ? (r.nextDue ? dateText(r.nextDue) : '-') : 'No plan'}</td><td>{formatNaira(r.balance)}</td>
              <td>{phone ? <a className="btn gold" href={whatsappLink(phone, msg)} target="_blank" rel="noopener noreferrer" onClick={() => opened(kid.id, msg)}>Open WhatsApp</a> : <span className="muted small">No phone number</span>}</td></tr>); })}
          {rows.length === 0 && <tr><td colSpan={5}>{audience === 'soon' ? 'Nobody has a part due in the next 7 days.' : audience === 'overdue' ? 'Nobody is overdue.' : 'Nobody owes fees.'}</td></tr>}</tbody></table></div>
        <p className="muted small">Pupils who left are included, so unpaid fees stay in view.</p></div>
      <div className="card" style={{ marginTop: 16 }}><h3>Sent so far</h3>
        <div className="table-wrap"><table className="table"><thead><tr><th>When</th><th>Pupil</th><th>Channel</th></tr></thead><tbody>
          {log.map((l) => <tr key={l.id}><td>{new Date(l.created_at).toLocaleString('en-GB')}</td><td>{nameOf(l.student_id)}</td><td>{l.channel === 'app' ? 'In the app' : 'WhatsApp link opened'}</td></tr>)}
          {log.length === 0 && <tr><td colSpan={3}>Nothing sent yet.</td></tr>}</tbody></table></div>
        <p className="muted small">Page {page + 1} of {Math.max(1, Math.ceil(total / PAGE))}{' '}
          <button className="btn" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>{' '}
          <button className="btn" disabled={(page + 1) * PAGE >= total} onClick={() => setPage(page + 1)}>Next</button></p></div>
    </div>
  );
}
