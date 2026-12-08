/** Turns Supabase's sign-in and sign-up messages into something a school owner can act on. */
export function explainAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('not confirmed')) return 'This email was used while email confirmation was switched on, so it is stuck as unconfirmed. In Supabase, open Authentication, Users, delete this user (or confirm it), then register again.';
  if (m.includes('invalid login') || m.includes('invalid credentials')) return 'An account with this email already exists with a different password. Type the password you used the first time, or use another email.';
  if (m.includes('rate limit')) return 'Too many attempts. Please wait a few minutes and try again.';
  if (m.includes('password')) return 'That password is not accepted. Use at least 8 characters.';
  return message || 'Could not create the account. Please try again.';
}

export const isAlreadyRegistered = (message: string) => /already (registered|exists)|already been registered/i.test(message);
