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

/** How long an unfinished online payment (the parent opened Paystack but has not finished) is counted against the balance. After this the parent can start again. */
export const PENDING_WINDOW_MINUTES = 30;

/** Like checkAmount, but also counts online payments that are started and not finished yet, so two of them cannot together go past what is owed. `pending` is the sum of those. */
export function checkAmountWithPending(amount: unknown, balance: number, pending: number): string | null {
  const base = checkAmount(amount, Math.max(0, balance));
  if (base) return base;
  const room = balance - Math.max(0, pending);
  if ((amount as number) <= room) return null;
  if (room < MIN_ONLINE) return `A payment of ₦${pending.toLocaleString('en-NG')} is already waiting to finish. If it did not go through, try again in ${PENDING_WINDOW_MINUTES} minutes.`;
  return `A payment of ₦${pending.toLocaleString('en-NG')} is already waiting to finish, so you can pay up to ₦${room.toLocaleString('en-NG')} more now.`;
}
