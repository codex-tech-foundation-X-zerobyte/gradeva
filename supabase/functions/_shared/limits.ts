// Amount rules for an online payment. Kept free of Deno-only code so the same file is tested with Vitest.
export const MIN_ONLINE = 100;
export const MAX_ONLINE = 10_000_000;

/** Returns a message for the parent when the amount cannot be taken, or null when it is fine. `balance` is what the pupil still owes this term. */
export function checkAmount(amount: unknown, balance: number): string | null {
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < MIN_ONLINE || amount > MAX_ONLINE) return 'Enter an amount of at least ₦100.';
  if (balance < MIN_ONLINE) return balance <= 0 ? 'Nothing is owed this term.' : 'The balance is below ₦100. Please pay it at the bursar office.';
  if (amount > balance) return `You cannot pay more than the balance of ₦${balance.toLocaleString('en-NG')}.`;
  return null;
}
