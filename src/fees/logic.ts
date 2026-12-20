import type { Section } from '../setup/logic';
import { formatNaira } from '../lib/format';

export interface FeeItem { name: string; section: Section; amount: number; required: boolean }
export interface PayLite { student_id: string; amount: number; status: 'awaiting' | 'confirmed' | 'reversed' }
export interface Balance { id: string; due: number; paid: number; balance: number }
/** What the bursar issued for one pupil and term: the fee lines and the class are frozen at that moment. */
export interface SnapLine { name: string; amount: number; required: boolean }
export interface Snapshot { student_id: string; class_name: string; section: Section; lines: SnapLine[]; gross: number; issued_at: string }

/** Total of the required fees a pupil's section pays this term. */
export const dueFor = (items: FeeItem[], section: Section | null): number =>
  section ? items.filter((i) => i.section === section && i.required).reduce((n, i) => n + i.amount, 0) : 0;

/** Only confirmed payments count. Waiting and reversed ones never reduce a balance. */
export const paidBy = (pays: PayLite[], studentId: string): number =>
  pays.filter((p) => p.student_id === studentId && p.status === 'confirmed').reduce((n, p) => n + p.amount, 0);

export type AdjKind = 'discount_percent' | 'discount_amount' | 'brought_forward';
export interface Adjustment { id?: string; student_id: string; kind: AdjKind; value: number; reason: string }
export const ADJ_LABEL: Record<AdjKind, string> = { discount_percent: 'Discount (percent)', discount_amount: 'Discount or scholarship (naira)', brought_forward: 'Balance brought forward' };

/** gross fees, less discounts (never below zero), plus any balance brought forward. Same formula as student_due() in the database. */
export function adjustedDue(gross: number, adjs: Pick<Adjustment, 'kind' | 'value'>[]): number {
  const sum = (k: AdjKind) => adjs.filter((a) => a.kind === k).reduce((n, a) => n + a.value, 0);
  const off = Math.min(gross, Math.round((gross * Math.min(sum('discount_percent'), 100)) / 100) + sum('discount_amount'));
  return gross - off + sum('brought_forward');
}

export function validateAdjustment(a: { kind: AdjKind; value: number; reason: string }): string | null {
  if (!a.reason.trim()) return 'Give a reason, so the school remembers why.';
  if (a.reason.trim().length > 200) return 'Keep the reason under 200 characters.';
  if (!Number.isInteger(a.value) || a.value < 1) return 'Enter a whole number above 0.';
  if (a.kind === 'discount_percent' && a.value > 100) return 'A percentage cannot be more than 100.';
  return null;
}

export interface Part { due_date: string; percent: number }
/** Instalment parts must be 1 to 6, each 1 to 100 percent, dates one after the other, adding up to exactly 100. */
export function validateParts(parts: Part[]): string | null {
  if (parts.length === 0) return null; // no plan at all is allowed
  if (parts.length > 6) return 'Use at most 6 parts.';
  for (let i = 0; i < parts.length; i++) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(parts[i].due_date)) return `Part ${i + 1} needs a date.`;
    if (!Number.isInteger(parts[i].percent) || parts[i].percent < 1 || parts[i].percent > 100) return `Part ${i + 1} must be 1 to 100 percent.`;
    if (i > 0 && parts[i].due_date <= parts[i - 1].due_date) return 'Dates must be in order, one after the other.';
  }
  const total = parts.reduce((n, p) => n + p.percent, 0);
  return total === 100 ? null : `The parts add up to ${total} percent. They must add up to 100.`;
}
/** How much should have been paid by a day: the share of the fee for every part whose date has come. */
export function expectedBy(due: number, parts: Part[], today: string): number {
  const pct = parts.filter((p) => p.due_date <= today).reduce((n, p) => n + p.percent, 0);
  return Math.round((Math.max(due, 0) * Math.min(pct, 100)) / 100);
}
export const overdueBy = (due: number, paid: number, parts: Part[], today: string): number => (parts.length ? Math.max(0, expectedBy(due, parts, today) - paid) : 0);

