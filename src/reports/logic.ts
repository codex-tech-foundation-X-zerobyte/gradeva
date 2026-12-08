import { ADJ_LABEL, type Adjustment, type Balance, collectionFor, debtorsList, receiptNo, totals } from '../fees/logic';
import { summarise, type Mark } from '../attendance/logic';
import { canonSubject, decidePromotion, groupStatus, STATUS_LABEL as SCORE_STATUS, type Decision, type PromotionRule } from '../results/logic';
import { formatNaira } from '../lib/format';
import { STATUS_LABEL, type StudentRowData, parentsOf } from '../people/logic';

export type Cell = string | number;
export interface Report { title: string; head: string[]; rows: Cell[][]; foot?: Cell[] }

/** Who may open each report. This mirrors what the database lets each role read, so no one gets a report that comes back empty. */
const MONEY = ['owner', 'bursar'], PEOPLE = ['owner', 'principal', 'registrar', 'bursar'], OFFICE = ['owner', 'principal', 'registrar'];
export interface ReportItem { id: ReportId; label: string; roles: string[]; classFilter?: boolean; dayFilter?: boolean; rangeFilter?: boolean; ruleFilter?: boolean; passFilter?: boolean }
export const REPORT_GROUPS: { group: string; items: ReportItem[] }[] = [
  { group: 'Money', items: [
    { id: 'collection', label: 'Daily collection', roles: MONEY, dayFilter: true },
    { id: 'debtors', label: 'Debtors', roles: MONEY, classFilter: true },
    { id: 'balances', label: 'Fee balances by class', roles: MONEY },
    { id: 'discounts', label: 'Discounts and scholarships', roles: MONEY },
  ] },
  { group: 'Pupils and staff', items: [
    { id: 'pupils', label: 'Pupil list by class', roles: PEOPLE, classFilter: true },
    { id: 'left', label: 'Pupils who have left', roles: PEOPLE },
    { id: 'staff', label: 'Staff list', roles: ['owner', 'principal'] },
    { id: 'applications', label: 'Admissions waiting', roles: OFFICE },
  ] },
  { group: 'Academics', items: [
    { id: 'missing', label: 'Scores not yet entered', roles: ['owner', 'principal'] },
    { id: 'subjects', label: 'Subject analysis', roles: ['owner', 'principal'], passFilter: true },
    { id: 'promotion', label: 'Promotion list', roles: ['owner', 'principal'], classFilter: true, ruleFilter: true },
    { id: 'attendance', label: 'Attendance summary by class', roles: OFFICE, rangeFilter: true },
  ] },
];
export type ReportId = 'subjects' | 'missing' | 'promotion' | 'collection' | 'debtors' | 'balances' | 'discounts' | 'pupils' | 'left' | 'staff' | 'applications' | 'attendance';

const byClassThenName = (a: StudentRowData, b: StudentRowData) => (a.classes?.name ?? '~').localeCompare(b.classes?.name ?? '~') || a.full_name.localeCompare(b.full_name);

export function pupilList(students: StudentRowData[], className = ''): Report {
  const rows = students.filter((s) => (s.status ?? 'active') === 'active' && (!className || s.classes?.name === className)).sort(byClassThenName);
  return { title: className ? `Pupils in ${className}` : 'All pupils in school', head: ['No.', 'Class', 'Admission no.', 'Pupil'], rows: rows.map((s, i) => [i + 1, s.classes?.name ?? 'No class', s.admission_no, s.full_name]), foot: ['', '', 'Total', rows.length] };
}

/** Pupils who graduated, withdrew or transferred. They stay on record so unpaid fees never vanish. */
export function leftPupils(students: StudentRowData[]): Report {
  const rows = students.filter((s) => (s.status ?? 'active') !== 'active').sort((a, b) => a.full_name.localeCompare(b.full_name));
  return { title: 'Pupils who have left', head: ['No.', 'Admission no.', 'Pupil', 'Status', 'Parent phone'], rows: rows.map((s, i) => [i + 1, s.admission_no, s.full_name, STATUS_LABEL[s.status ?? 'active'], parentsOf(s)[0]?.phone ?? '']), foot: ['', '', 'Total', rows.length, ''] };
}

export function staffList(members: { full_name: string | null; role: string; active: boolean }[], roleLabel: (r: string) => string): Report {
  const rows = [...members].sort((a, b) => (a.full_name ?? '').localeCompare(b.full_name ?? ''));
  return { title: 'Staff list', head: ['No.', 'Name', 'Role', 'Status'], rows: rows.map((m, i) => [i + 1, m.full_name ?? 'Unnamed', roleLabel(m.role), m.active ? 'Active' : 'Disabled']) };
}

