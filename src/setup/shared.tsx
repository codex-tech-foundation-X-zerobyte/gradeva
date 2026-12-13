import type { ReactNode } from 'react';

export interface SchoolRow {
  id: string; slug: string; name: string; type: string; state: string; brand_primary: string; brand_accent: string;
  logo_url: string | null; motto: string | null; current_session: string | null; current_term: number | null;
  term_starts: string | null; term_ends: string | null; setup_step: number; setup_completed_at: string | null;
  grading: import('./logic').Grading;
  payment_methods: { transfer: { enabled: boolean; accounts: { bank: string; name: string; number: string }[] }; cash: { enabled: boolean }; pos: { enabled: boolean }; note: string };
  paystack_enabled?: boolean; paystack_subaccount_enabled?: boolean; paystack_public_key?: string | null; status?: string; trial_ends_at?: string | null; paid_until?: string | null; plan_id?: string | null;
}

export interface StepProps { school: SchoolRow; refresh: () => Promise<void>; next: () => void; back?: () => void }

export function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return <div className="field"><label htmlFor={id}>{label}</label>{children}</div>;
}

export function Nav({ back, onNext, nextLabel = 'Save and continue', busy, disabled }: { back?: () => void; onNext: () => void; nextLabel?: string; busy?: boolean; disabled?: boolean }) {
  return (
    <div className="step-nav">
      {back ? <button type="button" className="btn" onClick={back}>Back</button> : <span />}
      <button type="button" className="btn primary" onClick={onNext} disabled={busy || disabled}>{busy ? 'Saving...' : nextLabel}</button>
    </div>
  );
}

export const Err = ({ msg }: { msg: string | null }) => (msg ? <p role="alert" className="error">{msg}</p> : null);