/** Amount of each part. The last part takes the remainder, so the parts always add up to the exact total. */
export function splitParts(due: number, parts: Part[]): number[] {
  const amounts = parts.map((p) => Math.round((Math.max(due, 0) * p.percent) / 100));
  if (amounts.length) amounts[amounts.length - 1] = Math.max(due, 0) - amounts.slice(0, -1).reduce((a, b) => a + b, 0);
  return amounts;
}

/** Term before this one: term 2 follows 1; term 1 follows term 3 of the year before. */
export function previousTerm(session: string, term: number): { session: string; term: number } {
  if (term > 1) return { session, term: term - 1 };
  const m = /^(\d{4})\/(\d{4})$/.exec(session);
  return { session: m ? `${Number(m[1]) - 1}/${Number(m[2]) - 1}` : session, term: 3 };
}

/** The one term that can be started after this one. Mirrors next_term_after() in the database. Returns null when the session is not written like 2026/2027. */
export function nextTerm(session: string, term: number): { session: string; term: number } | null {
  const m = /^(\d{4})\/(\d{4})$/.exec(session);
  if (!m || Number(m[2]) !== Number(m[1]) + 1 || term < 1 || term > 3) return null;
  return term < 3 ? { session, term: term + 1 } : { session: `${Number(m[1]) + 1}/${Number(m[2]) + 1}`, term: 1 };
}

/** Naira date in Nigeria (yyyy-mm-dd) for a timestamp, so late-evening payments land on the right day. */
export const lagosDay = (iso: string): string => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
/** Confirmed payments recorded on one day, with a total per method. */
export function collectionFor<T extends { amount: number; status: string; method: string; created_at: string }>(pays: T[], day: string): { rows: T[]; total: number; byMethod: Record<string, number> } {
  const rows = pays.filter((p) => p.status === 'confirmed' && lagosDay(p.created_at) === day);
  const byMethod: Record<string, number> = {}; for (const p of rows) byMethod[p.method] = (byMethod[p.method] ?? 0) + p.amount;
  return { rows, total: rows.reduce((n, p) => n + p.amount, 0), byMethod };
}

export function balances(students: { id: string; section: Section | null }[], items: FeeItem[], pays: PayLite[], adjs: Adjustment[] = [], snaps: Pick<Snapshot, 'student_id' | 'gross'>[] = []): Balance[] {
  const issued = new Map(snaps.map((x) => [x.student_id, x.gross]));
  return students.map((s) => {
    // an issued invoice wins over today's fee structure, exactly like student_due() in the database
    const due = adjustedDue(issued.get(s.id) ?? dueFor(items, s.section), adjs.filter((a) => a.student_id === s.id));
    const paid = paidBy(pays, s.id);
    return { id: s.id, due, paid, balance: due - paid };
  });
}

export function totals(rows: Balance[]) {
  const expected = rows.reduce((n, r) => n + r.due, 0);
  const collected = rows.reduce((n, r) => n + Math.min(r.paid, r.due), 0);
  return { expected, collected, outstanding: rows.reduce((n, r) => n + Math.max(r.balance, 0), 0), percent: expected ? Math.round((collected / expected) * 100) : 0 };
}

export const debtorsList = (rows: Balance[]): Balance[] => rows.filter((r) => r.balance > 0).sort((a, b) => b.balance - a.balance);

/** The debtors a bursar is looking for: by pupil name, parent name or parent phone (digits only, so 0803 123 4567 finds 08031234567), and by class. */
export function filterDebtors(list: Balance[], kids: { id: string; full_name: string; class_name: string | null; parents: { full_name: string; phone: string }[] }[], query: string, className: string): Balance[] {
  const q = query.trim().toLowerCase(); const digits = q.replace(/\D/g, '');
  return list.filter((r) => {
    const k = kids.find((x) => x.id === r.id); if (!k) return false;
    if (className && (k.class_name ?? '') !== className) return false;
    if (!q) return true;
    return k.full_name.toLowerCase().includes(q) || k.parents.some((p) => p.full_name.toLowerCase().includes(q) || (digits.length >= 3 && p.phone.replace(/\D/g, '').includes(digits)));
  });
}

