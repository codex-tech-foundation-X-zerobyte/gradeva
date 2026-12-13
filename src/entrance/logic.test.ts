import { expect, it } from 'vitest';
import { admissionNumbers, CANDIDATE_TEMPLATE, DEFAULT_PASS_TEXT, fillMessage, outcome, parseCandidateSheet, pinCsv, positions, suggestPrefix, summarise, templateFor, validPrefix, type ResultRow } from './logic';

it('the template reads back with no problems; phones become 234 numbers and the date of birth is read day first', () => {
  const r = parseCandidateSheet(CANDIDATE_TEMPLATE); expect(r.problems).toEqual([]); expect(r.rows).toHaveLength(2);
  expect(r.rows[0]).toEqual({ name: 'Amaka Eze', parent_name: 'Mrs Eze', parent_phone: '2348030000001', date_of_birth: '2015-03-04', previous_school: 'Kairos Nursery School' }); expect(r.rows[1]).toEqual({ name: 'Bayo Ade', parent_name: 'Mr Ade', parent_phone: '2348030000002' });
});
it('headings in any order and common alternative names work; Date of birth and Previous school are optional', () => {
  const r = parseCandidateSheet('\ufeffParent Phone,Candidate,Guardian\n+234 803 000 0003,Chidi Obi,Mr Obi'); expect(r.problems).toEqual([]); expect(r.rows[0]).toMatchObject({ name: 'Chidi Obi', parent_name: 'Mr Obi', parent_phone: '2348030000003' });
});
it('each bad row is named by its row number and skipped; repeats in the same file are caught; blank lines are ignored', () => {
  const r = parseCandidateSheet(['Name,Parent name,Parent phone,Date of birth', 'Good One,Mum,08030000001,', ',Mum,08030000002,', 'No Parent,,08030000003,', 'Bad Phone,Mum,12345,', 'Bad Date,Mum,08030000004,31/02/2015', 'Good One,Mum,0803 000 0001,', ',,,'].join('\n'));
  expect(r.rows).toHaveLength(1); expect(r.problems).toEqual(['Row 3: the name is missing.', 'Row 4: the parent name is missing.', 'Row 5: the parent phone number is not valid.', 'Row 6: the date of birth is not a date (use day/month/year).', 'Row 7: Good One is already in this file.']);
});
it('missing columns, an empty file and too many rows are explained', () => {
  expect(parseCandidateSheet('Name,Class\nAda,P3').problems[0]).toMatch(/needs these columns: Parent name, Parent phone/); expect(parseCandidateSheet('').problems[0]).toMatch(/empty/);
  const big = 'Name,Parent name,Parent phone\n' + Array.from({ length: 320 }, (_, i) => `Child ${i + 10},Parent,0803${String(10000000 + i).slice(1)}`).join('\n'); const r = parseCandidateSheet(big); expect(r.rows).toHaveLength(300); expect(r.problems.at(-1)).toMatch(/first 300/);
});
it('a number prefix is suggested from the school name and year, and checked', () => {
  expect(suggestPrefix('Greenfield Nursery and Primary School', 2027)).toBe('GNP/ENT/2027'); expect(suggestPrefix('Kairos International School', 2027)).toBe('K/ENT/2027'); expect(suggestPrefix('', 2027)).toBe('SCH/ENT/2027');
  expect(validPrefix('GF/ENT/2027')).toBe(true); expect(validPrefix('G')).toBe(false); expect(validPrefix('GF ENT')).toBe(false); expect(validPrefix('GF/ENT/2027'.repeat(4))).toBe(false);
});
const row = (name: string, pct: number | null, over: Partial<ResultRow> = {}): ResultRow => ({ candidate_id: name, application_id: name, name, exam_no: 'X/' + name, parent_name: 'P', parent_phone: '2348030000000', app_status: 'new', student_id: null, score: pct, max: pct === null ? null : 100, pct, late: false, auto: false, sat: pct !== null, ...over });
it('positions share a place on a tie and skip the next; absent candidates get none', () => {
  expect(positions([row('a', 90), row('b', 80), row('c', 80), row('d', 70), row('e', null)])).toEqual([1, 2, 2, 4, null]);
});
it('pass, below and absent come from the pass mark, and 50 exactly passes at a pass mark of 50', () => {
  expect(outcome(row('a', 50), 50)).toBe('passed'); expect(outcome(row('a', 49.9), 50)).toBe('below'); expect(outcome(row('a', null), 50)).toBe('absent'); expect(outcome(row('a', 0), 50)).toBe('below');
});
it('the summary counts only those who sat', () => {
  const s = summarise([row('a', 90), row('b', 50), row('c', 40), row('d', null)], 50); expect(s).toEqual({ candidates: 4, sat: 3, average: 60, highest: 90, passed: 2 }); expect(summarise([], 50)).toEqual({ candidates: 0, sat: 0, average: null, highest: null, passed: 0 });
});
it('admission numbers count up from the first one and keep the width; a number with no digits at the end is refused', () => {
  expect(admissionNumbers('GF/2027/101', 3)).toEqual({ numbers: ['GF/2027/101', 'GF/2027/102', 'GF/2027/103'] }); expect(admissionNumbers('A0098', 3)).toEqual({ numbers: ['A0098', 'A0099', 'A0100'] }); expect(admissionNumbers('9', 2)).toEqual({ numbers: ['9', '10'] });
  expect(admissionNumbers('GF/2027/', 3)).toMatchObject({ error: expect.stringMatching(/end with a number/) }); expect(admissionNumbers('GF1', 0)).toEqual({ numbers: [] }); expect(admissionNumbers('X' + '9'.repeat(40), 2)).toMatchObject({ error: expect.any(String) });
});
it('the result message is filled in, never says undefined, and the right wording is chosen', () => {
  const v = { child: 'Amaka Eze', school: 'Greenfield', exam: 'JSS 1 Entrance 2027', score: 74.6 };
  expect(fillMessage(DEFAULT_PASS_TEXT, v)).toBe('Dear parent, Amaka Eze sat the JSS 1 Entrance 2027 at Greenfield and scored 75%. Congratulations: Amaka Eze has passed. We will contact you about the next steps for admission.');
  expect(fillMessage('{child} {unknown} {score}', { ...v, score: null })).toBe('Amaka Eze {unknown}'); expect(fillMessage('{child}', v)).not.toMatch(/undefined/);
  const t = { pass: 'P', fail: 'F', absent: 'A' }; expect([templateFor('passed', t), templateFor('below', t), templateFor('absent', t)]).toEqual(['P', 'F', 'A']);
});
it('the PIN file quotes names with commas and has a heading', () => {
  expect(pinCsv([{ exam_no: 'GF/ENT/2027/001', name: 'Eze, Amaka', parent_phone: '2348030000001', pin: '048213' }])).toBe('Exam number,Name,Parent phone,PIN\nGF/ENT/2027/001,"Eze, Amaka",2348030000001,048213\n');
});
