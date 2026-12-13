import { normalizePhone } from '../lib/identity';
import { parseBankDay } from '../fees/reconcile';

/** Rules for entrance exams that need no database or screen. */
export interface CandidateRow { name: string; parent_name: string; parent_phone: string; date_of_birth?: string; previous_school?: string }
const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

/** The same CSV line splitter the other sheets use, kept here so this file stands alone. */
function splitLine(line: string): string[] {
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  out.push(cur.trim()); return out;
}
export const CANDIDATE_TEMPLATE = 'Name,Parent name,Parent phone,Date of birth,Previous school\nAmaka Eze,Mrs Eze,08030000001,04/03/2015,Kairos Nursery School\nBayo Ade,Mr Ade,08030000002,,\n';
export const MAX_CANDIDATES = 300;

/** Reads a candidate sheet saved as CSV. Headings may be in any order; Date of birth and Previous school are optional. A bad row is named by its row number and skipped. */
export function parseCandidateSheet(csv: string): { rows: CandidateRow[]; problems: string[] } {
  const lines = csv.replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 0) return { rows: [], problems: ['The file is empty.'] };
  const head = splitLine(lines[0]).map(key);
  const at = (names: string[]) => head.findIndex((h) => names.includes(h));
  const c = { name: at(['name', 'fullname', 'childname', 'candidate', 'candidatename', 'pupil']), parent: at(['parentname', 'parent', 'guardian', 'guardianname']), phone: at(['parentphone', 'phone', 'phonenumber', 'parentphonenumber', 'guardianphone']), dob: at(['dateofbirth', 'dob', 'birthdate']), prev: at(['previousschool', 'lastschool', 'formerschool', 'school']) };
  const missing = [['Name', c.name], ['Parent name', c.parent], ['Parent phone', c.phone]].filter(([, i]) => i === -1).map(([n]) => n);
  if (missing.length) return { rows: [], problems: [`The heading row needs these columns: ${missing.join(', ')}. Download the template to see the layout.`] };
  const rows: CandidateRow[] = []; const problems: string[] = []; const seen = new Set<string>();
  for (let i = 1; i < lines.length; i++) {
    const r = splitLine(lines[i]); const n = i + 1; if (r.every((x) => !x)) continue;
    const name = (r[c.name] ?? '').trim(), parent = (r[c.parent] ?? '').trim(), phone = normalizePhone(r[c.phone] ?? '');
    const dobRaw = c.dob >= 0 ? (r[c.dob] ?? '').trim() : ''; const dob = dobRaw ? parseBankDay(dobRaw) : null;
    const bad = name.length < 2 ? 'the name is missing' : name.length > 100 ? 'the name is too long' : parent.length < 2 ? 'the parent name is missing' : !/^234[0-9]{10}$/.test(phone) ? 'the parent phone number is not valid' : dobRaw && !dob ? 'the date of birth is not a date (use day/month/year)' : null;
    if (bad) { problems.push(`Row ${n}: ${bad}.`); continue; }
    const dup = `${name.toLowerCase()}|${phone}`; if (seen.has(dup)) { problems.push(`Row ${n}: ${name} is already in this file.`); continue; } seen.add(dup);
    rows.push({ name, parent_name: parent, parent_phone: phone, ...(dob ? { date_of_birth: dob } : {}), ...(c.prev >= 0 && (r[c.prev] ?? '').trim() ? { previous_school: (r[c.prev] ?? '').trim().slice(0, 120) } : {}) });
  }
  if (rows.length > MAX_CANDIDATES) { problems.push(`Only the first ${MAX_CANDIDATES} candidates were kept. Upload the rest in a second file.`); rows.length = MAX_CANDIDATES; }
  return { rows, problems };
}

/** A suggested number prefix such as "GNPS/ENT/2027" from the school's name and the year. */
export function suggestPrefix(schoolName: string, year: number): string {
  const skip = new Set(['and', 'the', 'of', 'school', 'schools', 'international', 'academy', 'college']);
  const words = schoolName.split(/[^A-Za-z0-9]+/).filter((w) => w && !skip.has(w.toLowerCase()));
  const initials = (words.length ? words : schoolName.split(/\s+/)).map((w) => w[0]).join('').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) || 'SCH';
  return `${initials}/ENT/${year}`;
}
export const validPrefix = (p: string) => /^[A-Za-z0-9/-]{2,30}$/.test(p);