/** "25,000", "25000" and "₦25,000" all mean 25000. Decimals, zero and text are rejected. */
export function parseAmount(input: string): number | null {
  const cleaned = input.replace(/[₦,\s]/g, '');
  if (!/^\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n > 0 && n <= 100_000_000 ? n : null;
}

export const receiptNo = (n: number | null): string => (n ? `R-${String(n).padStart(4, '0')}` : 'Not issued');

export const whatsappLink = (phone: string, text: string) => `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;

export const reminderText = (school: string, pupil: string, balance: number) =>
  `Dear Parent, this is a reminder from ${school}. ${pupil} has an outstanding balance of ${formatNaira(balance)} for this term. Thank you.`;

export const receiptText = (school: string, pupil: string, amount: number, no: number | null, balance: number) =>
  `${school}: payment of ${formatNaira(amount)} for ${pupil} received. Receipt ${receiptNo(no)}. Balance: ${formatNaira(Math.max(balance, 0))}. Thank you.`;

const linesKey = (ls: SnapLine[]) => ls.map((l) => `${l.name}|${l.amount}|${l.required}`).sort().join(';');
interface IssueKid { id: string; full_name: string; class_name: string | null; section: Section | null; status?: string }

/** Where this term's invoices stand: how many pupils have one, who has none, and who would now be invoiced differently. Only pupils still in school count. */
export function issueState(kids: IssueKid[], snaps: Snapshot[], items: FeeItem[]) {
  const by = new Map(snaps.map((x) => [x.student_id, x]));
  const active = kids.filter((k) => (k.status ?? 'active') === 'active' && k.section && items.some((i) => i.section === k.section));
  const missing = active.filter((k) => !by.has(k.id));
  const changed = active.filter((k) => {
    const sn = by.get(k.id); if (!sn) return false;
    return sn.class_name !== k.class_name || linesKey(sn.lines) !== linesKey(items.filter((i) => i.section === k.section).map(({ name, amount, required }) => ({ name, amount, required })));
  });
  const latest = snaps.reduce<string | null>((m, x) => (m === null || x.issued_at > m ? x.issued_at : m), null);
  return { issued: active.length - missing.length, total: active.length, missing: missing.length, changed: changed.map((k) => ({ id: k.id, name: k.full_name })), latest };
}

export interface CarryRow { id: string; name: string; className: string | null; left: boolean; invoiced: number; paid: number; unpaid: number; estimated: boolean }
/** Unpaid fees from last term, per pupil. Uses what was issued; with no issued invoice it estimates from the pupil's current section and says so.
 *  Pupils who already have a balance brought forward this term are skipped (counted). Pupils who left stay in, so unpaid fees never vanish. */
export function carryForward(kids: IssueKid[], prevSnaps: Snapshot[], prevItems: FeeItem[], prevAdjs: Adjustment[], prevPays: PayLite[], thisAdjs: Adjustment[]): { rows: CarryRow[]; skipped: number } {
  const by = new Map(prevSnaps.map((x) => [x.student_id, x])); const has = new Set(thisAdjs.filter((a) => a.kind === 'brought_forward').map((a) => a.student_id));
  const rows: CarryRow[] = []; let skipped = 0;
  for (const k of kids) {
    const sn = by.get(k.id); const invoiced = adjustedDue(sn ? sn.gross : dueFor(prevItems, k.section), prevAdjs.filter((a) => a.student_id === k.id));
    const paid = paidBy(prevPays, k.id); const unpaid = Math.max(0, invoiced - paid);
    if (unpaid === 0) continue;
    if (has.has(k.id)) { skipped++; continue; }
    rows.push({ id: k.id, name: k.full_name, className: sn ? sn.class_name : k.class_name, left: (k.status ?? 'active') !== 'active', invoiced, paid, unpaid, estimated: !sn });
  }
  return { rows: rows.sort((a, b) => a.name.localeCompare(b.name)), skipped };
}

const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86400000);

export type PartStatus = 'covered' | 'overdue' | 'coming';
/** Each part of the plan: covered once the running total paid reaches it; overdue when its date has passed and it is not covered. `short` is what is still missing on that part. */
export function partStatuses(due: number, paid: number, parts: Part[], today: string): { status: PartStatus; short: number }[] {
  let pct = 0, prevTarget = 0;
  return parts.map((p) => {
    pct += p.percent; const target = Math.round((Math.max(due, 0) * Math.min(pct, 100)) / 100);
    const out = paid >= target ? { status: 'covered' as const, short: 0 } : { status: p.due_date <= today ? ('overdue' as const) : ('coming' as const), short: target - Math.max(paid, prevTarget) };
    prevTarget = target; return out;
  });
}

export interface PayOption { key: 'now' | 'next' | 'full'; title: string; sub: string; amount: number }
/** The amounts a parent is offered when paying online. "Due now" is what the plan says should already be paid; "next part" brings them up to the following date. */
export function payOptions(due: number, paid: number, parts: Part[], today: string): PayOption[] {
  const balance = due - paid; if (balance <= 0) return [];
  const out: PayOption[] = [];
  if (parts.length) {
    const over = overdueBy(due, paid, parts, today);
    if (over > 0) { const idx = parts.reduce((m, p, i) => (p.due_date <= today ? i : m), 0); out.push({ key: 'now', title: 'What is due now', sub: `Part ${idx + 1} was due on ${shortDate(parts[idx].due_date)}`, amount: Math.min(over, balance) }); }
    const ni = parts.findIndex((p) => p.due_date > today);
    if (ni >= 0) { const amt = expectedBy(due, parts, parts[ni].due_date) - paid; if (amt > 0 && amt < balance && amt > (out[0]?.amount ?? 0)) out.push({ key: 'next', title: 'Up to the next part', sub: `Part ${ni + 1}, due ${shortDate(parts[ni].due_date)}`, amount: amt }); }
  }
  if (!out.some((o) => o.amount === balance)) out.push({ key: 'full', title: 'The full balance', sub: 'Everything left this term', amount: balance });
  return out;
}

export type Audience = 'overdue' | 'soon' | 'all';
export interface ReminderRow { id: string; amount: number; overdue: number; nextDue: string | null; balance: number; kind: 'overdue' | 'soon' | 'whole' }
/** Who to remind and for how much. With no payment plan, "overdue now" means the whole balance. Pupils who left stay in. */
export function reminderRows(rows: Balance[], parts: Part[], today: string, audience: Audience): ReminderRow[] {
  const ni = parts.findIndex((p) => p.due_date > today); const nextDue = ni >= 0 ? parts[ni].due_date : null;
  const out: ReminderRow[] = [];
  for (const r of debtorsList(rows)) {
    const overdue = overdueBy(r.due, r.paid, parts, today); const base = { id: r.id, overdue, nextDue, balance: r.balance };
    if (audience === 'all') out.push({ ...base, amount: r.balance, kind: 'whole' });
    else if (audience === 'overdue') { if (!parts.length) out.push({ ...base, amount: r.balance, kind: 'whole' }); else if (overdue > 0) out.push({ ...base, amount: overdue, kind: 'overdue' }); }
    else if (parts.length && nextDue && daysBetween(today, nextDue) <= 7) { const need = expectedBy(r.due, parts, nextDue) - r.paid; if (need > 0) out.push({ ...base, amount: need, kind: 'soon' }); }
  }
  return out.sort((a, b) => b.amount - a.amount);
}

export function defaultTemplate(audience: Audience, hasPlan: boolean, school: string): string {
  if (audience === 'soon') return `Dear parent, {amount} of {child}'s school fees is due on {date}. Please open Fees in the app to pay on time. Thank you. ${school}`;
  if (audience === 'overdue' && hasPlan) return `Dear parent, {amount} of {child}'s school fees was due and is not yet paid. Please open Fees in the app to pay. Thank you. ${school}`;
  return `Dear parent, {child} has an outstanding balance of {amount} for this term. Please open Fees in the app to pay. Thank you. ${school}`;
}
export const hasPlaceholders = (t: string) => /\{(amount|child|date)\}/.test(t);
/** Fills {amount}, {child} and {date} for one pupil. {date} is the next due date, or empty when there is none. */
export function fillReminder(template: string, v: { amount: number; child: string; date: string | null }): string {
  return template.split('{amount}').join(formatNaira(v.amount)).split('{child}').join(v.child).split('{date}').join(v.date ? shortDate(v.date) : '');
}
