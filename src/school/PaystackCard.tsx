import { useState, type FormEvent } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from '../lib/supabase';
import type { SchoolRow } from '../setup/shared';

/** The school's own Paystack account for parent fee payments. The secret key is sent once and never shown again. */
export function PaystackCard({ row, reload }: { row: SchoolRow; reload: () => void }) {
  const { school } = useSchool();
  const [pub, setPub] = useState(row.paystack_public_key ?? '');
  const [sec, setSec] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const webhook = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/paystack-webhook`;

  async function call(body: Record<string, unknown>, done: string) {
    if (!school) return;
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.functions.invoke('paystack-keys', { body: { school_id: school.id, ...body } });
    setBusy(false);
    if (error || data?.error) { setMsg(data?.error ?? 'That did not work. Please try again.'); return; }
    setSec(''); setMsg(done); reload();
  }
  const save = (e: FormEvent) => { e.preventDefault(); call({ public_key: pub, secret_key: sec }, 'Saved. Parents can now pay online.'); };

  return (
    <form className="card" onSubmit={save} style={{ marginBottom: 16 }}>
      <h3>Online payments with Paystack</h3>
      <p className="muted small">Create your own free Paystack account at paystack.com. Money goes straight to your bank account.</p>
      <p className="muted small"><strong>Who pays Paystack's fee:</strong> you choose this in Paystack, not here. Open Settings, Preferences, Transaction fees. Tick "Pass fees to customers" and parents pay the fee on top of the school fee. Leave it off and the school pays it.</p>
      <p><span className={`dot ${row.paystack_enabled ? 'ok' : 'warn'}`} />{row.paystack_enabled ? 'Online payment is on' : 'Online payment is off'}</p>
      <div className="two">
        <div><label htmlFor="pk">Paystack public key</label><input id="pk" value={pub} onChange={(e) => setPub(e.target.value)} placeholder="pk_live_..." /></div>
        <div><label htmlFor="sk">Paystack secret key</label><input id="sk" type="password" autoComplete="off" value={sec} onChange={(e) => setSec(e.target.value)} placeholder={row.paystack_enabled ? 'Saved safely. Paste a new one to change it.' : 'sk_live_...'} /></div>
      </div>
      <p className="muted small">In Paystack, under Settings, API Keys and Webhooks, paste this as your webhook address:</p>
      <input readOnly aria-label="Webhook address" value={webhook} onFocus={(e) => e.currentTarget.select()} />
      {msg && <p role="status">{msg}</p>}
      <p><button className="btn primary" disabled={busy || !pub || !sec}>Save Paystack settings</button>{' '}
        {row.paystack_enabled && <button type="button" className="btn" disabled={busy} onClick={() => call({ action: 'disable' }, 'Online payment is off. Your keys are kept.')}>Turn off</button>}</p>
    </form>
  );
}
