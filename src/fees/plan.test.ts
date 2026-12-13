import { describe, expect, it } from 'vitest';
import { checkAmount } from '../../supabase/functions/_shared/limits';
import { defaultTemplate, fillReminder, hasPlaceholders, partStatuses, payOptions, reminderRows, type Balance, type Part } from './logic';

const parts: Part[] = [{ due_date: '2026-10-12', percent: 25 }, { due_date: '2026-11-09', percent: 25 }, { due_date: '2026-12-07', percent: 25 }, { due_date: '2027-01-11', percent: 25 }];
const TODAY = '2026-12-04';
const bal = (id: string, due: number, paid: number): Balance => ({ id, due, paid, balance: due - paid });

describe('part statuses', () => {
  it('covered when paid reaches the running total, overdue when the date passed, coming up otherwise', () => {
    const s = partStatuses(40000, 12000, parts, TODAY);
    expect(s.map((x) => x.status)).toEqual(['covered', 'overdue', 'coming', 'coming']);
    expect(s[1].short).toBe(8000); // part 2 needed 20,000 in total, 12,000 paid
  });
  it('overdue shortfalls add up to what overdueBy says', () => {
    const s = partStatuses(40000, 0, parts, TODAY).filter((x) => x.status === 'overdue'); expect(s.map((x) => x.short)).toEqual([10000, 10000]);
  });
  it('paying ahead covers later parts too', () => { expect(partStatuses(40000, 30000, parts, TODAY).map((x) => x.status)).toEqual(['covered', 'covered', 'covered', 'coming']); });
});

describe('what a parent can pay online', () => {
  it('overdue: due now, up to the next part, the full balance', () => {
    const o = payOptions(40000, 12000, parts, TODAY);
    expect(o.map((x) => [x.key, x.amount])).toEqual([['now', 8000], ['next', 18000], ['full', 28000]]);
    expect(o[0].sub).toMatch(/Part 2 was due on 9 Nov/); expect(o[1].sub).toMatch(/Part 3, due 7 Dec/);
  });
  it('nothing overdue: next part and full balance only', () => {
    expect(payOptions(40000, 20000, parts, TODAY).map((x) => [x.key, x.amount])).toEqual([['next', 10000], ['full', 20000]]);
  });
  it('already paid ahead of the next part: only the full balance', () => { expect(payOptions(40000, 31000, parts, TODAY).map((x) => x.key)).toEqual(['full']); });
  it('no plan: only the full balance', () => { expect(payOptions(40000, 5000, [], TODAY).map((x) => [x.key, x.amount])).toEqual([['full', 35000]]); });
  it('everything due already: the "due now" amount is the whole balance and is not listed twice', () => {
    expect(payOptions(40000, 0, parts, '2027-02-01').map((x) => [x.key, x.amount])).toEqual([['now', 40000]]);
  });
  it('the last part is not offered as "next" when it equals the full balance', () => { expect(payOptions(40000, 30000, parts, '2026-12-20').map((x) => x.key)).toEqual(['full']); });
  it('nothing owed: no options; overpaid: no options', () => { expect(payOptions(40000, 40000, parts, TODAY)).toEqual([]); expect(payOptions(40000, 45000, parts, TODAY)).toEqual([]); });
});

