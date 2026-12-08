import { useCallback, useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { useAi } from '../ai/api';
import { formatNaira } from '../lib/format';
import { supabase } from '../lib/supabase';
import { Err } from '../setup/shared';
import { loadStatus, type StorageStatus } from './api';
import { formatBytes, levelOf, percentUsed } from './logic';

interface PackRow { id: string; kind: 'ai' | 'storage'; name: string; amount: number; price_naira: number }
interface Req { id: string; pack_id: string; status: 'requested' | 'granted' | 'declined' }
interface ProofRow { id: string; proof_path: string }

function Meter({ label, right, pct, full }: { label: string; right: string; pct: number; full?: boolean }) {
  return (
    <div style={{ margin: '10px 0' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><span>{label}</span><span className="muted small">{right}</span></div>
      <div role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} style={{ height: 12, borderRadius: 8, background: 'var(--tint, #E8EEFF)', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', borderRadius: 8, background: full ? 'linear-gradient(90deg,#F59E0B,#FDE68A)' : 'linear-gradient(90deg,#7C8DF0,#1E3A8A)' }} />
      </div>
    </div>
  );
}

/** Proofs of confirmed payments are no longer needed once a term is closed; the proprietor can clear old ones to free space. */
function ClearProofs({ schoolId, onDone }: { schoolId: string; onDone: () => void }) {
  const [before, setBefore] = useState('');
  const [rows, setRows] = useState<ProofRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!before) { setRows(null); return; }
    supabase.from('payments').select('id,proof_path').eq('school_id', schoolId).eq('status', 'confirmed').lt('created_at', `${before}T00:00:00`).then(({ data }) =>
      setRows(((data ?? []) as { id: string; proof_path: string | null }[]).filter((r): r is ProofRow => Boolean(r.proof_path))));
  }, [before, schoolId]);

  async function clear() {
    if (!rows?.length || !window.confirm(`Delete ${rows.length} proof file(s)? The payments and receipts stay. Only the picture of the proof is removed.`)) return;
    setError(null); setNote(null);
    for (let i = 0; i < rows.length; i += 100) {
      const part = rows.slice(i, i + 100);
      const r = await supabase.storage.from('payment-proofs').remove(part.map((p) => p.proof_path));
      if (r.error) { setError('Could not delete the files. Nothing was changed.'); return; }
      const u = await supabase.from('payments').update({ proof_path: null }).in('id', part.map((p) => p.id));
      if (u.error) { setError('The files were deleted but the payment records could not be updated. Try again.'); return; }
    }
    setNote(`${rows.length} proof file(s) deleted.`); setRows([]); onDone();
  }

  return (
    <section className="card"><h3>Clear old payment proofs</h3>
      <p className="muted small">Only proofs of payments that were already confirmed. The payments and receipts are kept.</p>
      <div className="row"><label>Older than<input type="date" aria-label="Older than" value={before} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setBefore(e.target.value)} /></label>
        <button className="btn" onClick={clear} disabled={!rows?.length}>{rows ? `Delete ${rows.length} proof file(s)` : 'Pick a date'}</button></div>
      <Err msg={error} />{note && <p role="status">{note}</p>}
    </section>
  );
}

export function StoragePage() {
  const { school } = useSchool();
  const [status, setStatus] = useState<StorageStatus | null | undefined>(undefined);
  const [ai, setAi] = useState<number>(0);
  const { status: aiLive } = useAi();
  const [packs, setPacks] = useState<PackRow[]>([]);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!school) return;
    const [s, sc, pk, rq] = await Promise.all([
      loadStatus(school.id),
      supabase.from('schools').select('plans(ai_credit_naira)').eq('id', school.id).single(),
      supabase.from('packs').select('id,kind,name,amount,price_naira').eq('active', true).order('sort'),
      supabase.from('pack_requests').select('id,pack_id,status').eq('school_id', school.id),
    ]);
    setStatus(s); setAi(Number((sc.data as { plans?: { ai_credit_naira?: number } | null } | null)?.plans?.ai_credit_naira ?? 0));
    setPacks((pk.data ?? []) as PackRow[]); setReqs((rq.data ?? []) as Req[]);
  }, [school]);
  useEffect(() => { load(); }, [load]);

  if (status === undefined) return <p>Loading...</p>;
  if (status === null) return <p role="alert" className="error">Could not load your storage. Check your connection and try again.</p>;

  async function request(p: PackRow) {
    setError(null);
    const { error: e } = await supabase.from('pack_requests').insert({ school_id: school!.id, pack_id: p.id, status: 'requested' });
    if (e) setError('Could not send the request. You may already have one waiting for this pack.'); else await load();
  }
  const pct = percentUsed(status.used, status.allowance); const level = levelOf(status.used, status.allowance);
  const share = (n: number) => percentUsed(n, status.allowance);

  return (
    <div>
      <div className="two-col" style={{ marginTop: 0 }}>
        <section className="card"><h3>Storage</h3>
          <p className="kpi">{formatBytes(status.used)} <span className="muted small">of {formatBytes(status.allowance)} used</span></p>
          {level === 'full' && <p className="notice" role="alert">Your school has used all its storage. New pupil files cannot be added until you delete some or buy a pack. Parents can still send proofs of payment.</p>}
          {level === 'warn' && <p className="notice" role="alert">Your school is nearly out of storage.</p>}
          <Meter label="Plan storage and packs" right={`${pct}%`} pct={pct} full={level !== 'ok'} />
          <p className="muted small">What is using it</p>
          <Meter label="Payment proofs" right={formatBytes(status.proofs)} pct={share(status.proofs)} />
          <Meter label="Pupil documents" right={formatBytes(status.documents)} pct={share(status.documents)} />
          <Meter label="Pupil photos" right={formatBytes(status.photos)} pct={share(status.photos)} />
          <p className="muted small">Storage does not reset. Old payment proofs can be cleared below.</p>
        </section>
        <section className="card"><h3>AI credit</h3>
          <p className="kpi">{formatNaira(ai)} <span className="muted small">this term</span></p>
          {aiLive.enabled && <p role="status"><strong>{formatNaira(aiLive.remainingKobo / 100)}</strong> left to use now, plan credit and packs together.</p>}
          <p className="muted small">{aiLive.enabled ? 'AI is switched on. ' : 'AI features are coming soon. '}Plan credit resets every term. Packs you buy never expire.</p>
        </section>
      </div>
      <section className="card" style={{ marginTop: 16 }}><h3>Buy more</h3>
        <div className="table-wrap"><table className="table"><tbody>
          {packs.map((p) => {
            const open = reqs.some((r) => r.pack_id === p.id && r.status === 'requested');
            return (
              <tr key={p.id}><td><strong>{p.name}</strong><div className="muted small">{p.kind === 'storage' ? `${p.amount} GB` : `${formatNaira(p.amount)} of AI credit`}, never expires</div></td>
                <td>{p.price_naira > 0 ? formatNaira(p.price_naira) : 'Price to be confirmed'}</td>
                <td>{open ? <span className="muted">Requested. We will confirm it after payment.</span> : <button className="btn" onClick={() => request(p)} aria-label={`Request ${p.name}`}>Request pack</button>}</td></tr>
            );
          })}
          {packs.length === 0 && <tr><td>No packs are on sale right now.</td></tr>}
        </tbody></table></div>
        <Err msg={error} />
        <p className="muted small">Requesting a pack tells us you want it. The pack is added to your school once we have confirmed your payment.</p>
      </section>
      <ClearProofs schoolId={school!.id} onDone={load} />
    </div>
  );
}
