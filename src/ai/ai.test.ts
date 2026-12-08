import { expect, it } from 'vitest';
import { buildPrompt, costKobo, estimateTokens, FEATURES, FEATURE_ROLES, MAX_OUTPUT_TOKENS, parseQuestions } from '../../supabase/functions/_shared/ai';

it('cost: price per 1,000 tokens in naira becomes whole kobo, rounded up, never free once a price is set', () => {
  expect(costKobo(1000, 2.5)).toBe(250); expect(costKobo(1500, 2.5)).toBe(375); expect(costKobo(1, 2.5)).toBe(1); expect(costKobo(333, 0.1)).toBe(4);
  expect(costKobo(1000, 0)).toBe(0); expect(costKobo(0, 5)).toBe(0); expect(costKobo(-5, 5)).toBe(0); expect(costKobo(1000, 0.3)).toBe(30); // no floating point drift upward
});
it('estimate leans high so a school is never charged for more than it holds', () => { expect(estimateTokens('a'.repeat(300))).toBe(100); expect(estimateTokens('')).toBe(0); });

it('report comment: uses the first name and scores only, never anything else about the child', () => {
  const r = buildPrompt('report_comment', { first_name: 'Amaka', admission_no: 'A-001', parent_phone: '0803', subjects: [{ subject: 'English', total: 78 }, { subject: 'Maths', total: 41.4 }], behaviour: 'Helpful in class', by: 'principal' });
  expect('prompt' in r).toBe(true); if (!('prompt' in r)) return;
  expect(r.prompt.user).toContain('Amaka'); expect(r.prompt.user).toContain('English: 78/100'); expect(r.prompt.user).toContain('Maths: 41/100'); expect(r.prompt.user).toContain('the principal'); expect(r.prompt.user).toContain('Helpful in class');
  expect(r.prompt.user).not.toContain('A-001'); expect(r.prompt.user).not.toContain('0803'); expect(r.prompt.system).toMatch(/Do not invent/); expect(r.prompt.maxTokens).toBe(MAX_OUTPUT_TOKENS.report_comment);
});
it('report comment: refuses with a plain message when there is no name or no real score', () => {
  expect(buildPrompt('report_comment', { first_name: '', subjects: [{ subject: 'English', total: 50 }] })).toMatchObject({ error: expect.stringMatching(/first name/) });
  expect(buildPrompt('report_comment', { first_name: 'A', subjects: [] })).toMatchObject({ error: expect.stringMatching(/scores/) });
  expect(buildPrompt('report_comment', { first_name: 'A', subjects: [{ subject: 'English', total: 250 }, { subject: 'X', total: 'abc' }] })).toMatchObject({ error: expect.stringMatching(/scores/) }); // out of range scores are dropped, not sent
  expect(buildPrompt('report_comment', null)).toMatchObject({ error: expect.any(String) });
});
it('long text is cut, and extra subjects beyond 20 are ignored', () => {
  const r = buildPrompt('report_comment', { first_name: 'B'.repeat(500), behaviour: 'x'.repeat(5000), subjects: Array.from({ length: 40 }, (_, i) => ({ subject: 'S' + i, total: 50 })) });
  if (!('prompt' in r)) throw new Error('should build'); expect(r.prompt.user.length).toBeLessThan(1500); expect(r.prompt.user).not.toContain('S25');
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
