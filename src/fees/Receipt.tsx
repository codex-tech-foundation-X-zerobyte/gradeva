import { formatNaira } from '../lib/format';
import { receiptNo, receiptText, whatsappLink } from './logic';
import type { PayRow } from './api';

export function ReceiptCard({ school, pupil, className, pay, balance, phone }: { school: string; pupil: string; className: string | null; pay: PayRow; balance: number; phone?: string }) {
  const text = receiptText(school, pupil, pay.amount, pay.receipt_no, balance);
  return (
    <div className="card receipt">
      <div className="receipt-head"><strong>{school}</strong><span>Receipt {receiptNo(pay.receipt_no)}</span></div>
      <dl>
        <dt>Pupil</dt><dd>{pupil}{className ? `, ${className}` : ''}</dd>
        <dt>Date</dt><dd>{new Date(pay.created_at).toLocaleDateString('en-GB')}</dd>
        <dt>Term</dt><dd>{pay.session ?? '-'}{pay.term ? `, term ${pay.term}` : ''}</dd>
        <dt>Method</dt><dd>{pay.method === 'pos' ? 'POS' : pay.method === 'cash' ? 'Cash' : 'Bank transfer'}</dd>
        <dt>Amount paid</dt><dd><strong>{formatNaira(pay.amount)}</strong></dd>
        <dt>Balance</dt><dd>{formatNaira(Math.max(balance, 0))}</dd>
      </dl>
      {pay.status === 'reversed' && <p className="error">Reversed: {pay.reverse_reason}</p>}
      <div className="row no-print">
        <button className="btn" onClick={() => window.print()}>Print</button>
        {phone && <a className="btn primary" href={whatsappLink(phone, text)} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>}
      </div>
    </div>
  );
}
