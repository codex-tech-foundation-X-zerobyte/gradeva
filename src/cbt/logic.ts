/** Rules for CBT that need no database or screen, so they can be tested alone. */
export interface Q { id?: string; position?: number; body: string; options: string[]; answer: number; marks: number }

/** Splits one CSV line, keeping commas inside quotes. */
function splitLine(line: string): string[] {
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  out.push(cur.trim()); return out;
}
const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
export const TEMPLATE = 'Question,A,B,C,D,Answer,Marks\n"What is 2 + 2?",3,4,5,6,B,1\n"Which of these is a prime number?",15,21,17,27,C,1\n';
export const MAX_QUESTIONS = 100;

export interface Imported { questions: Q[]; problems: string[] }
/** Reads questions from an Excel or CSV sheet saved as CSV. Headings may be in any order. Answer is A to D or 1 to 4. Marks default to 1. A bad row is reported with its row number and skipped; good rows still come in. */
export function parseQuestionSheet(csv: string): Imported {
  const lines = csv.replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length === 0) return { questions: [], problems: ['The file is empty.'] };
  const head = splitLine(lines[0]).map(key);
  const at = (names: string[]) => head.findIndex((h) => names.includes(h));
  const c = { q: at(['question', 'questions', 'q']), a: at(['a', 'optiona', 'option1']), b: at(['b', 'optionb', 'option2']), c: at(['c', 'optionc', 'option3']), d: at(['d', 'optiond', 'option4']), ans: at(['answer', 'correct', 'correctanswer', 'key']), marks: at(['marks', 'mark', 'score', 'points']) };
  const missing = [['Question', c.q], ['A', c.a], ['B', c.b], ['C', c.c], ['D', c.d], ['Answer', c.ans]].filter(([, i]) => i === -1).map(([n]) => n);
  if (missing.length) return { questions: [], problems: [`The heading row needs these columns: ${missing.join(', ')}. Download the template to see the layout.`] };
  const questions: Q[] = []; const problems: string[] = [];
  for (let i = 1; i < lines.length; i++) {
    const r = splitLine(lines[i]); const row = i + 1;
    if (r.every((x) => !x)) continue;
    const body = (r[c.q] ?? '').trim(); const options = [r[c.a], r[c.b], r[c.c], r[c.d]].map((x) => (x ?? '').trim());
    const raw = (r[c.ans] ?? '').trim().toUpperCase(); const answer = 'ABCD'.indexOf(raw) >= 0 && raw.length === 1 ? 'ABCD'.indexOf(raw) : /^[1-4]$/.test(raw) ? Number(raw) - 1 : -1;
    const marks = c.marks >= 0 && (r[c.marks] ?? '').trim() ? Number(r[c.marks]) : 1;
    const bad = body.length < 3 ? 'the question is empty or too short' : body.length > 500 ? 'the question is over 500 characters' : options.some((o) => !o) ? 'an option is empty'
      : new Set(options.map((o) => o.toLowerCase())).size < 4 ? 'two options are the same' : answer < 0 ? 'the Answer must be A, B, C or D' : !Number.isInteger(marks) || marks < 1 || marks > 10 ? 'Marks must be a whole number from 1 to 10' : null;
    if (bad) problems.push(`Row ${row}: ${bad}.`); else questions.push({ body, options, answer, marks });
  }
  if (questions.length > MAX_QUESTIONS) { problems.push(`Only the first ${MAX_QUESTIONS} questions were kept.`); questions.length = MAX_QUESTIONS; }
  return { questions, problems };
}

/** One question typed by hand. Returns a message, or null when it is fine. */
export function checkQuestion(q: Q): string | null {
  if (q.body.trim().length < 3) return 'Write the question.';
  if (q.body.length > 500) return 'The question is over 500 characters.';
  if (q.options.length !== 4 || q.options.some((o) => !o.trim())) return 'Fill in all four options.';
  if (new Set(q.options.map((o) => o.trim().toLowerCase())).size < 4) return 'Two options are the same.';
  if (!(q.answer >= 0 && q.answer <= 3)) return 'Choose the correct answer.';
  if (!Number.isInteger(q.marks) || q.marks < 1 || q.marks > 10) return 'Marks must be from 1 to 10.';
  return null;
}

/** A small fixed-seed random number generator, so a pupil's order is the same after a refresh or a reconnect. */
function rng(seed: string): () => number {
  let h = 1779033703 ^ seed.length; for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
function shuffled<T>(items: T[], r: () => number): T[] { const a = [...items]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
export interface ShownQ { id: string; body: string; marks: number; options: { text: string; index: number }[] }
/** The order one pupil sees. Questions and options are mixed from the pupil's seed. The index of each option is its place on the SERVER, which is what is sent back as the answer. */
export function arrange(qs: { id: string; position: number; body: string; options: string[]; marks: number }[], seed: string, shuffle: boolean): ShownQ[] {
  const base = [...qs].sort((a, b) => a.position - b.position); const r = rng(seed);
  return (shuffle ? shuffled(base, r) : base).map((q) => ({ id: q.id, body: q.body, marks: q.marks, options: (shuffle ? shuffled(q.options.map((text, index) => ({ text, index })), r) : q.options.map((text, index) => ({ text, index }))) }));
}

export const mmss = (s: number) => { const t = Math.max(0, Math.floor(s)); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
export const answeredCount = (a: Record<string, number>, ids: string[]) => ids.filter((id) => Number.isInteger(a[id]) && a[id] >= 0 && a[id] <= 3).length;

export interface ResultRow { id: string; name: string; score: number | null; max: number | null; late: boolean; auto: boolean }
export interface QStat { position: number; body: string; correct: number; sat: number }
/** Average and highest as whole percentages of the marks available, and the hardest question (lowest share correct; first one on a tie). */
export function summarise(rows: ResultRow[], qs: QStat[]) {
  const pct = rows.filter((r) => r.max && r.score !== null).map((r) => ((r.score as number) / (r.max as number)) * 100);
  const hardest = [...qs].filter((q) => q.sat > 0).sort((a, b) => a.correct / a.sat - b.correct / b.sat || a.position - b.position)[0] ?? null;
  return { sat: rows.length, average: pct.length ? Math.round(pct.reduce((a, b) => a + b, 0) / pct.length) : null, highest: pct.length ? Math.round(Math.max(...pct)) : null, hardest };
}

/** What a pupil's computer keeps so work survives a dropped connection, a refresh or a restart. */
export interface Saved { answers: Record<string, number>; dirty: boolean; submit: boolean }
export const storeKey = (examId: string, userKey: string) => `gradeva-cbt:${examId}:${userKey}`;
export function readSaved(raw: string | null): Saved {
  try { const v = JSON.parse(raw ?? ''); const a: Record<string, number> = {}; for (const [k, x] of Object.entries(v?.answers ?? {})) if (Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 3) a[k] = x as number; return { answers: a, dirty: v?.dirty === true, submit: v?.submit === true }; }
  catch { return { answers: {}, dirty: false, submit: false }; }
}
/** The server's answers and what this computer holds are joined. A choice made on this computer wins, because it is newer. */
export const mergeAnswers = (server: Record<string, number>, local: Record<string, number>) => ({ ...server, ...local });
