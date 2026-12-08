import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { Err, Nav } from '../setup/shared';
import { SECTIONS, type Section } from '../setup/logic';

type Row = { name: string } & Record<Section, string>;
const blank = (name = ''): Row => ({ name, nursery: '', primary: '', jss: '', ss: '' });

/** Edits the fees for one session and term. Used by the setup wizard and the bursar's Fee structure page. */
export function FeeEditor({ schoolId, session, term, saveLabel = 'Save changes', back, onSaved }: {
  schoolId: string; session: string; term: number; saveLabel?: string; back?: () => void; onSaved?: () => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    supabase.from('fee_items').select('name,section,amount').eq('school_id', schoolId).eq('session', session).eq('term', term).then(({ data }) => {
      const byName = new Map<string, Row>();
      for (const i of (data ?? []) as { name: string; section: Section; amount: number }[]) {
        const r = byName.get(i.name) ?? blank(i.name);
        r[i.section] = String(i.amount);
        byName.set(i.name, r);
      }
      setRows(byName.size ? [...byName.values()] : [blank('Tuition'), blank('Development levy')]);
    });
  }, [schoolId, session, term]);

  if (!rows) return <p>Loading...</p>;

  async function save() {
    setBusy(true); setError(null); setSaved(false);
    const want = rows!.filter((r) => r.name.trim()).flatMap((r) =>
      SECTIONS.map((s) => ({ school_id: schoolId, name: r.name.trim(), section: s.key, amount: Math.round(Number(r[s.key]) || 0), session, term }))
        .filter((i) => i.amount > 0));
    // Save the new set first, then remove anything no longer wanted, so a failure never leaves a school with no fees.
    const up = want.length ? await supabase.from('fee_items').upsert(want, { onConflict: 'school_id,session,term,name,section' }) : null;
    if (up?.error) { setError('Could not save. Please try again.'); setBusy(false); return; }
    const keep = new Set(want.map((i) => `${i.name}|${i.section}`));
    const cur = await supabase.from('fee_items').select('id,name,section').eq('school_id', schoolId).eq('session', session).eq('term', term);
    const drop = ((cur.data ?? []) as { id: string; name: string; section: string }[]).filter((i) => !keep.has(`${i.name}|${i.section}`)).map((i) => i.id);
    if (drop.length) await supabase.from('fee_items').delete().in('id', drop);
    setBusy(false); setSaved(true); onSaved?.();
  }

  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="step">
      <p className="muted">Amounts in naira for {session}, term {term}. Leave a box empty if a section does not pay that fee.</p>
      <div className="table-wrap"><table className="table"><thead><tr><th>Fee item</th>{SECTIONS.map((s) => <th key={s.key}>{s.label}</th>)}</tr></thead><tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            <td><input aria-label="Fee item" value={r.name} onChange={(e) => set(i, { name: e.target.value })} /></td>
            {SECTIONS.map((s) => <td key={s.key}><input aria-label={`${r.name || 'Fee'} for ${s.label}`} type="number" min={0} value={r[s.key]} onChange={(e) => set(i, { [s.key]: e.target.value })} /></td>)}
          </tr>
        ))}
      </tbody></table></div>
      <button type="button" className="btn" onClick={() => setRows([...rows, blank()])}>+ Add fee item</button>
      <Err msg={error} />
      {saved && <p role="status">Saved.</p>}
      <Nav back={back} onNext={save} busy={busy} nextLabel={saveLabel} />
    </div>
  );
}