export function debtors(kids: { id: string; full_name: string; class_name: string | null; parents: { phone: string }[] }[], rows: Balance[], className = ''): Report {
  const list = debtorsList(rows).map((r) => ({ r, k: kids.find((k) => k.id === r.id)! })).filter((x) => x.k && (!className || x.k.class_name === className));
  return { title: className ? `Debtors in ${className}` : 'Debtors', head: ['No.', 'Pupil', 'Class', 'Owes', 'Parent phone'], rows: list.map((x, i) => [i + 1, x.k.full_name, x.k.class_name ?? '-', formatNaira(x.r.balance), x.k.parents[0]?.phone ?? 'No phone']), foot: ['', '', 'Total', formatNaira(list.reduce((n, x) => n + x.r.balance, 0)), ''] };
}

export function balancesByClass(kids: { id: string; class_name: string | null }[], rows: Balance[]): Report {
  const names = [...new Set(kids.map((k) => k.class_name ?? 'No class'))].sort();
  const out = names.map((n) => { const ids = new Set(kids.filter((k) => (k.class_name ?? 'No class') === n).map((k) => k.id)); const t = totals(rows.filter((r) => ids.has(r.id))); return [n, ids.size, formatNaira(t.expected), formatNaira(t.collected), formatNaira(t.outstanding)] as Cell[]; });
  const all = totals(rows);
  return { title: 'Fee balances by class (current term)', head: ['Class', 'Pupils', 'Expected', 'Collected', 'Outstanding'], rows: out, foot: ['Whole school', kids.length, formatNaira(all.expected), formatNaira(all.collected), formatNaira(all.outstanding)] };
}

export function discountsReport(adjs: Adjustment[], nameOf: (id: string) => string): Report {
  const rows = adjs.map((a) => [nameOf(a.student_id), ADJ_LABEL[a.kind], a.kind === 'discount_percent' ? `${a.value}%` : formatNaira(a.value), a.reason] as Cell[]);
  return { title: 'Discounts, scholarships and balances brought forward (current term)', head: ['Pupil', 'Kind', 'Value', 'Reason'], rows };
}

export function collectionReport<T extends { amount: number; status: string; method: string; created_at: string; receipt_no: number | null; student_id: string }>(pays: T[], day: string, nameOf: (id: string) => string, methodLabel: (m: string) => string): Report {
  const r = collectionFor(pays, day);
  return { title: `Money received on ${day}`, head: ['Receipt', 'Pupil', 'Method', 'Amount'], rows: r.rows.map((p) => [receiptNo(p.receipt_no), nameOf(p.student_id), methodLabel(p.method), formatNaira(p.amount)]), foot: ['', '', 'Total', formatNaira(r.total)] };
}

export function applicationsReport(apps: { child_name: string; class_wanted: string; parent_name: string; parent_phone: string; status: string; created_at: string }[]): Report {
  const label: Record<string, string> = { new: 'New', waitlist: 'Waiting list' };
  const rows = apps.filter((a) => a.status === 'new' || a.status === 'waitlist').sort((a, b) => a.created_at.localeCompare(b.created_at));
  return { title: 'Admissions waiting for a decision', head: ['No.', 'Child', 'Class wanted', 'Parent', 'Phone', 'Status'], rows: rows.map((a, i) => [i + 1, a.child_name, a.class_wanted, a.parent_name, a.parent_phone, label[a.status]]) };
}

/** One line per class: marks in the date range. Late counts as attended, as everywhere else in Gradeva. */
export function attendanceByClass(marks: { class_id: string; status: Mark }[], className: (id: string) => string, from: string, to: string): Report {
  const ids = [...new Set(marks.map((m) => m.class_id))];
  const rows = ids.map((id) => { const s = summarise(marks.filter((m) => m.class_id === id).map((m) => m.status)); return { n: className(id), s }; }).sort((a, b) => a.n.localeCompare(b.n));
  const all = summarise(marks.map((m) => m.status));
  const line = (n: string, s: ReturnType<typeof summarise>): Cell[] => [n, s.present, s.late, s.absent, s.percent === null ? '-' : `${s.percent}%`];
  return { title: `Attendance from ${from} to ${to}`, head: ['Class', 'Present', 'Late', 'Absent', 'Attendance'], rows: rows.map((r) => line(r.n, r.s)), foot: marks.length ? line('Whole school', all) : undefined };
}

/** The groups and reports one role may open. Empty groups are left out. */
export const reportsFor = (role: string) => REPORT_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(role)) })).filter((g) => g.items.length > 0);

