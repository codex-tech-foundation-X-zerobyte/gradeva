import { normalizePhone } from '../lib/identity';

export type Section = 'nursery' | 'primary' | 'jss' | 'ss';
export const SECTIONS: { key: Section; label: string; prefix: string; count: number }[] = [
  { key: 'nursery', label: 'Nursery', prefix: 'Nursery', count: 3 },
  { key: 'primary', label: 'Primary', prefix: 'Primary', count: 6 },
  { key: 'jss', label: 'Junior secondary', prefix: 'JSS', count: 3 },
  { key: 'ss', label: 'Senior secondary', prefix: 'SS', count: 3 },
];

/** Nursery 1-3, Primary 1-6, JSS 1-3, SS 1-3, each repeated for every arm (A, B ...). */
export function buildClasses(sections: Section[], arms: string[]): { name: string; section: Section }[] {
  const cleaned = arms.map((a) => a.trim()).filter(Boolean);
  const out: { name: string; section: Section }[] = [];
  for (const s of SECTIONS.filter((x) => sections.includes(x.key))) {
    for (let n = 1; n <= s.count; n++) {
      if (cleaned.length === 0) out.push({ name: `${s.prefix} ${n}`, section: s.key });
      else for (const arm of cleaned) out.push({ name: `${s.prefix} ${n} ${arm}`, section: s.key });
    }
  }
  return out;
}

export const STANDARD_SUBJECTS: Record<Section, string[]> = {
  nursery: ['Numeracy', 'Literacy', 'Rhymes', 'Social Habits', 'Health Habits'],
  primary: ['Mathematics', 'English Language', 'Basic Science', 'Social Studies', 'Civic Education', 'Agricultural Science', 'Christian Religious Studies', 'Islamic Religious Studies'],
  jss: ['Mathematics', 'English Language', 'Basic Science', 'Basic Technology', 'Business Studies', 'Computer Studies', 'Civic Education', 'Social Studies', 'Agricultural Science', 'Home Economics', 'Cultural and Creative Arts', 'Nigerian Language'],
  ss: ['Mathematics', 'English Language', 'Civic Education', 'Biology', 'Chemistry', 'Physics', 'Economics', 'Government', 'Literature in English', 'Further Mathematics', 'Agricultural Science', 'Commerce', 'Financial Accounting'],
};

export interface Band { grade: string; min: number; remark: string }
export interface Grading { ca: number; exam: number; pass: number; bands: Band[] }

export function validateGrading(g: Grading): string | null {
  if (g.ca < 0 || g.exam < 0 || g.ca + g.exam !== 100) return 'Continuous assessment and exam must add up to 100.';
  if (g.pass < 0 || g.pass > 100) return 'The pass mark must be between 0 and 100.';
  if (g.bands.length === 0) return 'Add at least one grade.';
  for (let i = 1; i < g.bands.length; i++) if (g.bands[i].min >= g.bands[i - 1].min) return 'Grades must go from the highest score down.';
  if (g.bands[g.bands.length - 1].min !== 0) return 'The lowest grade must start from 0.';
  return null;
}

export function gradeFor(total: number, bands: Band[]): Band {
  return bands.find((b) => total >= b.min) ?? bands[bands.length - 1];
}

/** Nigerian bank account numbers (NUBAN) are 10 digits. */
export const isAccountNumber = (s: string) => /^\d{10}$/.test(s.trim());

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '', quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

export interface StudentRow { name: string; className: string; parentName: string; parentPhone: string; admissionNo: string; dob?: string }
export interface CsvProblem { line: number; message: string }

