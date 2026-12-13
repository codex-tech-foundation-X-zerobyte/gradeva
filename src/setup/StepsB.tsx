import { PaystackFeeNote } from './PaystackFeeNote';
import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { Err, Field, Nav, type StepProps } from './shared';
import { isAccountNumber } from './logic';
import { FeeEditor } from '../fees/FeeEditor';
import { CredentialTable, type Cred } from '../people/Credentials';
import { ImportPupils } from '../people/ImportPupils';

export function Fees({ school, next, back }: StepProps) {
  if (!school.current_session || !school.current_term) {
    return <div className="step"><p>Set the session and term in step 2 first.</p><Nav back={back} onNext={next} nextLabel="Skip" /></div>;
  }
  return <FeeEditor schoolId={school.id} session={school.current_session} term={school.current_term} saveLabel="Save and continue" back={back} onSaved={next} />;
}

export function Payments({ school, refresh, next, back }: StepProps) {
  const [p, setP] = useState(school.payment_methods);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setAcc = (i: number, patch: Partial<{ bank: string; name: string; number: string }>) =>
    setP({ ...p, transfer: { ...p.transfer, accounts: p.transfer.accounts.map((a, j) => (j === i ? { ...a, ...patch } : a)) } });

  async function save() {
    if (p.transfer.enabled && p.transfer.accounts.some((a) => !a.bank || !a.name || !isAccountNumber(a.number))) {
      setError('Each bank account needs a bank, an account name and a 10-digit account number.'); return;
    }
    setBusy(true);
    const r = await supabase.from('schools').update({ payment_methods: p }).eq('id', school.id);
    setBusy(false);
    if (r.error) setError('Could not save. Please try again.'); else { await refresh(); next(); }
  }

  return (
    <div className="step">
      {back && <PaystackFeeNote />}
      <label className="check"><input type="checkbox" checked={p.transfer.enabled} onChange={(e) => setP({ ...p, transfer: { ...p.transfer, enabled: e.target.checked } })} /> Bank transfer</label>
      {p.transfer.enabled && (
        <>
          {p.transfer.accounts.map((a, i) => (
            <div className="three" key={i}>
              <input aria-label="Bank" placeholder="Bank" value={a.bank} onChange={(e) => setAcc(i, { bank: e.target.value })} />
              <input aria-label="Account name" placeholder="Account name" value={a.name} onChange={(e) => setAcc(i, { name: e.target.value })} />
              <input aria-label="Account number" inputMode="numeric" placeholder="Account number" value={a.number} onChange={(e) => setAcc(i, { number: e.target.value })} />
            </div>
          ))}
          <button type="button" className="btn" onClick={() => setP({ ...p, transfer: { ...p.transfer, accounts: [...p.transfer.accounts, { bank: '', name: '', number: '' }] } })}>+ Add bank account</button>
        </>
      )}
      <label className="check"><input type="checkbox" checked={p.cash.enabled} onChange={(e) => setP({ ...p, cash: { enabled: e.target.checked } })} /> Cash at the school</label>
      <label className="check"><input type="checkbox" checked={p.pos.enabled} onChange={(e) => setP({ ...p, pos: { enabled: e.target.checked } })} /> POS at the school</label>
      <Field id="note" label="Note shown to parents"><textarea id="note" rows={3} value={p.note} onChange={(e) => setP({ ...p, note: e.target.value })} /></Field>
      <Err msg={error} />
      <Nav back={back} onNext={save} busy={busy} />
    </div>
  );
}

export function Staff({ school, next, back }: StepProps) {
  const [rows, setRows] = useState([{ name: '', identifier: '', role: 'teacher' }]);
  const [creds, setCreds] = useState<Cred[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function invite() {
    setBusy(true); setError(null);
    const made: Cred[] = [];
    for (const r of rows.filter((x) => x.name && x.identifier)) {
      const { data, error: err } = await supabase.functions.invoke('create-login', { body: { action: 'staff', school_id: school.id, full_name: r.name, identifier: r.identifier, role: r.role } });
      if (err || data?.error) { setError(`${r.name}: ${data?.error ?? 'could not be added.'}`); continue; }
      made.push({ ...data.results[0], login: `${r.name} (${r.identifier})` });
    }
    setCreds([...creds, ...made]); setRows([{ name: '', identifier: '', role: 'teacher' }]); setBusy(false);
  }

  return (
    <div className="step">
      <p className="muted">Each person gets their own workspace. Add them with a phone number or email.</p>
      {rows.map((r, i) => (
        <div className="three" key={i}>
          <input aria-label="Name" placeholder="Name" value={r.name} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
          <input aria-label="Phone or email" placeholder="Phone or email" value={r.identifier} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, identifier: e.target.value } : x)))} />
          <select aria-label="Role" value={r.role} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))}>
            <option value="teacher">Teacher</option><option value="bursar">Bursar</option><option value="principal">Principal</option><option value="registrar">Registrar</option>
          </select>
        </div>
      ))}
      <div className="row"><button type="button" className="btn" onClick={() => setRows([...rows, { name: '', identifier: '', role: 'teacher' }])}>+ Add another person</button>
        <button type="button" className="btn primary" onClick={invite} disabled={busy}>{busy ? 'Adding...' : 'Create logins'}</button></div>
      <Err msg={error} />
      <CredentialTable title="Staff logins" creds={creds} />
      <Nav back={back} onNext={next} nextLabel="Continue" />
    </div>
  );
}

export function Students({ school, back }: StepProps) {
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function finish() {
    setBusy(true);
    const r = await supabase.rpc('complete_setup', { sid: school.id });
    setBusy(false);
    if (r.error) setError('Could not finish setup.'); else setDone(true);
  }

  if (done) return <div className="step"><h2>Setup is complete</h2><p>We will review your school and email you when it is approved. Your 30-day trial starts then.</p></div>;
  return (
    <div className="step">
      <ImportPupils school={school} />
      <Err msg={error} />
      <Nav back={back} onNext={finish} nextLabel="Finish setup" busy={busy} />
    </div>
  );
}