export interface ResultRow { candidate_id: string; application_id: string; name: string; exam_no: string; parent_name: string; parent_phone: string; app_status: string; student_id: string | null; score: number | null; max: number | null; pct: number | null; late: boolean; auto: boolean; sat: boolean }
export type Outcome = 'passed' | 'below' | 'absent';
export const outcome = (r: ResultRow, passMark: number): Outcome => (!r.sat || r.pct === null ? 'absent' : r.pct >= passMark ? 'passed' : 'below');
export const OUTCOME_WORD: Record<Outcome, string> = { passed: 'Passed', below: 'Below the pass mark', absent: 'Did not sit' };

/** Positions with ties sharing a place (1, 2, 2, 4). Those who did not sit get none. Rows must already be ordered best first. */
export function positions(rows: ResultRow[]): (number | null)[] {
  let last: number | null = null; let place = 0;
  return rows.map((r, i) => { if (!r.sat || r.pct === null) return null; if (r.pct !== last) { place = i + 1; last = r.pct; } return place; });
}
export function summarise(rows: ResultRow[], passMark: number) {
  const sat = rows.filter((r) => r.sat && r.pct !== null); const pcts = sat.map((r) => r.pct as number);
  return { candidates: rows.length, sat: sat.length, average: pcts.length ? Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) : null, highest: pcts.length ? Math.round(Math.max(...pcts)) : null, passed: sat.filter((r) => (r.pct as number) >= passMark).length };
}

/** "GF/2027/101" and 3 become 101, 102, 103 with the same width. Returns an error message when there is no number at the end. */
export function admissionNumbers(start: string, count: number): { numbers: string[] } | { error: string } {
  const m = /^(.*?)(\d+)$/.exec(start.trim());
  if (!m) return { error: 'The first admission number must end with a number, for example GF/2027/101.' };
  if (count < 1) return { numbers: [] };
  const width = m[2].length; const first = Number(m[2]);
  if (!Number.isSafeInteger(first + count)) return { error: 'That number is too large.' };
  const numbers = Array.from({ length: count }, (_, i) => m[1] + String(first + i).padStart(width, '0'));
  if (numbers.some((n) => n.length > 40)) return { error: 'Admission numbers can be up to 40 characters.' };
  return { numbers };
}

export const DEFAULT_PASS_TEXT = 'Dear parent, {child} sat the {exam} at {school} and scored {score}%. Congratulations: {child} has passed. We will contact you about the next steps for admission.';
export const DEFAULT_FAIL_TEXT = 'Dear parent, {child} sat the {exam} at {school} and scored {score}%. Unfortunately this is below our pass mark, so we cannot offer a place now. Thank you for choosing {school}.';
export const DEFAULT_ABSENT_TEXT = 'Dear parent, {child} did not sit the {exam} at {school}. Please contact the school office if you would like another date.';
/** Fills {child}, {school}, {exam} and {score}. A placeholder that has no value stays out of the message rather than printing "undefined". */
export function fillMessage(template: string, v: { child: string; school: string; exam: string; score: number | null }): string {
  const map: Record<string, string> = { child: v.child, school: v.school, exam: v.exam, score: v.score === null ? '' : String(Math.round(v.score)) };
  return template.replace(/\{(child|school|exam|score)\}/g, (_, k: string) => map[k]).replace(/\s+/g, ' ').trim();
}
export const templateFor = (o: Outcome, t: { pass: string; fail: string; absent: string }) => (o === 'passed' ? t.pass : o === 'below' ? t.fail : t.absent);

/** The candidate list with PINs as a file the school can keep safely. Only made right after the candidates are added, when the PINs are known. */
export function pinCsv(rows: { exam_no: string; name: string; parent_phone: string; pin: string }[]): string {
  const q = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return ['Exam number,Name,Parent phone,PIN', ...rows.map((r) => [r.exam_no, r.name, r.parent_phone, r.pin].map(q).join(','))].join('\n') + '\n';
}
