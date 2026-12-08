// Rules for the Paystack subaccount flow. Free of Deno-only code so the same file is tested with Vitest.
export const SUB_PREFIX = 'GS'; // payments through a subaccount use the platform's Paystack account, so their references start with GS-

/** A Nigerian bank account number (NUBAN) is exactly 10 digits. */
export const validAccountNumber = (s: string) => /^\d{10}$/.test(s.trim());

/** Our share of one payment, in kobo, for Paystack's transaction_charge. The percentage is set on the admin page. Rounded down so the school never pays more than the stated percentage. Never more than the payment itself. */
export function commissionKobo(amountNaira: number, percent: number): number {
  if (!(amountNaira > 0) || !(percent > 0)) return 0;
  const kobo = Math.round(amountNaira * 100);
  return Math.min(kobo, Math.floor((kobo * Math.min(percent, 100)) / 100 + 1e-9));
}

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !['ltd', 'limited', 'the', 'and', 'school', 'schools', 'nur', 'pri', 'sec'].includes(w));
/** Whether the name on the bank account looks like the school or its owner: at least half the words of the shorter name appear in the other. A person still decides when it does not. */
export function namesLookAlike(a: string, b: string): boolean {
  const x = words(a), y = words(b); if (!x.length || !y.length) return false;
  const [s, l] = x.length <= y.length ? [x, y] : [y, x];
  return s.filter((w) => l.includes(w)).length / s.length >= 0.5;
}

/** Which key a payment reference is settled with. */
export const settlesWithPlatform = (ref: string) => ref.startsWith('GB-') || ref.startsWith(`${SUB_PREFIX}-`);
