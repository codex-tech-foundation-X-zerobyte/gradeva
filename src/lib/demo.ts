import { supabase } from './supabase';

export type DemoRole = 'owner' | 'principal' | 'bursar' | 'teacher' | 'parent';
export const DEMO_SLUG = 'demo';
export const DEMO_ACCOUNTS: { role: DemoRole; label: string; about: string; app: 'staff' | 'parent' }[] = [
  { role: 'owner', label: 'Proprietor', about: 'The whole school at a glance: money, results, staff.', app: 'staff' },
  { role: 'principal', label: 'Principal', about: 'Approve results, write comments, promote classes.', app: 'staff' },
  { role: 'bursar', label: 'Bursar', about: 'Fees, receipts, debtors, discounts, invoices.', app: 'staff' },
  { role: 'teacher', label: 'Teacher', about: 'Enter scores and mark the register.', app: 'staff' },
  { role: 'parent', label: 'Parent', about: 'Fees, results, attendance and notices for two children.', app: 'parent' },
];
const DOMAIN = (import.meta.env.VITE_DEMO_EMAIL_DOMAIN as string | undefined) || 'demo.gradeva.app';
export const demoEmail = (role: DemoRole, domain = DOMAIN) => `demo-${role}@${domain}`;

/**
 * Signs in as one of the demo school's people. The password is public on purpose: the demo school is permanently
 * read-only and holds sample data only, enforced by the database. Returns a plain message on failure.
 */
export async function signInAsDemo(role: DemoRole): Promise<string | null> {
  const password = import.meta.env.VITE_DEMO_PASSWORD as string | undefined;
  if (!password) return 'The demo is not set up yet.';
  const { error } = await supabase.auth.signInWithPassword({ email: demoEmail(role), password });
  return error ? 'Could not open the demo. Please try again in a moment.' : null;
}
