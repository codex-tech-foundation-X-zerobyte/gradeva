import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from '../lib/supabase';
import { validAccountNumber } from '../../supabase/functions/_shared/subaccount';

interface Payout { status: 'requested' | 'active' | 'rejected'; bank_name: string; account_number: string; account_name: string; reject_reason: string | null }
const masked = (n: string) => `******${n.slice(-4)}`;

/** The proprietor asks to be paid through a Paystack subaccount: parents pay one Gradeva account and Paystack settles to the school's bank. Closed until the platform opens it. */
export function PayoutCard() {
  const { school } = useSchool();
  const [open, setOpen] = useState<boolean | null>(null);
  const [acct, setAcct] = useState<Payout | null>(null);
  const [banks, setBanks] = useState<{ name: string; code: string }[]>([]);
  const [f, setF] = useState({ bank: '', number: '', name: '' });
  const [msg, setMsg] = useState<string | null>(null); const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!school) return;
    const o = await supabase.rpc('subaccounts_open'); const isOpen = !o.error && o.data === true; setOpen(isOpen);
    const a = await supabase.from('payout_accounts').select('status,bank_name,account_number,account_name,reject_reason').eq('school_id', school.id).maybeSingle();
    setAcct((a.data as Payout | null) ?? null);
    if (isOpen && (!a.data || (a.data as Payout).status !== 'active')) {
      const b = await supabase.functions.invoke('paystack-subaccount', { body: { action: 'banks' } });
      setBanks((b.data?.banks as { name: string; code: string }[] | undefined) ?? []);
    }
  }, [school]);
  useEffect(() => { load(); }, [load]);

  async function send(e: FormEvent) {
    e.preventDefault(); setError(null); setMsg(null);
    const bank = banks.find((x) => x.code === f.bank);
    if (!bank) { setError('Choose your bank.'); return; }
    if (!validAccountNumber(f.number)) { setError('The account number must be exactly 10 digits.'); return; }
    if (f.name.trim().length < 2) { setError('Write the name on the account.'); return; }
    setBusy(true);
    const r = await supabase.rpc('request_payout_account', { p_school: school!.id, p_bank_code: bank.code, p_bank_name: bank.name, p_account_number: f.number.trim(), p_account_name: f.name.trim() });
    setBusy(false);
    if (r.error) { setError(r.error.message.includes('already active') ? 'A payout account is already active. Contact support to change it.' : 'Could not send the request. Only the proprietor can, and Gradeva must have opened this.'); return; }
    setMsg('Request sent. Gradeva will check the account with the bank and switch it on.'); setF({ bank: '', number: '', name: '' }); load();
  }

  if (open === null) return null;
  if (!open && !acct) return <section className="card" style={{ marginBottom: 16 }}><h3>Paystack subaccount</h3><p className="muted">Coming soon. Parents will pay one Gradeva account and the money will be settled to your school's bank account. We will tell you when it opens.</p></section>;
  return (
    <section className="card" style={{ marginBottom: 16 }}><h3>Paystack subaccount</h3>
      {acct?.status === 'active' && <p role="status"><span className="dot ok" />On. Parent payments are settled to {acct.bank_name}, {masked(acct.account_number)}. To change the account, contact support.</p>}
      {acct?.status === 'requested' && <p role="status"><span className="dot warn" />Waiting for Gradeva to check {acct.bank_name}, {masked(acct.account_number)} with the bank.</p>}
      {acct?.status === 'rejected' && <p role="alert" className="error">Not approved: {acct.reject_reason}. Fix the details below and send again.</p>}
      {acct?.status !== 'active' && (
        <form onSubmit={send}>
          <p className="muted small">The money goes to your school's bank account. You pay Paystack's fee and Gradeva's share is taken from each payment before it is settled to you.</p>
          <div className="two">
            <div><label htmlFor="po-bank">Bank</label><select id="po-bank" value={f.bank} onChange={(e) => setF({ ...f, bank: e.target.value })}><option value="">Choose your bank</option>{banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}</select></div>
            <div><label htmlFor="po-num">Account number</label><input id="po-num" inputMode="numeric" maxLength={10} value={f.number} onChange={(e) => setF({ ...f, number: e.target.value.replace(/\D/g, '').slice(0, 10) })} /></div>
          </div>
          <label htmlFor="po-name">Name on the account</label><input id="po-name" value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} />
          {error && <p role="alert" className="error">{error}</p>}{msg && <p role="status">{msg}</p>}
          <p><button className="btn primary" disabled={busy}>{acct?.status === 'requested' ? 'Send again with new details' : 'Send request'}</button></p>
        </form>
      )}
    </section>
  );
}
