import { expect, it } from 'vitest';
import { buildPrompt, costKobo, estimateTokens, FEATURES, FEATURE_ROLES, MAX_OUTPUT_TOKENS, parseQuestions } from '../../supabase/functions/_shared/ai';

it('cost: price per 1,000 tokens in naira becomes whole kobo, rounded up, never free once a price is set', () => {
  expect(costKobo(1000, 2.5)).toBe(250); expect(costKobo(1500, 2.5)).toBe(375); expect(costKobo(1, 2.5)).toBe(1); expect(costKobo(333, 0.1)).toBe(4);
  expect(costKobo(1000, 0)).toBe(0); expect(costKobo(0, 5)).toBe(0); expect(costKobo(-5, 5)).toBe(0); expect(costKobo(1000, 0.3)).toBe(30); // no floating point drift upward
});
it('estimate leans high so a school is never charged for more than it holds', () => { expect(estimateTokens('a'.repeat(300))).toBe(100); expect(estimateTokens('')).toBe(0); });

it('report comment: uses the first name and score bands only, never anything else about the child', () => {
  const r = buildPrompt('report_comment', { first_name: 'Amaka', admission_no: 'A-001', parent_phone: '0803', subjects: [{ subject: 'English', total: 78 }, { subject: 'Maths', total: 41.4 }], behaviour: 'Helpful in class', by: 'principal' });
  expect('prompt' in r).toBe(true); if (!('prompt' in r)) return;
  expect(r.prompt.user).toContain('Amaka'); expect(r.prompt.user).toContain('English: strong'); expect(r.prompt.user).toContain('Maths: below average'); expect(r.prompt.user).not.toContain('78'); expect(r.prompt.user).not.toContain('/100'); expect(r.prompt.user).toContain('the principal'); expect(r.prompt.user).toContain('Helpful in class');
  expect(r.prompt.user).not.toContain('A-001'); expect(r.prompt.user).not.toContain('0803'); expect(r.prompt.system).toMatch(/Do not invent/); expect(r.prompt.maxTokens).toBeLessThanOrEqual(MAX_OUTPUT_TOKENS.report_comment); expect(r.prompt.maxTokens).toBeGreaterThan(0);
});
it('report comment: refuses with a plain message when there is no name or no real score', () => {
  expect(buildPrompt('report_comment', { first_name: '', subjects: [{ subject: 'English', total: 50 }] })).toMatchObject({ error: expect.stringMatching(/first name/) });
  expect(buildPrompt('report_comment', { first_name: 'A', subjects: [] })).toMatchObject({ error: expect.stringMatching(/scores/) });
  expect(buildPrompt('report_comment', { first_name: 'A', subjects: [{ subject: 'English', total: 250 }, { subject: 'X', total: 'abc' }] })).toMatchObject({ error: expect.stringMatching(/scores/) }); // out of range scores are dropped, not sent
  expect(buildPrompt('report_comment', null)).toMatchObject({ error: expect.any(String) });
});
it('long text is cut, and extra subjects beyond 20 are ignored', () => {
  const r = buildPrompt('report_comment', { first_name: 'B'.repeat(500), behaviour: 'x'.repeat(5000), subjects: Array.from({ length: 40 }, (_, i) => ({ subject: 'S' + i, total: 50 })) });
  if (!('prompt' in r)) throw new Error('should build'); expect(r.prompt.user.length).toBeLessThan(1800); expect(r.prompt.user).not.toContain('S25');
});
it('lesson plan: needs class, subject and topic; minutes are kept between 10 and 120', () => {
  expect(buildPrompt('lesson_plan', { subject: 'English' })).toMatchObject({ error: expect.stringMatching(/class, the subject and the topic/) });
  const r = buildPrompt('lesson_plan', { class_name: 'Primary 4', subject: 'English', topic: 'Nouns', minutes: 500 }); if (!('prompt' in r)) throw new Error('x');
  expect(r.prompt.user).toContain('120-minute'); expect(r.prompt.user).toContain('Primary 4'); expect(r.prompt.user).toContain('Nouns');
});
it('test questions: 1 to 15 only, and the prompt asks for JSON', () => {
  const ok = { class_name: 'JSS 1', subject: 'Basic Science', topic: 'Living things' };
  expect(buildPrompt('cbt_questions', { ...ok, count: 0 })).toMatchObject({ error: expect.stringMatching(/between 1 and 15/) }); expect(buildPrompt('cbt_questions', { ...ok, count: 16 })).toMatchObject({ error: expect.any(String) }); expect(buildPrompt('cbt_questions', { ...ok, count: 2.5 })).toMatchObject({ error: expect.any(String) });
  const r = buildPrompt('cbt_questions', { ...ok, count: 5 }); if (!('prompt' in r)) throw new Error('x'); expect(r.prompt.user).toMatch(/ONLY a JSON array/);
});
it('an unknown feature is refused, and every feature has roles and a token cap', () => {
  expect(buildPrompt('write_my_essay', {})).toMatchObject({ error: expect.any(String) });
  FEATURES.forEach((f) => { expect(FEATURE_ROLES[f]).not.toContain('parent'); expect(FEATURE_ROLES[f]).not.toContain('bursar'); expect(MAX_OUTPUT_TOKENS[f]).toBeGreaterThan(0); });
});
it('parsing model output for tests: keeps good questions, drops bad ones, survives text around the JSON and garbage', () => {
  const good = { q: 'What is 2+2?', options: ['3', '4', '5', '6'], answer: 1 };
  const out = parseQuestions('Here you go:\n```json\n' + JSON.stringify([good, { q: 'Bad', options: ['a', 'b'], answer: 0 }, { ...good, answer: 4 }, { ...good, options: ['x', 'x', 'y', 'z'] }, { q: '', options: ['a', 'b', 'c', 'd'], answer: 0 }, { ...good, answer: '1' }]) + '\n```');
  expect(out).toEqual([good]); expect(parseQuestions('no json')).toEqual([]); expect(parseQuestions('[not json]')).toEqual([]); expect(parseQuestions('{"q":1}')).toEqual([]);
});

