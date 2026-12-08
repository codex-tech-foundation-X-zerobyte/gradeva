import { useMemo, useState } from 'react';
import { formatNaira } from '../lib/format';
import { fileToCsv } from '../lib/spreadsheet';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { lagosDay } from './logic';
import { parseBankCsv, reconcile, type AwaitingPay, type BankCredit } from './reconcile';
import type { FeeData } from './useFeeData';

const dayText = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** The bursar uploads a bank statement. Credits are lined up with transfer payments waiting for confirmation. Nothing is confirmed until the button is pressed. */
export function BankReconcile({ data, reload }: { data: FeeData; reload: () => void }) {
  const [credits, setCredits] = useState<BankCredit[] | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [error, setError] = useState<string | null>(null); const [note, setNote] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [off, setOff] = useState<Set<number>>(new Set());          // matched credits the bursar un-ticked
  const [choice, setChoice] = useState<Record<number, string>>({}); // ambiguous credit -> chosen payment
  const [done, setDone] = useState<Set<number>>(new Set());        // credits already confirmed in this session

  const awaiting: AwaitingPay[] = useMemo(() => data.pays.filter((p) => p.status === 'awaiting' && p.method !== 'paystack').map((p) => {
    const k = data.kids.find((x) => x.id === p.student_id);
    return { id: p.id, kobo: Math.round(p.amount * 100), day: lagosDay(p.created_at), pupil: k?.full_name ?? '', parents: (k?.parents ?? []).map((x) => x.full_name) };
  }), [data]);
  const byId = useMemo(() => new Map(awaiting.map((p) => [p.id, p])), [awaiting]);
  const verdicts = useMemo(() => (credits ? reconcile(credits.filter((c) => !done.has(c.row)), awaiting) : []), [credits, awaiting, done]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null); setNote(null); setOff(new Set()); setChoice({}); setDone(new Set());
    try {
      const r = parseBankCsv(await fileToCsv(file));
      if (r.error) { setCredits(null); setError(r.error); return; }
      setCredits(r.credits); setSkipped(r.skipped);
    } catch { setCredits(null); setError('We could not read that file. Save the statement as .csv or .xlsx and try again.'); }
  }

  const matched = verdicts.filter((v) => v.kind === 'matched' && !off.has(v.credit.row));
  const chosen = verdicts.filter((v) => v.kind === 'ambiguous' && choice[v.credit.row]);
  const toConfirm = [...matched.map((v) => ({ row: v.credit.row, id: (v as { payId: string }).payId })), ...chosen.map((v) => ({ row: v.credit.row, id: choice[v.credit.row] }))];
  const unique = toConfirm.filter((x, i) => toConfirm.findIndex((y) => y.id === x.id) === i);
  const clash = unique.length !== toConfirm.length;

  async function confirmAll() {
    if (clash) { setError('Two lines point at the same payment. Change one of them first.'); return; }
    setBusy(true); setError(null); setNote(null);
    let ok = 0; let failed = 0; const nowDone = new Set(done);
    for (const x of unique) {
      const r = await supabase.rpc('confirm_payment', { pid: x.id });
      if (r.error) failed++; else { ok++; nowDone.add(x.row); }
    }
    setDone(nowDone); setBusy(false);
    setNote(`${ok} payment${ok === 1 ? '' : 's'} confirmed and receipts issued.${failed ? ` ${failed} could not be confirmed (already dealt with). Nothing was changed for those.` : ''}`);
    reload();
  }

  const unmatched = verdicts.filter((v) => v.kind === 'unmatched');
  const ambiguous = verdicts.filter((v) => v.kind === 'ambiguous');
  const label = (id: string) => { const p = byId.get(id); return p ? `${p.pupil} · ${formatNaira(p.kobo / 100)} · sent ${dayText(p.day)}` : id; };
  return (
    <div>
      <section className="card"><h3>Bank statement</h3>
        <p className="muted">Download your statement from your bank as CSV or Excel and choose it here. Gradeva lines up the money you received with the transfers parents have told you about. You decide what to confirm.</p>
        <label htmlFor="stmt">Statement file (.csv or .xlsx)</label>
        <input id="stmt" type="file" accept=".csv,.xlsx,text/csv" disabled={busy} onChange={(e) => pick(e.target.files?.[0])} />
        <p className="muted small">{awaiting.length} transfer payment{awaiting.length === 1 ? '' : 's'} waiting for confirmation. Paystack payments confirm themselves and are not listed.</p>
        <Err msg={error} />{note && <p role="status">{note}</p>}
      </section>
      {credits && (
        <>
          <div className="kpis" style={{ margin: '16px 0' }}>
            <div className="card kpi-card"><div><p className="muted small">Money in on statement</p><p className="kpi">{credits.length}</p></div></div>
            <div className="card kpi-card"><div><p className="muted small">Matched</p><p className="kpi">{verdicts.filter((v) => v.kind === 'matched').length + done.size}</p></div></div>
            <div className="card kpi-card"><div><p className="muted small">Needs your choice</p><p className="kpi">{ambiguous.length}</p></div></div>
            <div className="card kpi-card"><div><p className="muted small">No match</p><p className="kpi">{unmatched.length}</p></div></div>
          </div>
          <section className="card"><h3>Matched</h3>
            <div className="table-wrap"><table className="table"><thead><tr><th /><th>On the statement</th><th>Amount</th><th>Matched to</th></tr></thead><tbody>
              {verdicts.filter((v) => v.kind === 'matched').map((v) => v.kind === 'matched' && (
                <tr key={v.credit.row}><td><input type="checkbox" aria-label={`Confirm ${label(v.payId)}`} checked={!off.has(v.credit.row)} onChange={(e) => setOff((s) => { const n = new Set(s); if (e.target.checked) n.delete(v.credit.row); else n.add(v.credit.row); return n; })} /></td>
                  <td>{dayText(v.credit.day)}<div className="muted small">{v.credit.text || '-'}</div></td><td>{formatNaira(v.credit.kobo / 100)}</td>
                  <td><strong>{byId.get(v.payId)?.pupil}</strong><div className="muted small">{v.byName ? 'Same amount, and the name is on the narration' : 'Same amount, within 3 days'}</div></td></tr>
              ))}
              {verdicts.every((v) => v.kind !== 'matched') && <tr><td colSpan={4}>No sure matches.</td></tr>}
            </tbody></table></div>
          </section>
          {ambiguous.length > 0 && (
            <section className="card" style={{ marginTop: 16 }}><h3>Could be more than one pupil</h3>
              <div className="table-wrap"><table className="table"><tbody>
                {ambiguous.map((v) => v.kind === 'ambiguous' && (
                  <tr key={v.credit.row}><td>{dayText(v.credit.day)}<div className="muted small">{v.credit.text || '-'}</div></td><td>{formatNaira(v.credit.kobo / 100)}</td>
                    <td><select aria-label={`Which payment is ${formatNaira(v.credit.kobo / 100)} on ${dayText(v.credit.day)}`} value={choice[v.credit.row] ?? ''} onChange={(e) => setChoice((c) => ({ ...c, [v.credit.row]: e.target.value }))}>
                      <option value="">Leave for now</option>{v.payIds.map((id) => <option key={id} value={id}>{label(id)}</option>)}</select></td></tr>
                ))}
              </tbody></table></div>
            </section>
          )}
          <div className="row" style={{ margin: '16px 0' }}>
            <button className="btn gold" disabled={busy || unique.length === 0} onClick={confirmAll}>{`Confirm ${unique.length} payment${unique.length === 1 ? '' : 's'}`}</button>
            <span className="muted small">Confirming issues each receipt. Un-tick any line you are not sure about.</span>
          </div>
          <section className="card"><h3>Money in with no matching payment</h3>
            <div className="table-wrap"><table className="table"><tbody>
              {unmatched.map((v) => <tr key={v.credit.row}><td>{dayText(v.credit.day)}<div className="muted small">{v.credit.text || '-'}</div></td><td>{formatNaira(v.credit.kobo / 100)}</td></tr>)}
              {unmatched.length === 0 && <tr><td>Every credit has a match or a choice.</td></tr>}
            </tbody></table></div>
            <p className="muted small">These are not forced onto a pupil. If one is a school fee, use Record payment. {skipped > 0 && `${skipped} line${skipped === 1 ? '' : 's'} without a readable date were skipped.`}</p>
          </section>
        </>
      )}
    </div>
  );
}