const DECISION_WORD: Record<Decision, string> = { promote: 'Promote', repeat: 'Repeat', review: 'Principal decides' };
/** The promotion list: the same rule as the Promotion page, on approved scores only, for pupils still in school. A pupil with no approved scores goes to the principal. */
export function promotionList(students: StudentRowData[], approved: { student_id: string; subject: string; ca: number; exam: number }[], rule: PromotionRule, className = ''): Report {
  const pupils = students.filter((s) => (s.status ?? 'active') === 'active' && s.classes && (!className || s.classes.name === className)).sort(byClassThenName);
  const rows = pupils.map((p) => ({ p, ...decidePromotion(rule, approved.filter((x) => x.student_id === p.id).map((x) => ({ subject: x.subject, total: x.ca + x.exam }))) }));
  const n = (d: Decision) => rows.filter((r) => r.decision === d).length;
  return { title: `Promotion list${className ? `: ${className}` : ''} (pass mark ${rule.passMark}${rule.mustPass.length ? ', must also pass English and Maths' : ''})`, head: ['No.', 'Class', 'Pupil', 'Average', 'Result'],
    rows: rows.map((r, i) => [i + 1, r.p.classes?.name ?? '', r.p.full_name, r.average, DECISION_WORD[r.decision]]),
    foot: ['', '', `Promote ${n('promote')} · Repeat ${n('repeat')} · Principal decides ${n('review')}`, '', ''] };
}

/** Every class and subject where some pupils have no score yet, with the status of what is in and the teacher who should enter it. */
export function scoresMissing(students: StudentRowData[], scores: { student_id: string; class_id: string; subject: string; status: string }[], classes: { id: string; name: string; section: string }[],
  subjects: { section: string; name: string }[], assignments: { class_id: string; subject: string | null; user_id: string }[], staffName: (id: string) => string): Report {
  const out: Cell[][] = [];
  for (const c of [...classes].sort((a, b) => a.name.localeCompare(b.name))) {
    const pupils = students.filter((s) => (s.status ?? 'active') === 'active' && s.class_id === c.id).map((s) => s.id);
    if (!pupils.length) continue;
    for (const sub of subjects.filter((x) => x.section === c.section).sort((a, b) => a.name.localeCompare(b.name))) {
      const mine = scores.filter((x) => x.class_id === c.id && canonSubject(x.subject) === canonSubject(sub.name) && pupils.includes(x.student_id));
      const entered = new Set(mine.map((x) => x.student_id)).size; const missing = pupils.length - entered;
      if (missing <= 0) continue;
      const teachers = [...new Set(assignments.filter((a) => a.class_id === c.id && (a.subject === null || canonSubject(a.subject) === canonSubject(sub.name))).map((a) => staffName(a.user_id)))];
      out.push([c.name, sub.name, `${missing} of ${pupils.length}`, SCORE_STATUS[groupStatus(mine.map((x) => x.status), pupils.length)], teachers.length ? teachers.join(', ') : 'No teacher assigned']);
    }
  }
  return { title: 'Scores not yet entered', head: ['Class', 'Subject', 'Pupils without a score', 'Status', 'Teacher'], rows: out };
}

/** For each subject: how many pupils, the average total, the pass rate, and the strongest and weakest class (by average). Approved scores only, pupils still in school only. A class needs at least one pupil with a score to be ranked. */
export function subjectAnalysis(students: StudentRowData[], approved: { student_id: string; class_id: string; subject: string; ca: number; exam: number }[], classes: { id: string; name: string }[], passMark: number): Report {
  const active = new Set(students.filter((s) => (s.status ?? 'active') === 'active').map((s) => s.id));
  const bySubject = new Map<string, { name: string; rows: { class_id: string; total: number }[] }>();
  for (const x of approved) {
    if (!active.has(x.student_id)) continue;
    const key = canonSubject(x.subject); const e = bySubject.get(key) ?? { name: x.subject.trim(), rows: [] };
    e.rows.push({ class_id: x.class_id, total: x.ca + x.exam }); bySubject.set(key, e);
  }
  const avg = (n: number[]) => Math.round((n.reduce((a, b) => a + b, 0) / n.length) * 10) / 10;
  const cname = (id: string) => classes.find((c) => c.id === id)?.name ?? 'Unknown class';
  const rows: Cell[][] = [...bySubject.values()].sort((a, b) => a.name.localeCompare(b.name)).map((e) => {
    const per = [...new Set(e.rows.map((r) => r.class_id))].map((id) => ({ id, avg: avg(e.rows.filter((r) => r.class_id === id).map((r) => r.total)) })).sort((a, b) => b.avg - a.avg || cname(a.id).localeCompare(cname(b.id)));
    const passed = e.rows.filter((r) => r.total >= passMark).length;
    const one = per.length === 1;
    return [e.name, e.rows.length, avg(e.rows.map((r) => r.total)), `${Math.round((passed / e.rows.length) * 100)}%`, `${cname(per[0].id)} (${per[0].avg})`, one ? 'Only one class' : `${cname(per[per.length - 1].id)} (${per[per.length - 1].avg})`];
  });
  return { title: `Subject analysis (pass mark ${passMark}, approved scores)`, head: ['Subject', 'Scores', 'Average', 'Pass rate', 'Strongest class', 'Weakest class'], rows };
}
