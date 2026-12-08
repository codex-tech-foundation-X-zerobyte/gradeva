import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useSchool } from '../auth/SchoolContext';
import { formatNaira } from '../lib/format';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { ReceiptCard } from './Receipt';
import { PayOnline } from './PayOnline';
import { ADJ_LABEL, lagosDay, parseAmount, partStatuses, splitParts } from './logic';
import { useFeeData, type FeeData } from './useFeeData';

const ALLOWED = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'application/pdf': 'pdf' };

function ChildPicker({ data, value, onChange }: { data: FeeData; value: string; onChange: (id: string) => void }) {
  if (data.kids.length < 2) return null;
  return <select aria-label="Child" value={value} onChange={(e) => onChange(e.target.value)} style={{ maxWidth: 320, marginBottom: 12 }}>{data.kids.map((k) => <option key={k.id} value={k.id}>{k.full_name}</option>)}</select>;
}

function Home({ data }: { data: FeeData }) {
  if (data.kids.length === 0) return <div className="card"><p>No children are linked to your account yet. Please ask the school.</p></div>;
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {data.kids.map((k) => {
        const r = data.rows.find((x) => x.id === k.id)!;
        const waiting = data.pays.filter((p) => p.student_id === k.id && p.status === 'awaiting').length;
        return (
          <div className="card" key={k.id}><strong>{k.full_name}</strong><div className="muted small">{k.class_name}</div>
            <p className="muted small" style={{ marginBottom: 0 }}>Fee balance this term</p><p className="kpi">{formatNaira(Math.max(r.balance, 0))}</p>
            {waiting > 0 && <p className="small">{waiting} payment(s) waiting for the school to confirm.</p>}
            <Link className="btn gold" to="/parent/fees">View and pay</Link></div>
        );
      })}
    </div>
  );
}