describe('who to remind', () => {
  const rows = [bal('A', 40000, 12000), bal('B', 40000, 30000), bal('C', 40000, 0), bal('D', 20000, 0), bal('E', 40000, 40000)];
  it('overdue now: only pupils behind the plan, biggest first, amount is what is overdue', () => {
    expect(reminderRows(rows, parts, TODAY, 'overdue').map((r) => [r.id, r.amount, r.kind])).toEqual([['C', 20000, 'overdue'], ['D', 10000, 'overdue'], ['A', 8000, 'overdue']]);
  });
  it('due within 7 days: the part due 7 Dec, amount needed to reach it, only if still short', () => {
    expect(reminderRows(rows, parts, TODAY, 'soon').map((r) => [r.id, r.amount, r.kind])).toEqual([['C', 30000, 'soon'], ['A', 18000, 'soon'], ['D', 15000, 'soon']]);
  });
  it('a part more than 7 days away is not "soon"', () => { expect(reminderRows(rows, parts, '2026-11-20', 'soon')).toEqual([]); });
  it('everyone with a balance: whole balance, nobody who is fully paid', () => {
    expect(reminderRows(rows, parts, TODAY, 'all').map((r) => [r.id, r.amount])).toEqual([['C', 40000], ['A', 28000], ['D', 20000], ['B', 10000]]);
    expect(reminderRows(rows, parts, TODAY, 'all').some((r) => r.id === 'E')).toBe(false);
  });
  it('no payment plan: "overdue now" means the whole balance and "soon" is empty', () => {
    expect(reminderRows(rows, [], TODAY, 'overdue').map((r) => [r.id, r.kind])).toEqual([['C', 'whole'], ['A', 'whole'], ['D', 'whole'], ['B', 'whole']]);
    expect(reminderRows(rows, [], TODAY, 'soon')).toEqual([]);
  });
});

describe('message text', () => {
  it('each audience has its own wording', () => {
    expect(defaultTemplate('overdue', true, 'Greenfield')).toMatch(/was due and is not yet paid/); expect(defaultTemplate('soon', true, 'Greenfield')).toMatch(/is due on \{date\}/);
    expect(defaultTemplate('overdue', false, 'Greenfield')).toMatch(/outstanding balance/); expect(defaultTemplate('all', true, 'Greenfield')).toMatch(/outstanding balance/);
  });
  it('fills amount, child and date for one pupil', () => {
    expect(fillReminder('{child} owes {amount} by {date}. {child}!', { amount: 8000, child: 'Amaka', date: '2026-12-07' })).toBe('Amaka owes ₦8,000 by 7 Dec. Amaka!');
    expect(fillReminder('by {date}', { amount: 1, child: 'x', date: null })).toBe('by ');
  });
  it('knows whether a message needs to go out one pupil at a time', () => { expect(hasPlaceholders('Pay {amount}')).toBe(true); expect(hasPlaceholders('Pay your fees')).toBe(false); });
});

describe('the amount check the payment function uses', () => {
  it('accepts anything from ₦100 up to the balance', () => { expect(checkAmount(100, 5000)).toBeNull(); expect(checkAmount(5000, 5000)).toBeNull(); });
  it('refuses more than the balance, with the balance in the message', () => { expect(checkAmount(5001, 5000)).toMatch(/more than the balance of ₦5,000/); });
  it('refuses tiny, fractional, huge, non-numbers and strings', () => {
    for (const bad of [99, 1.5, 10_000_001, NaN, '500', null, undefined, -5]) expect(checkAmount(bad, 50_000_000), String(bad)).toMatch(/at least ₦100/);
  });
  it('nothing owed or a balance under ₦100 cannot be paid online, and says why', () => { expect(checkAmount(500, 0)).toMatch(/Nothing is owed/); expect(checkAmount(500, 60)).toMatch(/bursar office/); expect(checkAmount(500, -300)).toMatch(/Nothing is owed/); });
});

import { checkAmountWithPending } from '../../supabase/functions/_shared/limits';
it('online payments already started and not finished count against the balance, so two cannot pass what is owed', () => {
  expect(checkAmountWithPending(40000, 100000, 0)).toBeNull(); expect(checkAmountWithPending(60000, 100000, 40000)).toBeNull(); // exactly the room left
  expect(checkAmountWithPending(60001, 100000, 40000)).toMatch(/already waiting.*up to ₦60,000 more/);
  expect(checkAmountWithPending(5000, 100000, 99950)).toMatch(/try again in 30 minutes/); // under ₦100 of room: wait for the first to finish
  expect(checkAmountWithPending(50, 100000, 0)).toMatch(/at least ₦100/); expect(checkAmountWithPending(500, 0, 0)).toMatch(/Nothing is owed/); expect(checkAmountWithPending(500, 80, 0)).toMatch(/below ₦100/);
  expect(checkAmountWithPending(60000, 100000, -5)).toBeNull(); // a bad pending figure never makes room negative
});
