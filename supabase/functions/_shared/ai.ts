// Rules for the AI helper. Free of Deno-only code so the same file is tested with Vitest.
export type Feature = 'report_comment' | 'lesson_plan' | 'cbt_questions';
export const FEATURES: Feature[] = ['report_comment', 'lesson_plan', 'cbt_questions'];
/** Who may use each feature. Matches the people who write that thing by hand today. */
export const FEATURE_ROLES: Record<Feature, string[]> = {
  report_comment: ['owner', 'principal', 'teacher'],
  lesson_plan: ['owner', 'principal', 'teacher'],
  cbt_questions: ['owner', 'principal', 'teacher'],
};
export const MAX_OUTPUT_TOKENS: Record<Feature, number> = { report_comment: 300, lesson_plan: 900, cbt_questions: 1500 };
export const PER_MINUTE_LIMIT = 10;
const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** About 3 characters a token for English; a deliberate over-estimate so a school is never charged for more than it holds. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 3);

/** Cost in kobo for a number of tokens at a price in naira per 1,000 tokens (input and output cost the same). Never less than 1 kobo. */
export function costKobo(tokens: number, priceNairaPer1k: number): number {
  if (!(priceNairaPer1k > 0) || !(tokens > 0)) return 0;
  return Math.max(1, Math.ceil((tokens / 1000) * priceNairaPer1k * 100 - 1e-9));
}

export interface Prompt { system: string; user: string; maxTokens: number }
const BASE = 'You help teachers in Nigerian primary and secondary schools. Write plain, direct English a parent can read. Use only the facts given. Do not invent scores, events, illnesses, family details or behaviour. Do not mention that you are an AI.';

/** Checks the request and builds the prompt. Returns an error message for the teacher, or the prompt. */
export function buildPrompt(feature: unknown, input: unknown): { error: string } | { prompt: Prompt; feature: Feature } {
  if (!FEATURES.includes(feature as Feature)) return { error: 'That AI feature does not exist.' };
  const f = feature as Feature; const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  if (f === 'report_comment') {
    const name = clip(i.first_name, 40); const subjects = Array.isArray(i.subjects) ? i.subjects.slice(0, 20) : [];
    const lines = subjects.map((s) => { const x = s as { subject?: unknown; total?: unknown }; const t = Number(x.total); return Number.isFinite(t) && t >= 0 && t <= 100 ? `${clip(x.subject, 40)}: ${Math.round(t)}/100` : ''; }).filter(Boolean);
    if (!name) return { error: 'The pupil needs a first name.' };
    if (lines.length === 0) return { error: 'There are no scores to write about yet. Enter and approve the scores first.' };
    const behaviour = clip(i.behaviour, 200); const by = i.by === 'principal' ? 'the principal' : 'the class teacher';
    return { feature: f, prompt: { system: `${BASE} You write the end of term report card comment.`, maxTokens: MAX_OUTPUT_TOKENS[f],
      user: `Write a report card comment from ${by} for ${name}, in 2 or 3 sentences. Praise real strengths and name one area to improve, using these scores:\n${lines.join('\n')}${behaviour ? `\nBehaviour note from the teacher: ${behaviour}` : ''}\nReturn only the comment.` } };
  }
  if (f === 'lesson_plan') {
    const subject = clip(i.subject, 60), topic = clip(i.topic, 120), cls = clip(i.class_name, 40); const mins = Math.min(120, Math.max(10, Math.round(Number(i.minutes) || 40)));
    if (!subject || !topic || !cls) return { error: 'Give the class, the subject and the topic.' };
    return { feature: f, prompt: { system: `${BASE} You draft lesson plans using what a small Nigerian school has: a board, chalk, textbooks and things from the pupils' surroundings.`, maxTokens: MAX_OUTPUT_TOKENS[f],
      user: `Draft a ${mins}-minute lesson plan for ${cls}, subject ${subject}, topic: ${topic}. Use these headings: Objectives, Materials, Introduction, Steps, Assessment, Homework. Keep each to a few lines.` } };
  }
  const subject = clip(i.subject, 60), topic = clip(i.topic, 120), cls = clip(i.class_name, 40); const count = Number(i.count);
  if (!subject || !topic || !cls) return { error: 'Give the class, the subject and the topic.' };
  if (!Number.isInteger(count) || count < 1 || count > 15) return { error: 'Ask for between 1 and 15 questions.' };
  return { feature: f, prompt: { system: `${BASE} You write multiple choice test questions with exactly one correct answer.`, maxTokens: MAX_OUTPUT_TOKENS[f],
    user: `Write ${count} multiple choice questions for ${cls}, subject ${subject}, topic: ${topic}. Each has 4 options. Return ONLY a JSON array, no other text, like [{"q":"...","options":["A","B","C","D"],"answer":0}] where answer is the index (0 to 3) of the correct option.` } };
}

export interface Question { q: string; options: string[]; answer: number }
/** Reads the JSON the model returned for test questions. Drops any question that is not well formed rather than trusting it. */
export function parseQuestions(text: string): Question[] {
  const m = /\[[\s\S]*\]/.exec(text); if (!m) return [];
  let raw: unknown; try { raw = JSON.parse(m[0]); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => {
    const o = x as { q?: unknown; options?: unknown; answer?: unknown };
    if (typeof o.q !== 'string' || !o.q.trim() || !Array.isArray(o.options) || o.options.length !== 4 || !o.options.every((v) => typeof v === 'string' && v.trim())) return [];
    if (!Number.isInteger(o.answer) || (o.answer as number) < 0 || (o.answer as number) > 3) return [];
    if (new Set((o.options as string[]).map((v) => v.trim().toLowerCase())).size !== 4) return [];
    return [{ q: o.q.trim(), options: (o.options as string[]).map((v) => v.trim()), answer: o.answer as number }];
  });
}

export interface PlanParts { objectives: string; materials: string; activities: string; assessment: string }
/** Splits a drafted lesson plan under its headings into the four boxes of the lesson plan form. Anything before the first heading is dropped. Each box is cut to 2000 characters, the form's limit. */
export function splitPlan(text: string): PlanParts {
  const bucket: Record<string, string[]> = { objectives: [], materials: [], introduction: [], steps: [], assessment: [], homework: [] };
  let cur: string | null = null;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.replace(/\*\*/g, '').replace(/^\s*#+\s*/, '');
    const m = /^\s*(objectives?|materials?|introduction|steps?|assessment|homework)\s*:?\s*(.*)$/i.exec(line);
    if (m) { const k = m[1].toLowerCase().replace(/s$/, ''); cur = k === 'objective' ? 'objectives' : k === 'material' ? 'materials' : k === 'step' ? 'steps' : k; if (m[2].trim()) bucket[cur].push(m[2].trim()); continue; }
    if (cur && line.trim()) bucket[cur].push(line.trim());
  }
  const j = (...k: string[]) => k.flatMap((x) => (bucket[x].length ? [bucket[x].join('\n')] : [])).join('\n').slice(0, 2000);
  return { objectives: j('objectives'), materials: j('materials'), activities: [bucket.introduction.length ? `Introduction: ${bucket.introduction.join(' ')}` : '', bucket.steps.length ? bucket.steps.join('\n') : '', bucket.homework.length ? `Homework: ${bucket.homework.join(' ')}` : ''].filter(Boolean).join('\n').slice(0, 2000), assessment: j('assessment') };
}
