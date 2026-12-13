import { useEffect, useMemo, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { formatNaira } from '../lib/format';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { loadAdjustments, loadFeeItems, loadSnapshots } from './api';
import { ADJ_LABEL, adjustedDue, carryForward, collectionFor, dueFor, expectedBy, issueState, lagosDay, paidBy, previousTerm, receiptNo, splitParts, validateAdjustment, validateParts, type AdjKind, type Part } from './logic';
import type { FeeData } from './useFeeData';

const METHOD: Record<string, string> = { transfer: 'Bank transfer', cash: 'Cash', pos: 'POS', paystack: 'Paystack' };
const dateText = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Bursar: discounts, scholarships and balances brought forward, per pupil, for the current term. */
export function Adjustments({ data, reload }: { data: FeeData; reload: () => void }) {
  const { school } = useSchool();
  const [kidId, setKidId] = useState(''); const [kind, setKind] = useState<AdjKind>('discount_percent');
  const [value, setValue] = useState(''); const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null); const [note, setNote] = useState<string | null>(null); const [sure, setSure] = useState<string | null>(null);
  const kid = data.kids.find((k) => k.id === kidId); const session = data.info!.current_session!; const term = data.info!.current_term!;
  const mine = data.adjs.filter((a) => a.student_id === kidId); const row = data.rows.find((r) => r.id === kidId);
  async function add() {
    setErr(null); setNote(null);
    const v = Number(value.replace(/[^\d]/g, '')); const bad = validateAdjustment({ kind, value: v, reason }); if (bad) { setErr(bad); return; }
    const { error } = await supabase.from('fee_adjustments').insert({ school_id: school!.id, student_id: kidId, session, term, kind, value: v, reason: reason.trim() });
    if (error) setErr('Could not save. Only the proprietor or bursar can change fees.'); else { setValue(''); setReason(''); reload(); }
  }
  async function remove(id: string) {
    const { error } = await supabase.from('fee_adjustments').delete().eq('id', id);
    setSure(null); if (error) setErr('Could not remove it.'); else reload();
  }
  async function suggest() {
    if (!kid) return; setErr(null);
    const prev = previousTerm(session, term);
    const [items, adjs, snaps] = await Promise.all([loadFeeItems(school!.id, prev.session, prev.term), loadAdjustments(school!.id, prev.session, prev.term), loadSnapshots(school!.id, prev.session, prev.term)]);
    const snap = snaps.find((x) => x.student_id === kid.id);
    const due = adjustedDue(snap ? snap.gross : dueFor(items, kid.section), adjs.filter((a) => a.student_id === kid.id));
    const paid = paidBy(data.pays.filter((p) => p.session === prev.session && p.term === prev.term), kid.id);
    const unpaid = Math.max(0, due - paid);
    setKind('brought_forward'); setValue(String(unpaid)); setReason(`Unpaid from ${prev.session} term ${prev.term}`);
    setNote(snap
      ? `Worked out from the invoice issued last term for ${kid.full_name}: due ${formatNaira(due)}, paid ${formatNaira(paid)}.`
      : `Estimated. Last term's invoice was never issued, so this uses today's fees for ${kid.full_name}'s current class: due ${formatNaira(due)}, paid ${formatNaira(paid)}. Check it against your own records before adding.`);
  }
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <CarryForward data={data} reload={reload} />
      <section className="card"><h3>Pupil</h3>
        <select aria-label="Pupil" value={kidId} onChange={(e) => { setKidId(e.target.value); setErr(null); setNote(null); }}><option value="">Choose a pupil</option>{[...data.kids].sort((a, b) => a.full_name.localeCompare(b.full_name)).map((k) => <option key={k.id} value={k.id}>{k.full_name} ({k.class_name ?? 'no class'})</option>)}</select>
        {kid && row && <p className="muted">This term: owes {formatNaira(row.due)}, paid {formatNaira(row.paid)}, balance <strong>{formatNaira(row.balance)}</strong>.</p>}</section>
      {kid && (<>
        <section className="card"><h3>Applied this term</h3>
          {mine.length === 0 ? <p className="muted">Nothing yet.</p> : <table className="table"><tbody>{mine.map((a) => (
            <tr key={a.id}><td>{ADJ_LABEL[a.kind]}</td><td>{a.kind === 'discount_percent' ? `${a.value}%` : formatNaira(a.value)}</td><td>{a.reason}</td>
              <td>{sure === a.id ? <><button className="btn primary" onClick={() => remove(a.id!)}>Yes, remove</button> <button className="btn" onClick={() => setSure(null)}>Keep</button></> : <button className="btn" onClick={() => setSure(a.id!)}>Remove</button>}</td></tr>))}</tbody></table>}</section>
        <section className="card"><h3>Add</h3>
          <div className="two"><label>Type<select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value as AdjKind)}>{(Object.keys(ADJ_LABEL) as AdjKind[]).map((k) => <option key={k} value={k}>{ADJ_LABEL[k]}</option>)}</select></label>
            <label>{kind === 'discount_percent' ? 'Percent (1 to 100)' : 'Amount (naira)'}<input aria-label="Value" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} /></label></div>
          <label>Reason<input aria-label="Reason" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Sibling discount, staff child, scholarship..." /></label>
          <div className="row"><button className="btn primary" onClick={add}>Add</button>{kind === 'brought_forward' && <button className="btn" onClick={suggest}>Work out last term's unpaid</button>}</div>
          {note && <p className="muted small" role="note">{note}</p>}<Err msg={err} />
          <p className="muted small">Discounts never take a pupil below zero. A balance brought forward is added after discounts.</p></section></>)}
    </div>
  );
}

