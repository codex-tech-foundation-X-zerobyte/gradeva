import { useEffect, useState, type FormEvent } from 'react';
import { formatNaira } from '../lib/format';
import { supabase } from '../lib/supabase';
import { lagosDay, parseAmount, payOptions, type Part } from './logic';

type Choice = 'now' | 'next' | 'full' | 'other';

/** Pay with Paystack. The parent picks what the payment plan says (due now, up to the next part, the full balance) or another amount up to the balance.
 *  The receipt appears when Paystack confirms to our server, even if this page is closed. */
export function PayOnline({ studentId, due, paid, parts, onPaid }: { studentId: string; due: number; paid: number; parts: Part[]; onPaid: () => void }) {
  const balance = due - paid;
  const options = payOptions(due, paid, parts, lagosDay(new Date().toISOString()));
  const [choice, setChoice] = useState<Choice>(options[0]?.key ?? 'other');
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(() => new URLSearchParams(window.location.search).has('reference'));

  useEffect(() => {
    if (!checking) return;
    let n = 0;
    const t = setInterval(() => { onPaid(); if (++n >= 6) { clearInterval(t); setChecking(false); } }, 3000);
    return () => clearInterval(t);
  }, [checking, onPaid]);

  const picked = options.find((o) => o.key === choice);
  const amount = choice === 'other' ? parseAmount(other) : picked?.amount ?? null;

  async function pay(e: FormEvent) {
    e.preventDefault();
    if (!amount || amount < 100) { setError('Enter an amount of at least ₦100.'); return; }
    if (amount > balance) { setError(`You cannot pay more than your balance of ${formatNaira(balance)}.`); return; }
    setBusy(true); setError(null);
    const { data, error: err } = await supabase.functions.invoke('paystack-pay', { body: { student_id: studentId, amount, return_url: `${window.location.origin}${window.location.pathname}${window.location.search.includes('school=') ? '?school=' + new URLSearchParams(window.location.search).get('school') : ''}` } });
    setBusy(false);
    if (err || data?.error || !data?.url) { setError(data?.error ?? 'Could not start the payment. Please try again.'); return; }
    window.location.href = data.url;
  }

  if (balance <= 0) return <div className="card"><h3>Pay online with Paystack</h3><p>Nothing is owed this term.</p></div>;
  if (balance < 100) return <div className="card"><h3>Pay online with Paystack</h3><p>The balance is {formatNaira(balance)}, which is below the online minimum of ₦100. Please pay it at the bursar office.</p></div>;

  const row = (key: Choice, title: string, sub: string, right: string) => (
    <label key={key} className="check" style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 56, padding: '10px 12px', border: `${choice === key ? 2 : 1.5}px solid ${choice === key ? '#F59E0B' : 'var(--line)'}`, borderRadius: 14, marginBottom: 8 }}>
      <input type="radio" name="payamt" value={key} checked={choice === key} onChange={() => setChoice(key)} aria-label={title} />
      <span style={{ flex: 1 }}><strong>{title}</strong><span className="muted small" style={{ display: 'block' }}>{sub}</span></span><strong>{right}</strong>
    </label>
  );

  return (
    <form className="card" onSubmit={pay} noValidate>
      <h3>Pay online with Paystack</h3>
      {checking && <p role="status">Checking your payment. This can take a minute.</p>}
      {options.map((o) => row(o.key, o.title, o.sub, formatNaira(o.amount)))}
      {row('other', 'Another amount', 'Any amount up to your balance', choice === 'other' ? '' : '₦ ____')}
      {choice === 'other' && <input aria-label="Amount to pay" inputMode="numeric" value={other} onChange={(e) => setOther(e.target.value)} placeholder="Amount in naira" />}
      <p className="muted small">You cannot pay more than your balance of {formatNaira(balance)}. Your receipt is issued as soon as Paystack confirms.</p>
      {error && <p role="alert" className="error">{error}</p>}
      <p><button className="btn primary" disabled={busy || !amount}>{busy ? 'Opening Paystack...' : amount ? `Pay ${formatNaira(amount)} with Paystack` : 'Pay with Paystack'}</button></p>
    </form>
  );
}
