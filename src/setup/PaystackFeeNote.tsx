/** Tells a school who pays Paystack's fee. The app cannot change this: it lives in the school's own Paystack account. */
export function PaystackFeeNote() {
  return (
    <div className="card" role="note" style={{ marginBottom: 16 }}>
      <h3>Taking payments online with Paystack</h3>
      <p>Parents can pay fees by card, bank transfer or USSD. You switch this on after setup, in Payment settings, with your own Paystack account.</p>
      <p><strong>Who pays Paystack's fee is your choice, and you set it in Paystack, not here.</strong> In your Paystack dashboard open Settings, then Preferences, then Transaction fees. If you tick "Pass fees to customers", parents pay the fee on top of the school fee. If you leave it off, the school pays the fee out of each payment.</p>
    </div>
  );
}