/** Bursar: split this term's fee into dated parts. Parents and the bursar see who is behind. */
export function InstalmentsPage({ data, reload }: { data: FeeData; reload: () => void }) {
  const { school } = useSchool();
  const [parts, setParts] = useState<Part[]>(data.parts.length ? data.parts : []);
  const [err, setErr] = useState<string | null>(null); const [ok, setOk] = useState(false);
  const total = parts.reduce((n, p) => n + (p.percent || 0), 0); const set = (i: number, patch: Partial<Part>) => setParts(parts.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  async function save() {
    setOk(false); const bad = validateParts(parts); if (bad) { setErr(bad); return; }
    const { error } = await supabase.rpc('save_instalments', { p_school: school!.id, p_session: data.info!.current_session, p_term: data.info!.current_term, p_parts: parts });
    if (error) setErr(error.message.includes('add up') ? error.message : 'Could not save the plan.'); else { setErr(null); setOk(true); reload(); }
  }
  const preset = (pcs: number[]) => setParts(pcs.map((percent, i) => ({ due_date: parts[i]?.due_date ?? '', percent })));
  return (
    <section className="card"><h3>Instalment plan, this term</h3>
      <p className="muted">Split every pupil's fee into dated parts. Nothing changes what a pupil owes. It shows who is behind on the dates you set.</p>
      <div className="row"><button className="btn" onClick={() => preset([100])}>Pay in full</button><button className="btn" onClick={() => preset([50, 50])}>2 parts</button><button className="btn" onClick={() => preset([50, 30, 20])}>3 parts</button></div>
      {parts.length > 0 && <table className="table"><thead><tr><th>Part</th><th>Due date</th><th>Percent</th><th /></tr></thead><tbody>{parts.map((p, i) => (
        <tr key={i}><td>{i + 1}</td><td><input type="date" aria-label={`Part ${i + 1} date`} value={p.due_date} onChange={(e) => set(i, { due_date: e.target.value })} /></td>
          <td><input aria-label={`Part ${i + 1} percent`} inputMode="numeric" value={Number.isNaN(p.percent) ? '' : p.percent} onChange={(e) => set(i, { percent: e.target.value === '' ? NaN : Number(e.target.value.replace(/\D/g, '')) })} /></td>
          <td><button className="btn" onClick={() => setParts(parts.filter((_, j) => j !== i))}>Remove</button></td></tr>))}</tbody></table>}
      {parts.length > 0 && <p><span className={`dot ${total === 100 ? 'ok' : 'warn'}`} />{total} of 100 percent</p>}
      <div className="row">{parts.length < 6 && <button className="btn" onClick={() => setParts([...parts, { due_date: '', percent: 0 }])}>Add a part</button>}<button className="btn primary" onClick={save}>{parts.length ? 'Save plan' : 'Save: no instalments'}</button></div>
      <Err msg={err} />{ok && <p role="status">Saved.</p>}
    </section>
  );
}

/** One pupil's invoice for this term and statement of every payment. Print or save as PDF. */
export function Invoices({ data, reload }: { data: FeeData; reload: () => void }) {
  const [kidId, setKidId] = useState(''); const kid = data.kids.find((k) => k.id === kidId);
  const today = lagosDay(new Date().toISOString());
  const doc = useMemo(() => {
    if (!kid) return null;
    const snap = data.snaps.find((x) => x.student_id === kid.id);
    const lines = snap ? snap.lines : data.items.filter((i) => i.section === kid.section);
    const live = dueFor(data.items, kid.section);
    const adjs = data.adjs.filter((a) => a.student_id === kid.id); const gross = snap ? snap.gross : live; const due = adjustedDue(gross, adjs);
    const paid = paidBy(data.currentPays, kid.id); const amounts = splitParts(due, data.parts);
    const history = data.pays.filter((p) => p.student_id === kid.id && p.status === 'confirmed').slice().reverse();
    return { lines, adjs, gross, due, paid, balance: due - paid, amounts, history, snap, live };
  }, [kid, data]);
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <TermInvoices data={data} reload={reload} />
      <div className="card no-print"><div className="row"><select aria-label="Pupil" value={kidId} onChange={(e) => setKidId(e.target.value)} style={{ maxWidth: 320 }}><option value="">Choose a pupil</option>{[...data.kids].sort((a, b) => a.full_name.localeCompare(b.full_name)).map((k) => <option key={k.id} value={k.id}>{k.full_name} ({k.class_name ?? 'no class'})</option>)}</select>
        {doc && <button className="btn primary" onClick={() => window.print()}>Print or save as PDF</button>}</div></div>
      {kid && doc && (
        <article className="receipt card"><h2 style={{ margin: 0 }}>{data.info?.name}</h2>
          <h3>Invoice and statement, {data.info?.current_session}, term {data.info?.current_term}</h3>
          <p><strong>{kid.full_name}</strong> · {doc.snap ? `Class when issued: ${doc.snap.class_name}` : kid.class_name ?? 'No class'}{kid.parents[0] ? ` · Parent: ${kid.parents[0].full_name}` : ''}</p>
          <p className="muted small">{doc.snap ? `Issued ${dateText(lagosDay(doc.snap.issued_at))}.` : 'Not issued yet. This shows today\'s fees.'}</p>
          <table className="table"><thead><tr><th>Fee</th><th>Amount</th></tr></thead><tbody>
            {doc.lines.map((l) => <tr key={l.name}><td>{l.name}{l.required ? '' : ' (optional, not charged)'}</td><td>{l.required ? formatNaira(l.amount) : '-'}</td></tr>)}
            {doc.adjs.map((a) => <tr key={a.id}><td>{ADJ_LABEL[a.kind]}: {a.reason}</td><td>{a.kind === 'brought_forward' ? formatNaira(a.value) : `-${a.kind === 'discount_percent' ? `${a.value}%` : formatNaira(a.value)}`}</td></tr>)}
            <tr><td><strong>Total due this term</strong></td><td><strong>{formatNaira(doc.due)}</strong></td></tr>
            <tr><td>Paid this term</td><td>{formatNaira(doc.paid)}</td></tr>
            <tr><td><strong>Balance</strong></td><td><strong>{formatNaira(doc.balance)}</strong></td></tr></tbody></table>
          {data.parts.length > 0 && <><h4>Payment plan</h4><table className="table"><thead><tr><th>Part</th><th>Due</th><th>Amount</th><th>Status</th></tr></thead><tbody>
            {data.parts.map((p, i) => { const by = expectedBy(doc.due, data.parts, p.due_date); return (
              <tr key={p.due_date}><td>{i + 1}</td><td>{dateText(p.due_date)}</td><td>{formatNaira(doc.amounts[i])}</td><td>{doc.paid >= by ? 'Covered' : p.due_date < today ? 'Overdue' : 'Coming up'}</td></tr>); })}</tbody></table></>}
          <h4>Payments received</h4>
          <table className="table"><thead><tr><th>Date</th><th>Receipt</th><th>Method</th><th>Amount</th></tr></thead><tbody>
            {doc.history.map((p) => <tr key={p.id}><td>{dateText(lagosDay(p.created_at))}</td><td>{receiptNo(p.receipt_no)}</td><td>{METHOD[p.method] ?? p.method}</td><td>{formatNaira(p.amount)}</td></tr>)}
            {doc.history.length === 0 && <tr><td colSpan={4}>No payments yet.</td></tr>}</tbody></table>
          {doc.snap && doc.live !== doc.gross && <p className="muted small no-print">Fees or the class have changed since this invoice was issued. Today's fees would make it {formatNaira(doc.live)}. This invoice keeps {formatNaira(doc.gross)} until it is re-issued. Discounts and balances brought forward are always current.</p>}
          <p className="muted small">Only confirmed payments are listed. Printed {dateText(today)}.</p></article>)}
    </div>
  );
}

/** Money recorded on one day, by method. */
export function DailyCollection({ data }: { data: FeeData }) {
  const [day, setDay] = useState(lagosDay(new Date().toISOString()));
  const r = collectionFor(data.pays, day); const name = (id: string) => data.kids.find((k) => k.id === id)?.full_name ?? 'Unknown pupil';
  return (
    <div className="card"><div className="row no-print"><label>Day<input type="date" aria-label="Day" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /></label><button className="btn primary" onClick={() => window.print()}>Print</button></div>
      <div className="receipt"><h3>{data.info?.name}: money received on {dateText(day)}</h3>
        <p><strong>Total {formatNaira(r.total)}</strong> from {r.rows.length} payment(s)</p>
        {Object.keys(r.byMethod).length > 0 && <table className="table"><tbody>{Object.entries(r.byMethod).map(([m, n]) => <tr key={m}><td>{METHOD[m] ?? m}</td><td>{formatNaira(n)}</td></tr>)}</tbody></table>}
        <table className="table"><thead><tr><th>Receipt</th><th>Pupil</th><th>Method</th><th>Amount</th></tr></thead><tbody>
          {r.rows.map((p) => <tr key={p.id}><td>{receiptNo(p.receipt_no)}</td><td>{name(p.student_id)}</td><td>{METHOD[p.method] ?? p.method}</td><td>{formatNaira(p.amount)}</td></tr>)}
          {r.rows.length === 0 && <tr><td colSpan={4}>No confirmed payments on this day.</td></tr>}</tbody></table>
        <p className="muted small">Confirmed payments only, by the day they were recorded (Nigerian time).</p></div></div>
  );
}

/** Issue the term's invoices: the fee lines and class are frozen so later fee changes do not rewrite what was invoiced. */
export function TermInvoices({ data, reload }: { data: FeeData; reload: () => void }) {
  const { school } = useSchool();
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null); const [err, setErr] = useState<string | null>(null); const [showList, setShowList] = useState(false);
  const st = issueState(data.kids, data.snaps, data.items);
  async function issue(replace: boolean) {
    if (replace && !window.confirm(`Re-issue invoices for all ${st.total} pupils from today's fees and classes? Their invoices will change to today's amounts.`)) return;
    setBusy(true); setErr(null); setMsg(null);
    const { data: r, error } = await supabase.rpc('issue_invoices', { p_school: school!.id, p_replace: replace });
    setBusy(false);
    if (error) { setErr(error.message.includes('fee structure') ? 'Set up the fee structure for this term first.' : 'Could not issue the invoices. Only the proprietor or bursar can.'); return; }
    const row = (Array.isArray(r) ? r[0] : r) as { issued: number; skipped: number } | null;
    const sections = new Set(data.items.map((x) => x.section));
    const names = data.kids.filter((k) => (k as { status?: string }).status !== 'left' && k.section && !sections.has(k.section)).map((k) => k.full_name);
    const who = names.length ? ` (${names.slice(0, 8).join(', ')}${names.length > 8 ? ` and ${names.length - 8} more` : ''})` : '';
    setMsg(`${row?.issued ?? 0} invoice(s) issued${row?.skipped ? `. ${row.skipped} skipped${who} because their class has no fees yet. Add fees for that section and issue again. Until then they keep the invoice they had, with their old class.` : '.'}`); reload();
  }
  return (
    <section className="card no-print">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div><h3 style={{ margin: 0 }}>Term invoices: {data.info?.current_session}, term {data.info?.current_term}</h3>
          <p className="muted">{st.latest ? `Issued ${dateText(lagosDay(st.latest))} for ${st.issued} of ${st.total} pupils.` : 'Not issued yet. Pupils are invoiced at today\'s fees until you issue.'}</p></div>
        <div className="row">
          {st.missing > 0 && <button className="btn primary" disabled={busy} onClick={() => issue(false)}>{st.issued === 0 ? `Issue invoices for ${st.missing} pupils` : `Issue for ${st.missing} pupil${st.missing === 1 ? '' : 's'} with none`}</button>}
          {st.issued > 0 && <button className="btn" disabled={busy} onClick={() => issue(true)}>Re-issue all</button>}
        </div>
      </div>
      {st.changed.length > 0 && (
        <p className="notice" role="alert"><strong>Fees or classes changed after these invoices were issued.</strong> {st.changed.length} pupil{st.changed.length === 1 ? '' : 's'} would now owe a different amount. Issued invoices keep their old amounts until you re-issue.{' '}
          <button className="linkish" onClick={() => setShowList(!showList)}>{showList ? 'Hide the list' : `See the ${st.changed.length} pupil${st.changed.length === 1 ? '' : 's'}`}</button>
          {showList && <span style={{ display: 'block', marginTop: 6 }}>{st.changed.map((c) => c.name).join(', ')}</span>}</p>
      )}
      <Err msg={err} />{msg && <p role="status">{msg}</p>}
    </section>
  );
}

