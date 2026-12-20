import { useState, type FormEvent } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { formatNaira } from '../lib/format';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { SECTIONS } from '../setup/logic';
import { Adjustments, DailyCollection, InstalmentsPage, Invoices } from './MoneyPages';
import { FeeEditor } from './FeeEditor';
import { BankReconcile } from './BankReconcile';
import { ReceiptCard } from './Receipt';
import { debtorsList, filterDebtors, lagosDay, overdueBy, parseAmount, reminderText, totals, whatsappLink } from './logic';
import { useFeeData, type FeeData } from './useFeeData';

const NoTerm = () => <div className="card"><p>Set the current session and term first (Setup, step 2).</p></div>;
const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB');

export function FeesOverview({ data }: { data: FeeData }) {
  const t = totals(data.rows);
  const bySection = SECTIONS.map((s) => {
    const r = data.rows.filter((_, i) => data.kids[i].section === s.key);
    return { label: s.label, ...totals(r), n: r.length };
  }).filter((x) => x.n > 0);
  return (
    <div>
      <div className="kpis">
        {([['Expected this term', formatNaira(t.expected)], ['Collected', formatNaira(t.collected)], ['Outstanding', formatNaira(t.outstanding)], ['Collected so far', `${t.percent}%`]] as const)
          .map(([l, v]) => <div className="card" key={l}><p className="muted small">{l}</p><p className="kpi">{v}</p></div>)}
      </div>
      <div className="card mt-16"><h3>Collection by section</h3>
        {bySection.length === 0 && <p className="muted">No fees or pupils yet.</p>}
        {bySection.map((s) => (
          <div key={s.label} className="mb-12"><span className="small">{s.label}: {s.percent}% of {formatNaira(s.expected)}</span>
            <div className="bar"><i style={{ width: `${s.percent}%` }} /></div></div>
        ))}
      </div>
    </div>
  );
}

export function Awaiting({ data, reload }: { data: FeeData; reload: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const queue = data.pays.filter((p) => p.status === 'awaiting');
  const kid = (id: string) => data.kids.find((k) => k.id === id);

  async function view(path: string) {
    const { data: u, error: e } = await supabase.storage.from('payment-proofs').createSignedUrl(path, 300);
    if (e || !u) setError('Could not open the proof.'); else window.open(u.signedUrl, '_blank', 'noopener,noreferrer');
  }
  async function confirm(id: string) {
    const r = await supabase.rpc('confirm_payment', { pid: id });
    setError(r.error ? 'Could not confirm. It may already be dealt with.' : null); setNote(r.error ? null : 'Confirmed. A receipt has been issued.'); reload();
  }
  async function check(id: string) {
    const { data: r, error: e } = await supabase.functions.invoke('paystack-verify', { body: { kind: 'fees', id } });
    if (e || r?.error) { setError(r?.error ?? 'Could not check with Paystack.'); setNote(null); return; }
    setError(null); setNote(r.message); reload();
  }
  async function reject(id: string) {
    const reason = window.prompt('Why are you rejecting this proof? The parent will see this reason.');
    if (!reason?.trim()) return;
    const r = await supabase.rpc('reverse_payment', { pid: id, p_reason: reason });
    setError(r.error ? 'Could not reject.' : null); setNote(null); reload();
  }

  return (
    <div className="card">
      <Err msg={error} />{note && <p role="status">{note}</p>}
      <table className="table"><thead><tr><th>Pupil</th><th>Amount</th><th>Sent</th><th>Proof</th><th /></tr></thead><tbody>
        {queue.map((p) => (
          <tr key={p.id}><td><strong>{kid(p.student_id)?.full_name}</strong><div className="muted small">{kid(p.student_id)?.class_name}</div></td>
            <td>{formatNaira(p.amount)}</td><td>{when(p.created_at)}</td>
            <td>{p.proof_path ? <button className="btn" onClick={() => view(p.proof_path!)}>View proof</button> : '-'}</td>
            <td className="row">{p.method === 'paystack'
              ? <><span className="muted small">Waiting for Paystack</span><button className="btn primary" onClick={() => check(p.id)}>Check with Paystack</button></>
              : <button className="btn primary" onClick={() => confirm(p.id)}>Confirm</button>}
              <button className="btn" onClick={() => reject(p.id)}>{p.method === 'paystack' ? 'Cancel' : 'Reject'}</button></td></tr>
        ))}
        {queue.length === 0 && <tr><td colSpan={5}>Nothing is waiting for confirmation.</td></tr>}
      </tbody></table>
      <p className="muted small">Check each proof against your bank statement before you confirm. Confirming issues the receipt.</p>
    </div>
  );
}

export function RecordPayment({ data, reload }: { data: FeeData; reload: () => void }) {
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);
  const needle = q.trim().toLowerCase();
  const matches = needle ? data.kids.filter((k) => k.full_name.toLowerCase().includes(needle)).slice(0, 6) : [];
  const kid = data.kids.find((k) => k.id === pick);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = parseAmount(amount);
    if (!pick) { setError('Choose a pupil.'); return; }
    if (!n) { setError('Enter the amount in naira, for example 25,000.'); return; }
    setBusy(true); setError(null);
    const r = await supabase.rpc('record_payment', { p_student: pick, p_amount: n, p_method: method });
    setBusy(false);
    if (r.error) { setError('Could not record the payment. Check your role and that the school is not read-only.'); return; }
    setLastId(r.data as string); setAmount(''); reload();
  }

  const last = data.pays.find((p) => p.id === lastId);
  const lastKid = last && data.kids.find((k) => k.id === last.student_id);
  return (
    <div>
      <form className="card w-640" onSubmit={submit} noValidate>
        <label htmlFor="pupil">Pupil</label>
        <input id="pupil" placeholder="Start typing a name" value={kid ? kid.full_name : q} onChange={(e) => { setPick(null); setQ(e.target.value); }} />
        {!kid && matches.map((k) => <button type="button" className="btn pick-btn" key={k.id} onClick={() => setPick(k.id)}>{k.full_name} ({k.class_name ?? 'no class'})</button>)}
        <div className="two">
          <div><label htmlFor="amount">Amount (₦)</label><input id="amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div><label htmlFor="method">Method</label><select id="method" value={method} onChange={(e) => setMethod(e.target.value)}><option value="cash">Cash</option><option value="pos">POS</option><option value="transfer">Bank transfer</option></select></div>
        </div>
        <Err msg={error} />
        <button className="btn primary mt-12" disabled={busy}>{busy ? 'Saving...' : 'Save and issue receipt'}</button>
      </form>
      {last && lastKid && (
        <div className="mt-16">
          <ReceiptCard school={data.info?.name ?? ''} pupil={lastKid.full_name} className={lastKid.class_name} pay={last}
            balance={data.rows.find((r) => r.id === lastKid.id)?.balance ?? 0} phone={lastKid.parents[0]?.phone} />
        </div>
      )}
    </div>
  );
}