import { splitPlan } from '../../supabase/functions/_shared/ai';
it('splitPlan: puts a drafted plan under the four boxes, handles bold headings, ignores talk before the first heading, and cuts to 2000', () => {
  const p = splitPlan('Sure! Here is a plan.\n**Objectives**\n- Learn A\n**Materials:** chalk\n## Introduction\nAsk questions\n**Steps**\n1. One\n2. Two\n**Assessment**: Quiz\n**Homework:** Read');
  expect(p.objectives).toBe('- Learn A'); expect(p.materials).toBe('chalk'); expect(p.activities).toBe('Introduction: Ask questions\n1. One\n2. Two\nHomework: Read'); expect(p.assessment).toBe('Quiz');
  expect(splitPlan('nothing useful')).toEqual({ objectives: '', materials: '', activities: '', assessment: '' }); expect(splitPlan('Objectives\n' + 'x'.repeat(5000)).objectives).toHaveLength(2000);
});

import { cacheKeyMaterial, parseComments, routeOrder, scoreBand, MODEL_FALLBACK, MODEL_GROQ, MODEL_PRIMARY } from '../../supabase/functions/_shared/ai';
it('score bands hide raw scores', () => {
  expect(scoreBand(90)).toBe('strong'); expect(scoreBand(60)).toBe('good'); expect(scoreBand(50)).toBe('average');
  expect(scoreBand(40)).toBe('below average'); expect(scoreBand(12)).toBe('needs support');
});
it('batched comments: 20 pupils one prompt, tone and voice carried, 21 refused', () => {
  const pupils = Array.from({ length: 20 }, (_, i) => ({ first_name: 'P' + i, subjects: [{ subject: 'Maths', total: 80 }] }));
  const r = buildPrompt('report_comment', { pupils, by: 'teacher', tone: 'firm' });
  if (!('prompt' in r)) throw new Error('x');
  expect(r.prompt.json).toBe(true); expect(r.prompt.user).toContain('Pupil 19: P19'); expect(r.prompt.user).toMatch(/encouraging but firm/);
  expect(buildPrompt('report_comment', { pupils: [...pupils, pupils[0]] })).toMatchObject({ error: expect.stringMatching(/at most 20/) });
  expect(buildPrompt('report_comment', { pupils: [{ first_name: 'A', subjects: [] }] })).toMatchObject({ error: expect.stringMatching(/scores/) });
});
it('parseComments keeps good items, drops malformed, duplicate and out-of-range refs, strips markup', () => {
  const out = parseComments(JSON.stringify([
    { ref: 1, comment: '<b>Good</b> work this term, keep reading at home.' },
    { ref: 1, comment: 'Duplicate ref should be dropped here.' },
    { ref: 9, comment: 'Out of range ref should be dropped.' },
    { ref: 0, comment: 'short' },
    { ref: 'x', comment: 'Bad ref should be dropped here.' },
  ]), 3);
  expect(out).toEqual([{ ref: 1, comment: 'Good work this term, keep reading at home.' }]);
  expect(parseComments('garbage', 3)).toEqual([]);
});
it('routing: Flash-Lite first, Gemma first for CBT past 70% and for non-comments past 95%, Groq only when present', () => {
  expect(routeOrder('report_comment', 0, false)).toEqual([MODEL_PRIMARY, MODEL_FALLBACK]);
  expect(routeOrder('cbt_questions', 400, false)).toEqual([MODEL_FALLBACK, MODEL_PRIMARY]);
  expect(routeOrder('lesson_plan', 400, false)).toEqual([MODEL_PRIMARY, MODEL_FALLBACK]);
  expect(routeOrder('lesson_plan', 490, true)).toEqual([MODEL_FALLBACK, MODEL_PRIMARY, MODEL_GROQ]);
  expect(routeOrder('report_comment', 490, false)).toEqual([MODEL_PRIMARY, MODEL_FALLBACK]);
});
it('cache keys: lesson/CBT normalised and shared, comments never cached', () => {
  const a = cacheKeyMaterial('lesson_plan', { class_name: 'Primary 5', subject: 'Maths', topic: ' Fractions! ' });
  const b = cacheKeyMaterial('lesson_plan', { class_name: 'primary 5', subject: 'maths', topic: 'fractions' });
  expect(a).toBe(b); expect(a).toContain('lesson_plan');
  expect(cacheKeyMaterial('report_comment', { pupils: [] })).toBeNull();
  expect(cacheKeyMaterial('cbt_questions', { class_name: 'JSS 1', subject: 'Maths', topic: 'Fractions', count: 5, difficulty: 'hard' }))
    .not.toBe(cacheKeyMaterial('cbt_questions', { class_name: 'JSS 1', subject: 'Maths', topic: 'Fractions', count: 5, difficulty: 'easy' }));
  expect(cacheKeyMaterial('lesson_plan', { class_name: '', subject: 'Maths', topic: 'Fractions' })).toBeNull();
});
it('questions: duplicates dropped, explanation kept and cleaned', () => {
  const q = { q: 'What is 2+2?', options: ['3', '4', '5', '6'], answer: 1, explanation: '<i>2+2=4</i>' };
  expect(parseQuestions(JSON.stringify([q, q]))).toEqual([{ q: q.q, options: q.options, answer: 1, explanation: '2+2=4' }]);
});
