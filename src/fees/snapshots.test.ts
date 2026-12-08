import { describe, expect, it } from 'vitest';
import { balances, carryForward, issueState, type Adjustment, type FeeItem, type Snapshot } from './logic';

const items: FeeItem[] = [{ name: 'Tuition', section: 'primary', amount: 50000, required: true }, { name: 'Books', section: 'primary', amount: 8000, required: true }, { name: 'Uniform', section: 'primary', amount: 12000, required: false }];
const snap = (id: string, gross: number, cls = 'Primary 3', lines = [{ name: 'Tuition', amount: 45000, required: true }, { name: 'Books', amount: 8000, required: true }, { name: 'Uniform', amount: 12000, required: false }]): Snapshot => ({ student_id: id, class_name: cls, section: 'primary', lines, gross, issued_at: '2026-09-28T10:00:00Z' });
const kid = (id: string, name: string, cls: string | null = 'Primary 3', status = 'active') => ({ id, full_name: name, class_name: cls, section: cls ? ('primary' as const) : null, status });

describe('balances use the issued invoice', () => {
  it('an issued invoice wins over today\'s fees; no invoice means today\'s fees', () => {
    const r = balances([{ id: 'a', section: 'primary' }, { id: 'b', section: 'primary' }], items, [], [], [snap('a', 53000)]);
    expect(r.map((x) => x.due)).toEqual([53000, 58000]);
  });
  it('discounts and balances brought forward are applied on top of the issued amount', () => {
    const adjs: Adjustment[] = [{ student_id: 'a', kind: 'discount_percent', value: 10, reason: 's' }, { student_id: 'a', kind: 'brought_forward', value: 4000, reason: 'b' }];
    expect(balances([{ id: 'a', section: 'primary' }], items, [], adjs, [snap('a', 53000)])[0].due).toBe(53000 - 5300 + 4000);
  });
  it('payments reduce the balance of the issued amount', () => {
    expect(balances([{ id: 'a', section: 'primary' }], items, [{ student_id: 'a', amount: 20000, status: 'confirmed' }], [], [snap('a', 53000)])[0].balance).toBe(33000);
  });
});

describe('issue state', () => {
  const lines = [{ name: 'Tuition', amount: 50000, required: true }, { name: 'Books', amount: 8000, required: true }, { name: 'Uniform', amount: 12000, required: false }];
  it('counts issued and missing, ignoring pupils who left, pupils with no class and sections with no fees', () => {
    const kids = [kid('a', 'A'), kid('b', 'B'), kid('c', 'C', 'Primary 3', 'withdrawn'), kid('d', 'D', null)];
    const s = issueState(kids, [snap('a', 58000, 'Primary 3', lines)], items);
    expect(s).toMatchObject({ issued: 1, total: 2, missing: 1 }); expect(s.latest).toBe('2026-09-28T10:00:00Z');
    expect(issueState([{ id: 'n', full_name: 'N', class_name: 'Nursery 1', section: 'nursery', status: 'active' }], [], items).missing).toBe(0);
  });
  it('nothing changed means no warning', () => { expect(issueState([kid('a', 'A')], [snap('a', 58000, 'Primary 3', lines)], items).changed).toEqual([]); });
  it('a fee change, an optional fee change or a class change is flagged, by pupil', () => {
    const kids = [kid('a', 'Amaka'), kid('b', 'Bayo', 'Primary 4'), kid('c', 'Chidi')];
    const snaps = [snap('a', 53000), snap('b', 58000, 'Primary 3', lines), snap('c', 58000, 'Primary 3', lines.slice(0, 2))];
    expect(issueState(kids, snaps, items).changed.map((c) => c.name)).toEqual(['Amaka', 'Bayo', 'Chidi']); // fee up, class moved, optional fee added
  });
  it('a pupil who left is never flagged and never needs issuing', () => {
    const s = issueState([kid('a', 'A', 'Primary 3', 'graduated')], [snap('a', 1)], items); expect(s.changed).toEqual([]); expect(s.total).toBe(0);
  });
});

describe('carry forward', () => {
  const prevItems: FeeItem[] = [{ name: 'Tuition', section: 'primary', amount: 60000, required: true }];
  const pay = (id: string, amount: number) => ({ student_id: id, amount, status: 'confirmed' as const });
  it('uses what was issued last term, not today\'s class or fees', () => {
    const r = carryForward([kid('a', 'A', 'Primary 4')], [snap('a', 40000, 'Primary 3')], prevItems, [], [pay('a', 15000)], []);
    expect(r.rows).toEqual([{ id: 'a', name: 'A', className: 'Primary 3', left: false, invoiced: 40000, paid: 15000, unpaid: 25000, estimated: false }]);
  });
  it('last term\'s discount lowers what is carried; a fully paid pupil is left out', () => {
    const r = carryForward([kid('a', 'A'), kid('b', 'B')], [snap('a', 40000), snap('b', 40000)], prevItems, [{ student_id: 'a', kind: 'discount_amount', value: 10000, reason: 's' }], [pay('b', 40000)], []);
    expect(r.rows.map((x) => [x.id, x.unpaid])).toEqual([['a', 30000]]);
  });
  it('no issued invoice: estimates from the current section and says so', () => {
    const r = carryForward([kid('a', 'A')], [], prevItems, [], [pay('a', 10000)], []); expect(r.rows[0]).toMatchObject({ invoiced: 60000, unpaid: 50000, estimated: true });
  });
  it('pupils who left stay in the list and are marked', () => {
    const r = carryForward([kid('x', 'Gone', 'Primary 3', 'withdrawn')], [snap('x', 40000)], prevItems, [], [], []); expect(r.rows[0]).toMatchObject({ left: true, unpaid: 40000 });
  });
  it('a pupil who already has a balance brought forward this term is skipped and counted', () => {
    const r = carryForward([kid('a', 'A'), kid('b', 'B')], [snap('a', 40000), snap('b', 40000)], prevItems, [], [], [{ student_id: 'a', kind: 'brought_forward', value: 1, reason: 'x' }]);
    expect(r.rows.map((x) => x.id)).toEqual(['b']); expect(r.skipped).toBe(1);
  });
  it('a discount this term does not count as a balance brought forward', () => {
    expect(carryForward([kid('a', 'A')], [snap('a', 40000)], prevItems, [], [], [{ student_id: 'a', kind: 'discount_percent', value: 10, reason: 'x' }]).rows).toHaveLength(1);
  });
  it('rows are sorted by name', () => {
    expect(carryForward([kid('b', 'Zed'), kid('a', 'Amaka')], [snap('a', 1000), snap('b', 1000)], prevItems, [], [], []).rows.map((r) => r.name)).toEqual(['Amaka', 'Zed']);
  });
});

import { nextTerm } from './logic';
describe('next term', () => {
  it('moves one step: 1 to 2, 2 to 3, 3 to term 1 of the next session', () => {
    expect(nextTerm('2026/2027', 1)).toEqual({ session: '2026/2027', term: 2 }); expect(nextTerm('2026/2027', 2)).toEqual({ session: '2026/2027', term: 3 }); expect(nextTerm('2026/2027', 3)).toEqual({ session: '2027/2028', term: 1 });
  });
  it('a session that is not written like 2026/2027, or years that do not follow each other, or a bad term, has no next term', () => {
    expect(nextTerm('2026-2027', 1)).toBeNull(); expect(nextTerm('2026/2028', 1)).toBeNull(); expect(nextTerm('2026/2027', 4)).toBeNull(); expect(nextTerm('2026/2027', 0)).toBeNull(); expect(nextTerm('', 1)).toBeNull();
  });
});
