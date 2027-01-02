export interface Plan { id?: string; name: string; student_limit: number; price_term: number; price_year: number; ai_credit_naira: number; ai_daily_cap?: number; storage_gb: number; active: boolean; sort: number }

/** Returns a message if the plan cannot be saved, otherwise null. */
export function validatePlan(p: Plan): string | null {
  if (!p.name.trim()) return 'Give the plan a name.';
  if (!Number.isInteger(p.student_limit) || p.student_limit < 1) return 'The student limit must be a whole number above 0.';
  if (!Number.isInteger(p.price_term) || p.price_term < 0) return 'The term price must be a whole number of naira.';
  if (!Number.isInteger(p.price_year) || p.price_year < 0) return 'The year price must be a whole number of naira.';
  if (!Number.isInteger(p.ai_credit_naira) || p.ai_credit_naira < 0) return 'AI credit must be a whole number of naira, 0 or more.';
  if (p.ai_daily_cap !== undefined && (!Number.isInteger(p.ai_daily_cap) || p.ai_daily_cap < 0)) return 'AI requests per day must be a whole number, 0 or more.';
  if (!Number.isInteger(p.storage_gb) || p.storage_gb < 0) return 'Storage must be a whole number of GB, 0 or more.';
  return null;
}

export interface Pack { id?: string; kind: 'ai' | 'storage'; name: string; amount: number; price_naira: number; active: boolean; sort: number }

export function validatePack(p: Pack): string | null {
  if (!p.name.trim()) return 'Give the pack a name.';
  if (!Number.isInteger(p.amount) || p.amount < 1) return 'The pack size must be a whole number above 0.';
  if (!Number.isInteger(p.price_naira) || p.price_naira < 0) return 'The pack price must be a whole number of naira.';
  return null;
}

/** Our share of each Paystack payment: 0 to 100, at most two decimals. Matches the database check. */
export function validateCommission(v: string): string | null {
  return /^(100(\.0{1,2})?|[0-9]{1,2}(\.[0-9]{1,2})?)$/.test(v.trim()) ? null : 'Enter a percentage from 0 to 100, for example 2.5.';
}

/** Overflow price per 1,000 tokens in naira, charged from credit packs past the daily cap. 0 means no overflow. */
export function validateAiPrice(v: string): string | null {
  return /^[0-9]{1,5}(\.[0-9]{1,4})?$/.test(v.trim()) ? null : 'Enter the AI price per 1,000 tokens in naira, for example 2.5.';
}

export { formatNaira } from '../lib/format';

export function daysLeft(endsAt: string | null, now: Date = new Date()): number | null {
  if (!endsAt) return null;
  return Math.ceil((new Date(endsAt).getTime() - now.getTime()) / 86_400_000);
}

export interface AdminSchool {
  id: string; name: string; slug: string; state: string; type: string; status: string; plan_id: string | null;
  plan_name: string | null; approved_at: string | null; setup_completed_at: string | null; trial_ends_at: string | null;
  created_at: string; owner_email: string | null; student_count: number; paid_until?: string | null;
}

/** A paid school whose period has run out is read-only, the same rule the database uses. */
export const planEnded = (s: AdminSchool, now: Date = new Date()): boolean => s.status === 'active' && !!s.paid_until && new Date(s.paid_until) <= now;

/** What the Status column shows. A trial that has run out reads as ended, matching the database's read-only rule. */
export function statusLabel(s: AdminSchool, now: Date = new Date()): string {
  if (s.status === 'trial') return (daysLeft(s.trial_ends_at, now) ?? 0) > 0 ? 'Trial' : 'Trial ended (read-only)';
  if (s.status === 'pending') return s.approved_at ? 'Approved, setting up' : 'Waiting for approval';
  if (planEnded(s, now)) return 'Plan ended (read-only)';
  return { active: 'Active', readonly: 'Read-only', suspended: 'Suspended' }[s.status] ?? s.status;
}

export function summarise(list: AdminSchool[], now: Date = new Date()) {
  return {
    active: list.filter((s) => s.status === 'active' && !planEnded(s, now)).length,
    trials: list.filter((s) => s.status === 'trial' && (daysLeft(s.trial_ends_at, now) ?? 0) > 0).length,
    waiting: list.filter((s) => s.status === 'pending' && !s.approved_at).length,
    ended: list.filter((s) => s.status === 'readonly' || planEnded(s, now) || (s.status === 'trial' && (daysLeft(s.trial_ends_at, now) ?? 0) <= 0)).length,
    students: list.reduce((n, s) => n + Number(s.student_count), 0),
  };
}

/** Audit codes ('school:approved', 'members:INSERT') in plain words for the dashboard and audit log. */
export function actionLabel(action: string): string {
  const [area, verb = ''] = action.split(':');
  const areas: Record<string, string> = {
    school: 'School', scores: 'Scores', results: 'Results', students: 'Pupils', applications: 'Admissions',
    leave: 'Staff leave', members: 'Staff', fee_adjustments: 'Fee adjustment', payments: 'Payment',
    parents: 'Parent', classes: 'Class', subjects: 'Subject',
  };
  const verbs: Record<string, string> = {
    approved: 'approved', suspended: 'suspended', activated: 'activated', trial_extended: 'trial extended',
    paid: 'paid', released: 'released', withdrawn: 'withdrawn', graduate: 'graduated', promote: 'promoted',
    reinstate: 'reinstated', admit: 'admitted', approve: 'approved', decline: 'declined',
    INSERT: 'added', UPDATE: 'changed', DELETE: 'removed',
  };
  const a = areas[area] ?? area.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const v = verbs[verb] ?? verb.replace(/_/g, ' ').toLowerCase();
  return v ? `${a} ${v}` : a;
}
