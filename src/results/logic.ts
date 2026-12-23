import { gradeFor, type Band, type Grading } from '../setup/logic';

/** Whole numbers from 0 up to the limit. Empty means "not entered yet". */
export function parseScore(input: string, max: number): { value: number | null; error: string | null } {
  const t = input.trim();
  if (t === '') return { value: null, error: null };
  if (!/^\d+$/.test(t)) return { value: null, error: 'Use a whole number.' };
  const n = Number(t);
  return n > max ? { value: null, error: `The most is ${max}.` } : { value: n, error: null };
}

/** Competition ranking: equal scores share a position, the next position is skipped (1, 2, 2, 4). */
export function ranks(totals: number[]): number[] {
  // Position = 1 + how many totals are higher, so equal totals share a position. Sorted once instead of compared against everyone (a class of 300 is 90 thousand comparisons otherwise).
  const first = new Map<number, number>();
  [...totals].sort((a, b) => b - a).forEach((t, i) => { if (!first.has(t)) first.set(t, i + 1); });
  return totals.map((t) => first.get(t) as number);
}

export function ordinal(n: number): string {
  const r = n % 100;
  if (r >= 11 && r <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

export type GroupStatus = 'not_started' | 'draft' | 'submitted' | 'approved' | 'mixed';
export function groupStatus(statuses: string[], pupils: number): GroupStatus {
  if (statuses.length === 0) return 'not_started';
  const set = new Set(statuses);
  if (set.size > 1 || statuses.length < pupils) return set.size === 1 && set.has('draft') ? 'draft' : 'mixed';
  return [...set][0] as GroupStatus;
}
export const STATUS_LABEL: Record<GroupStatus, string> = {
  not_started: 'Not started', draft: 'Draft', submitted: 'Waiting for the principal', approved: 'Approved', mixed: 'Partly entered',
};

export interface Card {
  state: 'ok';
  grading: Grading;
  subjects: { subject: string; ca: number; exam: number }[];
  position: number | null; class_size: number | null;
  attendance: { present: number; late: number; absent: number } | null;
}
export interface CardLine { subject: string; ca: number; exam: number; total: number; grade: string; remark: string }

export function cardLines(subjects: Card['subjects'], bands: Band[]): CardLine[] {
  return subjects.map((s) => { const total = s.ca + s.exam; const b = gradeFor(total, bands); return { ...s, total, grade: b.grade, remark: b.remark }; });
}
export const average = (lines: CardLine[]): number => (lines.length ? Math.round((lines.reduce((n, l) => n + l.total, 0) / lines.length) * 10) / 10 : 0);

export const RATING_ITEMS = ['Neatness', 'Punctuality', 'Honesty', 'Leadership', 'Sports and games', 'Politeness', 'Attentiveness', 'Handwriting'] as const;
export const RATING_WORDS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
export type Template = 'classic' | 'compact' | 'cumulative';
export const TEMPLATES: { key: Template; name: string; about: string }[] = [
  { key: 'classic', name: 'Classic', about: 'CA, exam, total, grade and remark for each subject.' },
  { key: 'compact', name: 'Compact', about: 'Subject, total and grade only. Fits more on one page.' },
  { key: 'cumulative', name: 'Cumulative', about: 'Terms 1, 2 and 3 side by side with the yearly average.' },
];

/** Schools spell the same subject differently. Compare by a common name. */
export const canonSubject = (s: string): string => {
  const t = s.trim().toLowerCase().replace(/\s+/g, ' ');
  if (['mathematics', 'math', 'maths', 'general mathematics'].includes(t)) return 'maths';
  if (['english', 'english language', 'english studies'].includes(t)) return 'english';
  return t;
};
export interface PromotionRule { passMark: number; mustPass: string[] }
export type Decision = 'promote' | 'repeat' | 'review';
/** Promote if the average reaches the pass mark and every must-pass subject does too. Close calls (up to 3 below) go to the principal. */
export function decidePromotion(rule: PromotionRule, totals: { subject: string; total: number }[]): { decision: Decision; average: number } {
  if (totals.length === 0) return { decision: 'review', average: 0 };
  const average = Math.round((totals.reduce((n, t) => n + t.total, 0) / totals.length) * 10) / 10;
  const failedCore = rule.mustPass.some((m) => { const t = totals.find((x) => canonSubject(x.subject) === canonSubject(m)); return !t || t.total < rule.passMark; });
  if (average >= rule.passMark) return { decision: failedCore ? 'repeat' : 'promote', average };
  return { decision: average >= rule.passMark - 3 ? 'review' : 'repeat', average };
}

export interface CumulativeLine { subject: string; t1: number | null; t2: number | null; t3: number | null; average: number }
export function cumulativeLines(rows: { subject: string; t1: number | null; t2: number | null; t3: number | null }[]): CumulativeLine[] {
  return rows.map((r) => { const have = [r.t1, r.t2, r.t3].filter((x): x is number => x !== null); return { ...r, average: have.length ? Math.round((have.reduce((a, b) => a + b, 0) / have.length) * 10) / 10 : 0 }; });
}

export interface BroadRow { id: string; name: string; totals: Record<string, number | null>; total: number; average: number; position: number | null }
/** One row per pupil, one column per subject, with the same positions the report card gives (competition ranking on the sum of totals). */
export function broadsheet(pupils: { id: string; full_name: string }[], scores: { student_id: string; subject: string; ca: number; exam: number }[]): { subjects: string[]; rows: BroadRow[] } {
  const subjects = [...new Set(scores.map((x) => x.subject))].sort((a, b) => a.localeCompare(b));
  const rows: BroadRow[] = pupils.map((p) => {
    const mine = scores.filter((x) => x.student_id === p.id);
    const totals: Record<string, number | null> = {}; for (const sub of subjects) { const f = mine.find((x) => x.subject === sub); totals[sub] = f ? f.ca + f.exam : null; }
    const total = mine.reduce((n, x) => n + x.ca + x.exam, 0);
    return { id: p.id, name: p.full_name, totals, total, average: mine.length ? Math.round((total / mine.length) * 10) / 10 : 0, position: null };
  });
  const scored = rows.filter((r) => Object.values(r.totals).some((v) => v !== null));
  const pos = ranks(scored.map((r) => r.total)); scored.forEach((r, i) => { r.position = pos[i]; });
  rows.sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || a.name.localeCompare(b.name));
  return { subjects, rows };
}

/** CSV that opens in Excel. Quotes anything with a comma, quote or line break, and stops cells from running as formulas. */
/** One CSV cell. Text that starts with = + - @ (or a tab/return) would run as a formula when the file is opened in Excel, so it gets a leading apostrophe. Names can come from the public application form, so every export must use this. */
export function csvCell(v: string | number | null): string {
  let t = v === null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(t) && Number.isNaN(Number(t))) t = `'${t}`;
  return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}
export function toCsv(rows: (string | number | null)[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}
