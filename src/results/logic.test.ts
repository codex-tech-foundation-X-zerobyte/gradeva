import { describe, expect, it } from 'vitest';
import { average, cardLines, groupStatus, ordinal, parseScore, ranks } from './logic';

const bands = [{ grade: 'A', min: 70, remark: 'Excellent' }, { grade: 'B', min: 60, remark: 'Very good' }, { grade: 'F', min: 0, remark: 'Fail' }];

describe('parseScore', () => {
  it('accepts whole numbers up to the limit and treats empty as not entered', () => {
    expect(parseScore('32', 40)).toEqual({ value: 32, error: null });
    expect(parseScore('', 40)).toEqual({ value: null, error: null });
    expect(parseScore('41', 40).error).toMatch(/40/);
    expect(parseScore('3.5', 40).error).toMatch(/whole/);
    expect(parseScore('-2', 40).error).toMatch(/whole/);
  });
});

describe('ranking', () => {
  it('shares positions for equal scores and skips the next', () => {
    expect(ranks([92, 83, 83, 60])).toEqual([1, 2, 2, 4]);
    expect(ranks([])).toEqual([]);
  });
  it('writes ordinals correctly', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st', '111th']);
  });
});

describe('group status', () => {
  it('summarises a class subject', () => {
    expect(groupStatus([], 30)).toBe('not_started');
    expect(groupStatus(['draft', 'draft'], 2)).toBe('draft');
    expect(groupStatus(['submitted', 'submitted'], 2)).toBe('submitted');
    expect(groupStatus(['approved', 'approved'], 2)).toBe('approved');
    expect(groupStatus(['submitted', 'draft'], 2)).toBe('mixed');
    expect(groupStatus(['submitted'], 2)).toBe('mixed');
  });
});

describe('report card lines', () => {
  it('adds totals, grades and the average', () => {
    const lines = cardLines([{ subject: 'Mathematics', ca: 32, exam: 51 }, { subject: 'English', ca: 25, exam: 42 }], bands);
    expect(lines.map((l) => [l.total, l.grade])).toEqual([[83, 'A'], [67, 'B']]);
    expect(average(lines)).toBe(75);
    expect(average([])).toBe(0);
  });
});

import { cumulativeLines, decidePromotion } from './logic';
describe('promotion and cumulative', () => {
  const rule = { passMark: 50, mustPass: ['English', 'Maths'] };
  it('promotes when the average and the core subjects pass', () => expect(decidePromotion(rule, [{ subject: 'English', total: 60 }, { subject: 'Maths', total: 55 }, { subject: 'Art', total: 40 }]).decision).toBe('promote'));
  it('repeats when a core subject fails even with a good average', () => expect(decidePromotion(rule, [{ subject: 'English', total: 90 }, { subject: 'Maths', total: 45 }, { subject: 'Art', total: 95 }]).decision).toBe('repeat'));
  it('sends close calls to the principal and clear fails to repeat', () => {
    expect(decidePromotion({ passMark: 50, mustPass: [] }, [{ subject: 'A', total: 48 }]).decision).toBe('review');
    expect(decidePromotion({ passMark: 50, mustPass: [] }, [{ subject: 'A', total: 40 }]).decision).toBe('repeat');
  });
  it('treats a missing core subject as a fail and no scores as review', () => {
    expect(decidePromotion(rule, [{ subject: 'English', total: 80 }]).decision).toBe('repeat');
    expect(decidePromotion(rule, []).decision).toBe('review');
  });
  it('matches subject names without caring about capitals', () => expect(decidePromotion(rule, [{ subject: 'english', total: 70 }, { subject: 'MATHS', total: 70 }]).decision).toBe('promote'));
  it('counts Mathematics, Maths and English Language as the core subjects', () => {
    expect(decidePromotion(rule, [{ subject: 'English Language', total: 60 }, { subject: 'Mathematics', total: 60 }]).decision).toBe('promote');
    expect(decidePromotion(rule, [{ subject: 'English Language', total: 60 }, { subject: 'Mathematics', total: 40 }, { subject: 'Art', total: 99 }]).decision).toBe('repeat');
  });
  it('averages only the terms that exist', () => {
    expect(cumulativeLines([{ subject: 'Maths', t1: 80, t2: 90, t3: null }])[0].average).toBe(85);
    expect(cumulativeLines([{ subject: 'Art', t1: null, t2: null, t3: null }])[0].average).toBe(0);
  });
});

import { broadsheet, toCsv } from './logic';
describe('broadsheet and csv', () => {
  const pupils = [{ id: 'a', full_name: 'Amaka' }, { id: 'b', full_name: 'Bayo' }, { id: 'c', full_name: 'Chi' }, { id: 'd', full_name: 'Dayo' }];
  const sc = [{ student_id: 'a', subject: 'Maths', ca: 30, exam: 50 }, { student_id: 'a', subject: 'Art', ca: 20, exam: 40 },
    { student_id: 'b', subject: 'Maths', ca: 30, exam: 50 }, { student_id: 'b', subject: 'Art', ca: 20, exam: 40 }, { student_id: 'c', subject: 'Maths', ca: 10, exam: 10 }];
  const bs = broadsheet(pupils, sc);
  it('lists subjects A to Z and shares a position on equal totals', () => {
    expect(bs.subjects).toEqual(['Art', 'Maths']);
    expect(bs.rows.map((r) => [r.name, r.position])).toEqual([['Amaka', 1], ['Bayo', 1], ['Chi', 3], ['Dayo', null]]);
  });
  it('gives totals, a dash for a missing subject, and the average of entered subjects', () => {
    const chi = bs.rows.find((r) => r.name === 'Chi')!; expect(chi.totals).toEqual({ Art: null, Maths: 20 }); expect(chi.average).toBe(20);
    expect(bs.rows[0].total).toBe(140); expect(bs.rows[0].average).toBe(70);
  });
  it('handles a class with no scores', () => expect(broadsheet(pupils, []).rows.every((r) => r.position === null)).toBe(true));
  it('quotes csv cells and blocks formulas', () => {
    expect(toCsv([['a,b', 'say "hi"', null, 5]])).toBe('"a,b","say ""hi""",,5');
    expect(toCsv([['=HYPERLINK("x")', '-5', '@x']])).toBe('"\'=HYPERLINK(""x"")",-5,\'@x');
  });
});