/** Columns: name, class, parent_name, parent_phone, admission_no (optional). A header row is skipped. */
/** Compare class names ignoring capitals, spaces and punctuation: "PRIMARY4", "Primary 4" and "primary-4" are the same class. */
export const classKey = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export type PupilColumns = { name: number; class: number; parentName: number; parentPhone: number; admission: number; dob?: number };
const COLUMN_WORDS: [keyof PupilColumns, RegExp][] = [
  ['dob', /(birth|\bdob\b|\bd\.o\.b)/],
  ['admission', /(admission|\badm\b|reg(istration)?\s*(no|num)|student\s*id|pupil\s*id)/],
  ['parentPhone', /(phone|mobile|\btel\b|whatsapp|contact\s*(no|num))/],
  ['parentName', /(parent|guardian|father|mother|sponsor|next of kin)/],
  ['class', /(class|grade|level|arm)/],
  ['name', /(name|pupil|student|child)/],
];
/** Finds which column is which from a header row, whatever order or wording the school used. Null if it does not look like a header. */
export function mapHeader(cells: string[]): PupilColumns | null {
  const found: Partial<PupilColumns> = {};
  cells.forEach((raw, i) => {
    const h = raw.trim().toLowerCase(); if (!h) return;
    for (const [field, re] of COLUMN_WORDS) if (re.test(h) && found[field] === undefined) { found[field] = i; return; }
  });
  if (found.name === undefined || found.class === undefined || found.parentPhone === undefined) return null;
  return { name: found.name, class: found.class, parentPhone: found.parentPhone, parentName: found.parentName ?? -1, admission: found.admission ?? -1, ...(found.dob !== undefined ? { dob: found.dob } : {}) };
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** A date of birth written the way Nigerian schools write it. Returns yyyy-mm-dd, '' for blank, or null when it cannot be understood (or is in the future or before 1990). Two-digit years are not guessed. */
export function parseDob(text: string, today: Date = new Date()): string | null {
  const t = text.trim(); if (!t) return '';
  let y: number, m: number, d: number; let r: RegExpExecArray | null;
  if ((r = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t))) { y = +r[1]; m = +r[2]; d = +r[3]; }
  else if ((r = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t))) { d = +r[1]; m = +r[2]; y = +r[3]; }
  else if ((r = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})\.?,?[\s-]+(\d{4})$/i.exec(t))) { d = +r[1]; m = MONTHS.indexOf(r[2].slice(0, 3).toLowerCase()) + 1; y = +r[3]; }
  else if (/^\d{5}$/.test(t)) { const dt = new Date(Date.UTC(1899, 11, 30) + Number(t) * 86400000); y = dt.getUTCFullYear(); m = dt.getUTCMonth() + 1; d = dt.getUTCDate(); } // Excel's day number
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (m < 1 || m > 12 || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  if (y < 1990 || dt.getTime() > Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
const POSITIONAL: PupilColumns = { name: 0, class: 1, parentName: 2, parentPhone: 3, admission: 4 };

/** The cells of the first non-empty line, so the screen can offer them as column choices. */
export function firstRowCells(text: string): string[] {
  const line = text.split(/\r?\n/).find((l) => l.trim());
  return line ? splitCsvLine(line).map((c) => c.trim()) : [];
}

/** With columns given by the person, the first row is skipped only if it holds headings. */
export function parseStudentCsv(text: string, classNames: string[], manual?: { columns: PupilColumns; hasHeader: boolean }): { rows: StudentRow[]; problems: CsvProblem[] } {
  const known = new Map(classNames.map((c) => [classKey(c), c]));
  const rows: StudentRow[] = [];
  const problems: CsvProblem[] = [];
  let cols = manual?.columns ?? POSITIONAL; let first = true;
  text.split(/\r?\n/).forEach((raw, idx) => {
    if (!raw.trim()) return;
    const c = splitCsvLine(raw);
    if (first && manual) { first = false; if (manual.hasHeader) return; }
    if (first) {
      first = false;
      const mapped = mapHeader(c);
      if (mapped) { cols = mapped; return; }
      if (/name/i.test(c[0]) && /class/i.test(c[1] ?? '')) return;
    }
    const at = (i: number) => (i >= 0 ? (c[i] ?? '').trim() : '');
    const line = idx + 1;
    const name = at(cols.name); const cls = at(cols.class); const pName = at(cols.parentName); const pPhone = at(cols.parentPhone); const adm = at(cols.admission);
    const dob = parseDob(cols.dob !== undefined ? at(cols.dob) : '');
    const className = known.get(classKey(cls));
    const phone = normalizePhone(pPhone);
    if (!name) problems.push({ line, message: 'Pupil name is missing.' });
    else if (!className) problems.push({ line, message: `Class not found: ${cls || '(empty)'}.` });
    else if (!/^234\d{10}$/.test(phone)) problems.push({ line, message: 'Parent phone number is missing or not valid.' });
    else if (!pName) problems.push({ line, message: 'Parent name is missing.' });
    else if (dob === null) problems.push({ line, message: 'Date of birth not understood. Write it like 14/03/2018.' });
    else rows.push({ name, className, parentName: pName, parentPhone: phone, admissionNo: adm, ...(dob ? { dob } : {}) });
  });
  return { rows, problems };
}

export const STUDENT_TEMPLATE = 'name,class,parent_name,parent_phone,admission_no,date_of_birth\n';

export function admissionNumber(year: number, n: number): string {
  return `ADM/${year}/${String(n).padStart(3, '0')}`;
}
