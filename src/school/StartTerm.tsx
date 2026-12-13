import { useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { loadAdjustments, loadFeeItems, loadSnapshots } from '../fees/api';
import { FeeEditor } from '../fees/FeeEditor';
import { carryForward, issueState, lagosDay, nextTerm, previousTerm } from '../fees/logic';
import { CarryForward, InstalmentsPage, TermInvoices } from '../fees/MoneyPages';
import { useFeeData } from '../fees/useFeeData';
import { formatNaira } from '../lib/format';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';

type Panel = 'fees' | 'plan' | 'invoices' | 'carry' | null;
const dateText = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function Step({ n, done, title, sub, children }: { n: number; done: boolean; title: string; sub: string; children?: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '14px 0', borderBottom: '1px solid var(--line)' }}>
      <span aria-hidden="true" className="avatar" style={{ background: done ? '#2E9E6B' : undefined, color: done ? '#fff' : undefined, flex: 'none' }}>{done ? '✓' : n}</span>
      <div style={{ flex: 1 }}><strong>{title}</strong><span className="sr-only">{done ? ' (done)' : ' (to do)'}</span><div className="muted small">{sub}</div></div>
      {children}
    </div>
  );
}

/** The proprietor moves the school to the next term, then works down a checklist so the new term does not start with empty fees. */
export function StartTerm() {
  const { school } = useSchool();
  const { data, reload } = useFeeData(school?.id ?? '');
  const [starts, setStarts] = useState(''); const [ends, setEnds] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [note, setNote] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [prevFees, setPrevFees] = useState<number | null>(null);
  const [carry, setCarry] = useState<ReturnType<typeof carryForward> | null>(null);

  const session = data?.info?.current_session ?? null; const term = data?.info?.current_term ?? null;
  const next = session && term ? nextTerm(session, term) : null;

  useEffect(() => {
    if (!school || !data || !session || !term) return;
    let live = true; const prev = previousTerm(session, term);
    Promise.all([loadFeeItems(school.id, prev.session, prev.term), loadAdjustments(school.id, prev.session, prev.term), loadSnapshots(school.id, prev.session, prev.term)]).then(([items, adjs, snaps]) => {
      if (!live) return;
      const have = new Set(data.items.map((i) => `${i.section}|${i.name}`));
      setPrevFees(items.filter((i) => !have.has(`${i.section}|${i.name}`)).length);
      setCarry(carryForward(data.kids, snaps, items, adjs, data.pays.filter((p) => p.session === prev.session && p.term === prev.term), data.adjs));
    }).catch(() => { if (live) { setPrevFees(null); setCarry(null); } });
    return () => { live = false; };
  }, [school, data, session, term]);

  if (!data) return <p>Loading...</p>;
  if (!session || !term || !next) return <section className="card"><p>Set the current session and term first, under School settings, Term and classes.</p></section>;

  async function start() {
    if (!next) return;
    if (ends && starts && ends < starts) { setError('The term cannot end before it starts.'); return; }
    if (!window.confirm(`Start ${next.session}, term ${next.term}? From now on new payments, scores and attendance go to term ${next.term}. The records of term ${term} stay as they are.`)) return;
    setBusy(true); setError(null); setNote(null);
    const { error: e } = await supabase.rpc('start_new_term', { p_school: school!.id, p_session: next.session, p_term: next.term, p_starts: starts || null, p_ends: ends || null });
    setBusy(false);
    if (e) { setError(e.message.includes('already changed') ? 'The term has already changed. Reload the page and check.' : e.message.includes('end before') ? 'The term cannot end before it starts.' : 'Could not start the term. Only the proprietor can.'); return; }
    setNote(`Term ${next.term} has started. Work through the checklist below.`); setStarts(''); setEnds(''); setCarry(null); setPrevFees(null); reload();
  }
  async function copyFees() {
    setError(null); setNote(null);
    const { data: n, error: e } = await supabase.rpc('copy_fees_from_previous', { p_school: school!.id });
    if (e) { setError('Could not copy the fees.'); return; }
    setNote(`${n ?? 0} fee item(s) copied from last term.`); reload();
  }

  const feesDone = data.items.length > 0; const planDone = data.parts.length > 0;
  const st = issueState(data.kids, data.snaps, data.items); const invoicesDone = st.total > 0 && st.missing === 0;
  const carryDone = carry !== null && carry.rows.length === 0; const owed = carry?.rows.reduce((n, r) => n + r.unpaid, 0) ?? 0;
  const toggle = (p: Exclude<Panel, null>) => setPanel(panel === p ? null : p);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="card">
        <div className="row" style={{ gap: 32 }}>
          <div><p className="muted small">Now</p><p className="kpi">{session}, term {term}</p></div>
          <span aria-hidden="true" style={{ fontSize: 26 }}>→</span>
          <div><p className="muted small">Next</p><p className="kpi">{next.session}, term {next.term}</p></div>
        </div>
        <div className="row">
          <label>Term starts<input type="date" aria-label="Term starts" value={starts} onChange={(e) => setStarts(e.target.value)} /></label>
          <label>Term ends<input type="date" aria-label="Term ends" value={ends} min={starts || undefined} onChange={(e) => setEnds(e.target.value)} /></label>
        </div>
        <h3>What happens when you start term {next.term}</h3>
        <ul>
          <li>Scores, attendance, fees and receipts of term {term} stay exactly as they are.</li>
          <li>New payments, scores and attendance go to term {next.term}.</li>
          <li>The fee structure for term {next.term} starts empty, so I will offer to copy term {term}'s fees.</li>
          <li>Parents will see term {next.term} fees once you issue invoices.</li>
        </ul>
        <Err msg={error} />{note && <p role="status">{note}</p>}
        <button className="btn primary" onClick={start} disabled={busy}>{busy ? 'Starting...' : `Start term ${next.term}`}</button>
      </section>
      {next.term === 1 && <p className="notice"><strong>Starting a new session (term 3 to term 1)?</strong> Promote the pupils first under Promotion, so each pupil is in the right class when the new fees are issued.</p>}

      <section className="card"><h3>Term {term} checklist</h3>
        <Step n={1} done title={`Term ${term} is the current term`} sub={`${session}, term ${term}`} />
        <Step n={2} done={feesDone} title={`Copy the fee structure from term ${previousTerm(session, term).term}`}
          sub={feesDone ? `${data.items.length} fee items are set for this term.` : prevFees ? `This term has no fees yet, so every pupil owes ₦0. ${prevFees} fee item${prevFees === 1 ? '' : 's'} can be copied.` : 'This term has no fees yet, so every pupil owes ₦0, and last term has none to copy. Set them by hand.'}>
          {!feesDone && prevFees ? <button className="btn primary" onClick={copyFees}>Copy {prevFees} fee item{prevFees === 1 ? '' : 's'}</button> : null}
          <button className="btn" aria-expanded={panel === 'fees'} onClick={() => toggle('fees')}>{panel === 'fees' ? 'Close' : feesDone ? 'Review fees' : 'Set fees by hand'}</button>
        </Step>
        {panel === 'fees' && <div style={{ padding: '12px 0' }}><FeeEditor schoolId={school!.id} session={session} term={term} onSaved={() => { reload(); }} /></div>}
        <Step n={3} done={planDone} title="Set the payment plan dates" sub={planDone ? `${data.parts.length} parts are set.` : 'Parts and dates are different every term. Skip this if your school does not use a payment plan.'}>
          <button className="btn" aria-expanded={panel === 'plan'} onClick={() => toggle('plan')}>{panel === 'plan' ? 'Close' : 'Open Instalments'}</button>
        </Step>
        {panel === 'plan' && <div style={{ padding: '12px 0' }}><InstalmentsPage data={data} reload={reload} /></div>}
        <Step n={4} done={invoicesDone} title="Issue the invoices" sub={!feesDone ? 'Copy or set the fees first.' : `${st.issued} of ${st.total} pupils have a term ${term} invoice.`}>
          <button className="btn" aria-expanded={panel === 'invoices'} onClick={() => toggle('invoices')} disabled={!feesDone}>{panel === 'invoices' ? 'Close' : 'Open Invoices'}</button>
        </Step>
        {panel === 'invoices' && <div style={{ padding: '12px 0' }}><TermInvoices data={data} reload={reload} /></div>}
        <Step n={5} done={carryDone} title="Carry forward unpaid fees" sub={carry === null ? 'Working out last term...' : carry.rows.length === 0 ? 'Nobody has unpaid fees left to carry forward.' : `${carry.rows.length} pupil${carry.rows.length === 1 ? '' : 's'} owe ${formatNaira(owed)} from last term.`}>
          <button className="btn" aria-expanded={panel === 'carry'} onClick={() => toggle('carry')}>{panel === 'carry' ? 'Close' : 'Review and add'}</button>
        </Step>
        {panel === 'carry' && <div style={{ padding: '12px 0' }}><CarryForward data={data} reload={reload} /></div>}
        <p className="muted small">Each step stays here until it is done. You can do them in any order, but copy the fees before issuing invoices.{st.latest ? ` Invoices last issued ${dateText(lagosDay(st.latest))}.` : ''}</p>
      </section>
    </div>
  );
}
