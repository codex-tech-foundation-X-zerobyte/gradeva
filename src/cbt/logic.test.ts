import { expect, it } from 'vitest';
import { answeredCount, arrange, checkQuestion, mergeAnswers, mmss, parseQuestionSheet, readSaved, summarise, TEMPLATE } from './logic';

it('the template itself is read back without a single problem', () => { const r = parseQuestionSheet(TEMPLATE); expect(r.problems).toEqual([]); expect(r.questions).toHaveLength(2); expect(r.questions[1]).toEqual({ body: 'Which of these is a prime number?', options: ['15', '21', '17', '27'], answer: 2, marks: 1 }); });
it('headings in any order, answers as letters or 1 to 4, marks optional, a quoted comma kept, a byte order mark ignored', () => {
  const r = parseQuestionSheet('\ufeffAnswer,D,C,B,A,Question\n2,"d, four",c,b,a,"Pick, one"\nd,4,3,2,1,Second question');
  expect(r.problems).toEqual([]); expect(r.questions[0]).toMatchObject({ body: 'Pick, one', options: ['a', 'b', 'c', 'd, four'], answer: 1, marks: 1 }); expect(r.questions[1].answer).toBe(3);
});
it('a bad row is named by its row number and skipped; the good rows still come in', () => {
  const r = parseQuestionSheet(['Question,A,B,C,D,Answer,Marks', 'Good one,1,2,3,4,A,2', ',1,2,3,4,A,1', 'No answer,1,2,3,4,,1', 'Same options,1,1,3,4,A,1', 'Empty option,1,,3,4,A,1', 'Bad letter,1,2,3,4,E,1', 'Bad marks,1,2,3,4,A,11', 'Half marks,1,2,3,4,A,1.5', ',,,,,,'].join('\n'));
  expect(r.questions).toHaveLength(1); expect(r.problems).toEqual(['Row 3: the question is empty or too short.', 'Row 4: the Answer must be A, B, C or D.', 'Row 5: two options are the same.', 'Row 6: an option is empty.', 'Row 7: the Answer must be A, B, C or D.', 'Row 8: Marks must be a whole number from 1 to 10.', 'Row 9: Marks must be a whole number from 1 to 10.']);
});
it('missing columns and an empty file are explained; more than 100 questions are cut with a message', () => {
  expect(parseQuestionSheet('Question,A,B\nx,1,2').problems[0]).toMatch(/needs these columns: C, D, Answer/); expect(parseQuestionSheet('').problems[0]).toMatch(/empty/);
  const big = 'Question,A,B,C,D,Answer\n' + Array.from({ length: 120 }, (_, i) => `Question number ${i},a,b,c,d,A`).join('\n'); const r = parseQuestionSheet(big); expect(r.questions).toHaveLength(100); expect(r.problems.at(-1)).toMatch(/first 100/);
});
it('a hand-typed question is checked the same way as the database will check it', () => {
  const ok = { body: 'What is 2+2?', options: ['3', '4', '5', '6'], answer: 1, marks: 1 }; expect(checkQuestion(ok)).toBeNull();
  expect(checkQuestion({ ...ok, body: ' ' })).toBe('Write the question.'); expect(checkQuestion({ ...ok, options: ['3', '4', '5', ''] })).toBe('Fill in all four options.'); expect(checkQuestion({ ...ok, options: ['3', '3 ', '5', '6'] })).toBe('Two options are the same.');
  expect(checkQuestion({ ...ok, answer: -1 })).toBe('Choose the correct answer.'); expect(checkQuestion({ ...ok, marks: 0 })).toBe('Marks must be from 1 to 10.'); expect(checkQuestion({ ...ok, body: 'x'.repeat(501) })).toBe('The question is over 500 characters.');
});
const qs = Array.from({ length: 6 }, (_, i) => ({ id: 'q' + i, position: i + 1, body: 'Q' + i, options: ['a', 'b', 'c', 'd'], marks: 1 }));
it('each pupil gets a different order, the same pupil gets the same order every time, and nothing is lost', () => {
  const a1 = arrange(qs, 'seed-amaka', true), a2 = arrange(qs, 'seed-amaka', true), b = arrange(qs, 'seed-bayo', true);
  expect(a1).toEqual(a2); expect(a1.map((q) => q.id)).not.toEqual(b.map((q) => q.id)); expect(a1.map((q) => q.id).sort()).toEqual(qs.map((q) => q.id));
  expect(a1.every((q) => q.options.map((o) => o.index).sort().join('') === '0123')).toBe(true);
});
it('with shuffle off the order is the teacher\'s, and every option keeps its server index', () => {
  const s = arrange([...qs].reverse(), 'x', false); expect(s.map((q) => q.id)).toEqual(['q0', 'q1', 'q2', 'q3', 'q4', 'q5']); expect(s[0].options.map((o) => o.index)).toEqual([0, 1, 2, 3]);
  const sh = arrange([{ id: 'z', position: 1, body: 'Z', options: ['one', 'two', 'three', 'four'], marks: 1 }], 'k', true)[0]; expect(sh.options.every((o) => ['one', 'two', 'three', 'four'][o.index] === o.text)).toBe(true);
});
it('time and counts', () => { expect(mmss(0)).toBe('00:00'); expect(mmss(2530)).toBe('42:10'); expect(mmss(-5)).toBe('00:00'); expect(mmss(59.9)).toBe('00:59'); expect(answeredCount({ a: 0, b: 3, c: 9, d: -1 }, ['a', 'b', 'c', 'd', 'e'])).toBe(2); });
it('summary: average and highest are percentages, pupils with no score are left out, the hardest question has the lowest share correct', () => {
  const rows = [{ id: '1', name: 'A', score: 3, max: 4, late: false, auto: false }, { id: '2', name: 'B', score: 4, max: 4, late: false, auto: false }, { id: '3', name: 'C', score: null, max: null, late: false, auto: false }, { id: '4', name: 'D', score: 0, max: 4, late: true, auto: true }];
  const s = summarise(rows, [{ position: 1, body: 'a', correct: 3, sat: 4 }, { position: 2, body: 'b', correct: 1, sat: 4 }, { position: 3, body: 'c', correct: 1, sat: 4 }, { position: 4, body: 'd', correct: 0, sat: 0 }]);
  expect(s.sat).toBe(4); expect(s.average).toBe(58); expect(s.highest).toBe(100); expect(s.hardest?.position).toBe(2); expect(summarise([], [])).toEqual({ sat: 0, average: null, highest: null, hardest: null });
});
it('saved work on the computer: bad data is ignored, only answers 0 to 3 are kept, and a local choice beats the server\'s', () => {
  expect(readSaved(null)).toEqual({ answers: {}, dirty: false, submit: false }); expect(readSaved('not json')).toEqual({ answers: {}, dirty: false, submit: false });
  expect(readSaved('{"answers":{"a":1,"b":7,"c":"x","d":0},"dirty":true,"submit":true}')).toEqual({ answers: { a: 1, d: 0 }, dirty: true, submit: true });
  expect(mergeAnswers({ a: 1, b: 2 }, { b: 3, c: 0 })).toEqual({ a: 1, b: 3, c: 0 });
});
