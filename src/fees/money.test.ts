import { describe, expect, it } from 'vitest';
import { adjustedDue, balances, collectionFor, expectedBy, lagosDay, overdueBy, previousTerm, validateAdjustment, validateParts } from './logic';

describe('discounts and brought forward (same numbers the database gave in testing)', () => {
  it('matches the database: 85000 less 10% less 5000 plus 12000 is 83500', () => expect(adjustedDue(85000, [{ kind: 'discount_percent', value: 10 }, { kind: 'discount_amount', value: 5000 }, { kind: 'brought_forward', value: 12000 }])).toBe(83500));
  it('a near-full scholarship leaves only the brought forward balance (database: 12000)', () => expect(adjustedDue(85000, [{ kind: 'discount_percent', value: 10 }, { kind: 'discount_percent', value: 95 }, { kind: 'discount_amount', value: 5000 }, { kind: 'brought_forward', value: 12000 }])).toBe(12000));
  it('never goes below zero from discounts, and brought forward is added after', () => {
    expect(adjustedDue(1000, [{ kind: 'discount_amount', value: 5000 }])).toBe(0);
    expect(adjustedDue(1000, [{ kind: 'discount_amount', value: 5000 }, { kind: 'brought_forward', value: 300 }])).toBe(300);
  });
  it('rounds a percentage like the database does', () => { expect(adjustedDue(33333, [{ kind: 'discount_percent', value: 15 }])).toBe(33333 - 5000); expect(adjustedDue(10001, [{ kind: 'discount_percent', value: 50 }])).toBe(10001 - 5001); });
  it('feeds balances: only confirmed payments reduce it', () => {
    const r = balances([{ id: 's1', section: 'primary' }], [{ name: 'Tuition', section: 'primary', amount: 85000, required: true }], [{ student_id: 's1', amount: 40000, status: 'confirmed' }, { student_id: 's1', amount: 9000, status: 'awaiting' }], [{ student_id: 's1', kind: 'discount_percent', value: 10, reason: 'x' }, { student_id: 'other', kind: 'brought_forward', value: 999, reason: 'x' }]);
    expect(r[0]).toEqual({ id: 's1', due: 76500, paid: 40000, balance: 36500 });
  });
  it('checks an adjustment before saving', () => {
    expect(validateAdjustment({ kind: 'discount_percent', value: 10, reason: 'Sibling' })).toBeNull();
    expect(validateAdjustment({ kind: 'discount_percent', value: 150, reason: 'x' })).toMatch(/100/);
    expect(validateAdjustment({ kind: 'discount_amount', value: 0, reason: 'x' })).toMatch(/above 0/);
    expect(validateAdjustment({ kind: 'brought_forward', value: 5, reason: '  ' })).toMatch(/reason/);
    expect(validateAdjustment({ kind: 'discount_amount', value: 1.5, reason: 'x' })).toMatch(/whole/);
  });
});

describe('instalments', () => {
  const parts = [{ due_date: '2027-01-12', percent: 50 }, { due_date: '2027-02-09', percent: 30 }, { due_date: '2027-03-09', percent: 20 }];
  it('accepts parts that add to 100 in date order, and refuses the rest like the database', () => {
    expect(validateParts(parts)).toBeNull(); expect(validateParts([])).toBeNull();
    expect(validateParts(parts.slice(0, 2))).toMatch(/80 percent/);
    expect(validateParts([parts[1], parts[0], parts[2]])).toMatch(/in order/);
    expect(validateParts([{ due_date: '', percent: 100 }])).toMatch(/needs a date/);
    expect(validateParts(Array.from({ length: 7 }, (_, i) => ({ due_date: `2027-01-0${i + 1}`, percent: 10 })))).toMatch(/at most 6/);
  });
  it('counts only parts whose date has come', () => {
    expect(expectedBy(100000, parts, '2027-01-11')).toBe(0); expect(expectedBy(100000, parts, '2027-01-12')).toBe(50000);
    expect(expectedBy(100000, parts, '2027-02-20')).toBe(80000); expect(expectedBy(100000, parts, '2027-12-01')).toBe(100000);
  });
  it('overdue is what should have been paid minus what was, never negative, and zero with no plan', () => {
    expect(overdueBy(100000, 30000, parts, '2027-02-20')).toBe(50000); expect(overdueBy(100000, 90000, parts, '2027-02-20')).toBe(0); expect(overdueBy(100000, 0, [], '2027-02-20')).toBe(0);
  });
});

describe('terms and daily collection', () => {
  it('finds the term before', () => { expect(previousTerm('2026/2027', 3)).toEqual({ session: '2026/2027', term: 2 }); expect(previousTerm('2026/2027', 1)).toEqual({ session: '2025/2026', term: 3 }); });
  it('puts a late-evening payment on the Nigerian day it happened', () => { expect(lagosDay('2026-12-01T23:30:00Z')).toBe('2026-12-02'); expect(lagosDay('2026-12-01T10:00:00Z')).toBe('2026-12-01'); });
  it('totals confirmed payments of one day by method and ignores the rest', () => {
    const p = (amount: number, status: string, method: string, created_at: string) => ({ amount, status, method, created_at });
    const r = collectionFor([p(40000, 'confirmed', 'cash', '2026-12-01T09:00:00Z'), p(20000, 'confirmed', 'transfer', '2026-12-01T12:00:00Z'), p(5000, 'awaiting', 'cash', '2026-12-01T12:00:00Z'), p(7000, 'reversed', 'cash', '2026-12-01T12:00:00Z'), p(9000, 'confirmed', 'cash', '2026-11-30T12:00:00Z')], '2026-12-01');
    expect(r.total).toBe(60000); expect(r.byMethod).toEqual({ cash: 40000, transfer: 20000 }); expect(r.rows).toHaveLength(2);
  });
});

import { splitParts } from './logic';
describe('splitting a fee into parts', () => {
  it('adds up to the exact total even when percentages do not divide evenly', () => {
    const parts = [{ due_date: '2027-01-12', percent: 33 }, { due_date: '2027-02-09', percent: 33 }, { due_date: '2027-03-09', percent: 34 }];
    const a = splitParts(10001, parts); expect(a.reduce((x, y) => x + y, 0)).toBe(10001); expect(a).toEqual([3300, 3300, 3401]);
    expect(splitParts(0, parts)).toEqual([0, 0, 0]); expect(splitParts(5, [])).toEqual([]);
  });
});