function Fees({ data, reload, schoolId }: { data: FeeData; reload: () => void; schoolId: string }) {
  const [kidId, setKidId] = useState(data.kids[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const kid = data.kids.find((k) => k.id === kidId);
  if (!kid) return <div className="card"><p>No children are linked to your account yet.</p></div>;
  const row = data.rows.find((r) => r.id === kid.id)!;
  const items = data.items.filter((i) => i.section === kid.section);
  const pm = data.info?.payment_methods;
  const mine = data.pays.filter((p) => p.student_id === kid.id);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = parseAmount(amount);
    if (!n) { setError('Enter the amount you paid, for example 25,000.'); return; }
    if (!file || !ALLOWED.includes(file.type) || file.size > 2_097_152) { setError('Attach a photo or PDF of the proof, under 2 MB.'); return; }
    setBusy(true); setError(null); setOk(false);
    const path = `${schoolId}/${kid!.id}/${Date.now()}-${crypto.randomUUID()}.${EXT[file.type]}`;
    const up = await supabase.storage.from('payment-proofs').upload(path, file, { contentType: file.type });
    if (up.error) { setError('The file could not be uploaded. Please try again.'); setBusy(false); return; }
    const r = await supabase.rpc('submit_payment_proof', { p_student: kid!.id, p_amount: n, p_path: path });
    setBusy(false);
    if (r.error) { setError('We could not send your proof. Please try again.'); return; }
    setOk(true); setAmount(''); setFile(null); reload();
  }

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <ChildPicker data={data} value={kidId} onChange={setKidId} />
      <div className="card"><h3>{kid.full_name}: fees this term</h3>
        <div className="table-wrap"><table className="table"><tbody>
          {items.map((i) => <tr key={i.name}><td>{i.name}</td><td>{formatNaira(i.amount)}</td></tr>)}
          {data.adjs.filter((a) => a.student_id === kid.id).map((a) => <tr key={a.id}><td>{ADJ_LABEL[a.kind]}: {a.reason}</td><td>{a.kind === 'brought_forward' ? formatNaira(a.value) : `-${a.kind === 'discount_percent' ? `${a.value}%` : formatNaira(a.value)}`}</td></tr>)}
          <tr><td><strong>Total</strong></td><td><strong>{formatNaira(row.due)}</strong></td></tr>
          <tr><td>Paid so far</td><td>{formatNaira(row.paid)}</td></tr>
          <tr><td><strong>Balance</strong></td><td><strong>{formatNaira(Math.max(row.balance, 0))}</strong></td></tr>
        </tbody></table></div></div>
      {data.parts.length > 0 && <div className="card"><h3>Payment plan</h3><div className="table-wrap"><table className="table"><tbody>
        {data.parts.map((p, i) => { const st = partStatuses(row.due, row.paid, data.parts, lagosDay(new Date().toISOString()))[i]; return <tr key={p.due_date}><td><span className={`dot ${st.status === 'covered' ? 'ok' : st.status === 'overdue' ? 'bad' : 'warn'}`} />Part {i + 1}: by {new Date(`${p.due_date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</td><td>{formatNaira(splitParts(row.due, data.parts)[i])}<div className="muted small">{st.status === 'covered' ? 'Covered' : st.status === 'overdue' ? `Overdue ${formatNaira(st.short)}` : 'Coming up'}</div></td></tr>; })}</tbody></table></div></div>}
      {data.info?.paystack_enabled && <PayOnline studentId={kid.id} due={row.due} paid={row.paid} parts={data.parts} onPaid={reload} />}
      <div className="card"><h3>How to pay</h3>
        {pm?.transfer.enabled && pm.transfer.accounts.map((a, i) => <p key={i}><strong>Bank transfer:</strong> {a.bank}, {a.name}, {a.number}</p>)}
        {pm?.cash.enabled && <p><strong>Cash</strong> at the school's bursar office.</p>}
        {pm?.pos.enabled && <p><strong>POS</strong> at the school.</p>}
        {pm?.note && <p className="muted">{pm.note}</p>}
        {!pm && <p className="muted">The school has not added payment details yet.</p>}
      </div>
      {pm?.transfer.enabled && (
        <form className="card" onSubmit={submit} noValidate><h3>Paid by transfer? Send your proof</h3>
          <label htmlFor="amt">Amount paid (₦)</label><input id="amt" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <label htmlFor="proof">Photo or PDF of the receipt</label><input id="proof" type="file" accept={ALLOWED.join(',')} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <Err msg={error} />{ok && <p role="status">Sent. The school will confirm it and your receipt will appear here.</p>}
          <button className="btn gold" disabled={busy} style={{ marginTop: 12 }}>{busy ? 'Sending...' : 'Send proof of payment'}</button></form>
      )}
      <div className="card"><h3>Your payments</h3>
        <div className="table-wrap"><table className="table"><tbody>
          {mine.map((p) => <tr key={p.id}><td>{new Date(p.created_at).toLocaleDateString('en-GB')}</td><td>{formatNaira(p.amount)}</td>
            <td>{p.status === 'awaiting' ? 'Waiting for the school to confirm' : p.status === 'confirmed' ? 'Confirmed' : `Rejected: ${p.reverse_reason ?? ''}`}</td></tr>)}
          {mine.length === 0 && <tr><td>No payments yet.</td></tr>}
        </tbody></table></div></div>
    </div>
  );
}

function Receipts({ data }: { data: FeeData }) {
  const list = data.pays.filter((p) => p.status === 'confirmed');
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {list.map((p) => { const k = data.kids.find((x) => x.id === p.student_id)!; return (
        <ReceiptCard key={p.id} school={data.info?.name ?? ''} pupil={k.full_name} className={k.class_name} pay={p} balance={data.rows.find((r) => r.id === k.id)?.balance ?? 0} />); })}
      {list.length === 0 && <div className="card"><p>Receipts appear here after the school confirms a payment.</p></div>}
    </div>
  );
}

export function ParentSection({ section }: { section: string }) {
  const { school } = useSchool();
  const { data, reload } = useFeeData(school!.id);
  if (!data) return <p>Loading...</p>;
  if (section === 'Home') return <Home data={data} />;
  if (section === 'Fees') return <Fees data={data} reload={reload} schoolId={school!.id} />;
  if (section === 'Receipts') return <Receipts data={data} />;
  return null;
}