export function Debtors({ data }: { data: FeeData }) {
  const [q, setQ] = useState('');
  const [cls, setCls] = useState('');
  const all = debtorsList(data.rows);
  const kid = (id: string) => data.kids.find((k) => k.id === id)!;
  const classes = [...new Set(all.map((r) => kid(r.id).class_name).filter((c): c is string => Boolean(c)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const list = filterDebtors(all, data.kids, q, cls);
  const owed = (rows: typeof all) => rows.reduce((sum, r) => sum + r.balance, 0);
  return (
    <div className="card">
      {all.length > 0 && (
        <>
          <div className="row">
            <input aria-label="Search debtors" placeholder="Search pupil, parent or phone" value={q} onChange={(e) => setQ(e.target.value)} className="w-380" />
            <select aria-label="Class" value={cls} onChange={(e) => setCls(e.target.value)} className="w-200"><option value="">All classes</option>{classes.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          </div>
          <p className="muted small">{list.length === all.length ? `${all.length} pupil${all.length === 1 ? '' : 's'} owe ${formatNaira(owed(all))} in total` : `${list.length} of ${all.length} pupils shown, owing ${formatNaira(owed(list))}`}</p>
        </>
      )}
      <table className="table"><thead><tr><th>Pupil</th><th>Class</th><th>Balance</th>{data.parts.length > 0 && <th>Overdue</th>}<th>Parent</th><th /></tr></thead><tbody>
        {list.map((r) => {
          const k = kid(r.id); const phone = k.parents[0]?.phone;
          const msg = reminderText(data.info?.name ?? '', k.full_name, r.balance);
          return (
            <tr key={r.id}><td><strong>{k.full_name}</strong></td><td>{k.class_name ?? '-'}</td><td>{formatNaira(r.balance)}</td>{data.parts.length > 0 && <td>{formatNaira(overdueBy(r.due, r.paid, data.parts, lagosDay(new Date().toISOString())))}</td>}<td>{phone ?? 'No phone'}</td>
              <td className="row">
                {phone && <a className="btn primary" href={whatsappLink(phone, msg)} target="_blank" rel="noopener noreferrer">Remind on WhatsApp</a>}
                <button className="btn" onClick={() => navigator.clipboard?.writeText(msg)}>Copy message</button></td></tr>
          );
        })}
        {list.length === 0 && <tr><td colSpan={6}>{all.length === 0 ? 'No one owes anything this term.' : 'No debtor matches that search.'}</td></tr>}
      </tbody></table>
    </div>
  );
}

export function Receipts({ data, reload }: { data: FeeData; reload: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = data.pays.filter((p) => p.status !== 'awaiting' && (p.receipt_no || p.status === 'reversed'));
  const p = list.find((x) => x.id === open);
  const k = p && data.kids.find((x) => x.id === p.student_id);

  async function refund(id: string, max: number) {
    const raw = window.prompt(`How much to refund, in naira? Up to ₦${max}. Paystack sends it back to the parent, usually within a few business days.`, String(max));
    if (raw === null) return;
    const amount = parseAmount(raw);
    if (!amount || amount > max) { setError(`Enter an amount from ₦1 to ₦${max}.`); return; }
    const reason = window.prompt('Why are you refunding this? This is kept in the audit log.');
    if (!reason?.trim()) return;
    if (!window.confirm(`Refund ₦${amount} on Paystack? This cannot be undone.`)) return;
    const { data: r, error: e } = await supabase.functions.invoke('paystack-refund', { body: { payment_id: id, amount, reason } });
    setError(e || r?.error ? (r?.error ?? 'Could not refund.') : null); reload();
  }
  async function reverse(id: string) {
    const reason = window.prompt('Why are you reversing this payment? This is kept in the audit log.');
    if (!reason?.trim()) return;
    const r = await supabase.rpc('reverse_payment', { pid: id, p_reason: reason });
    setError(r.error ? 'Could not reverse the payment.' : null); reload();
  }
  return (
    <div className="stack-16">
      <Err msg={error} />
      {p && k && (
        <div>
          <ReceiptCard school={data.info?.name ?? ''} pupil={k.full_name} className={k.class_name} pay={p} balance={data.rows.find((r) => r.id === k.id)?.balance ?? 0} phone={k.parents[0]?.phone} />
          {p.status === 'confirmed' && p.method === 'paystack' && <button className="btn primary no-print mt-8 mr-8" onClick={() => refund(p.id, p.amount)}>Refund on Paystack</button>}
          {p.status === 'confirmed' && <button className="btn no-print mt-8" onClick={() => reverse(p.id)}>Reverse without refunding</button>}
        </div>
      )}
      <div className="card no-print"><table className="table"><thead><tr><th>Receipt</th><th>Pupil</th><th>Amount</th><th>Date</th><th>Status</th><th /></tr></thead><tbody>
        {list.map((x) => (
          <tr key={x.id}><td>{x.receipt_no ? `R-${String(x.receipt_no).padStart(4, '0')}` : '-'}</td><td>{data.kids.find((y) => y.id === x.student_id)?.full_name}</td>
            <td>{formatNaira(x.amount)}</td><td>{when(x.created_at)}</td><td>{x.status === 'reversed' ? 'Reversed' : 'Paid'}</td>
            <td><button className="btn" onClick={() => setOpen(x.id)}>Open</button></td></tr>
        ))}
        {list.length === 0 && <tr><td colSpan={6}>No receipts yet.</td></tr>}
      </tbody></table></div>
    </div>
  );
}

export function BursarSection({ section }: { section: string }) {
  const { school } = useSchool();
  const { data, reload } = useFeeData(school!.id);
  if (!data) return <p>Loading...</p>;
  const hasTerm = Boolean(data.info?.current_session && data.info.current_term);
  switch (section) {
    case 'Fees overview': case 'Finance summary': return hasTerm ? <FeesOverview data={data} /> : <NoTerm />;
    case 'Awaiting confirmation': return <Awaiting data={data} reload={reload} />;
    case 'Bank reconciliation': return <BankReconcile data={data} reload={reload} />;
    case 'Record payment': return <RecordPayment data={data} reload={reload} />;
    case 'Debtors': return hasTerm ? <Debtors data={data} /> : <NoTerm />;
    case 'Receipts': return <Receipts data={data} reload={reload} />;
    case 'Discounts and carry-forward': return hasTerm ? <Adjustments data={data} reload={reload} /> : <NoTerm />;
    case 'Instalments': return hasTerm ? <InstalmentsPage data={data} reload={reload} /> : <NoTerm />;
    case 'Invoices': return hasTerm ? <Invoices data={data} reload={reload} /> : <NoTerm />;
    case 'Daily collection': return <DailyCollection data={data} />;
    case 'Fee structure': return hasTerm ? <FeeEditor schoolId={school!.id} session={data.info!.current_session!} term={data.info!.current_term!} onSaved={reload} /> : <NoTerm />;
    default: return null;
  }
}