/** Bring last term's unpaid fees into this term, for everyone at once. Pupils who left stay in. */
export function CarryForward({ data, reload }: { data: FeeData; reload: () => void }) {
  const { school } = useSchool();
  const session = data.info!.current_session!; const term = data.info!.current_term!; const prev = previousTerm(session, term);
  const [result, setResult] = useState<ReturnType<typeof carryForward> | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [msg, setMsg] = useState<string | null>(null);
  const adjKey = data.adjs.filter((a) => a.kind === 'brought_forward').map((a) => a.student_id).sort().join(',');

  useEffect(() => {
    let live = true;
    Promise.all([loadFeeItems(school!.id, prev.session, prev.term), loadAdjustments(school!.id, prev.session, prev.term), loadSnapshots(school!.id, prev.session, prev.term)]).then(([items, adjs, snaps]) => {
      if (!live) return;
      const r = carryForward(data.kids, snaps, items, adjs, data.pays.filter((p) => p.session === prev.session && p.term === prev.term), data.adjs);
      setResult(r); setPicked(new Set(r.rows.filter((x) => !x.estimated).map((x) => x.id)));
    }).catch(() => { if (live) setErr('Could not work out last term. Check your connection and try again.'); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [school, prev.session, prev.term, data.kids, data.pays, adjKey]);

  if (!result) return <section className="card"><h3>Carry forward unpaid fees</h3>{err ? <p role="alert" className="error">{err}</p> : <p>Working out last term...</p>}</section>;
  const chosen = result.rows.filter((r) => picked.has(r.id)); const total = chosen.reduce((n, r) => n + r.unpaid, 0);
  const toggle = (id: string) => { const n = new Set(picked); if (n.has(id)) n.delete(id); else n.add(id); setPicked(n); };
  async function add() {
    if (!chosen.length) return; setBusy(true); setErr(null); setMsg(null);
    const { error } = await supabase.from('fee_adjustments').insert(chosen.map((r) => ({ school_id: school!.id, student_id: r.id, session, term, kind: 'brought_forward', value: r.unpaid, reason: `Unpaid from ${prev.session} term ${prev.term}` })));
    setBusy(false);
    if (error) { setErr('Could not add the balances. Nothing was changed. Only the proprietor or bursar can.'); return; }
    setMsg(`${chosen.length} balance(s) brought forward, ${formatNaira(total)}.`); reload();
  }
  const anyEstimated = result.rows.some((r) => r.estimated);
  return (
    <section className="card"><h3>Carry forward unpaid fees</h3>
      <p className="muted">From {prev.session} term {prev.term} to {session} term {term}.{!anyEstimated && result.rows.length > 0 ? ' Based on the invoices issued for last term.' : ''}</p>
      {anyEstimated && <p className="notice"><strong>Estimated.</strong> Where last term's invoice was never issued, the amount is worked out from today's fees for the pupil's current class. Those rows are not ticked. Check them against your own records first.</p>}
      {result.rows.length === 0 ? <p>Nobody has unpaid fees from last term{result.skipped ? ' that still need carrying forward' : ''}.</p> : (
        <table className="table"><thead><tr><th /><th>Pupil</th><th>Class last term</th><th>Invoiced</th><th>Paid</th><th>Unpaid</th></tr></thead><tbody>
          {result.rows.map((r) => (
            <tr key={r.id}><td><input type="checkbox" aria-label={`Carry forward ${r.name}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} /></td>
              <td><strong>{r.name}</strong>{r.left && <div className="muted small">Left school. Still owes, stays visible.</div>}{r.estimated && <div className="muted small">Estimated</div>}</td>
              <td>{r.className ?? '-'}</td><td>{formatNaira(r.invoiced)}</td><td>{formatNaira(r.paid)}</td><td><strong>{formatNaira(r.unpaid)}</strong></td></tr>
          ))}
        </tbody></table>
      )}
      {result.skipped > 0 && <p className="muted small">{result.skipped} pupil{result.skipped === 1 ? '' : 's'} already {result.skipped === 1 ? 'has' : 'have'} a balance brought forward this term and {result.skipped === 1 ? 'is' : 'are'} skipped.</p>}
      <Err msg={err} />{msg && <p role="status">{msg}</p>}
      {result.rows.length > 0 && <div className="row"><span><strong>{chosen.length} selected</strong> · {formatNaira(total)} will be added as balance brought forward</span>
        <button className="btn primary" disabled={busy || chosen.length === 0} onClick={add}>{`Add ${chosen.length} balance${chosen.length === 1 ? '' : 's'}`}</button></div>}
    </section>
  );
}
