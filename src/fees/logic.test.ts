import { describe, expect, it } from 'vitest';
import { balances, debtorsList, dueFor, parseAmount, receiptNo, reminderText, totals, whatsappLink, type FeeItem, type PayLite } from './logic';

const items: FeeItem[] = [
  { name: 'Tuition', section: 'primary', amount: 40000, required: true },
  { name: 'Levy', section: 'primary', amount: 5000, required: true },
  { name: 'Uniform', section: 'primary', amount: 9000, required: false },
  { name: 'Tuition', section: 'jss', amount: 55000, required: true },
];
const pays: PayLite[] = [
  { student_id: 'a', amount: 20000, status: 'confirmed' },
  { student_id: 'a', amount: 99999, status: 'awaiting' },
  { student_id: 'a', amount: 5000, status: 'reversed' },
  { student_id: 'b', amount: 55000, status: 'confirmed' },
];

describe('balances', () => {
  it('adds required fees for the pupil\'s section only', () => {
    expect(dueFor(items, 'primary')).toBe(45000);
    expect(dueFor(items, 'jss')).toBe(55000);
    expect(dueFor(items, null)).toBe(0);
  });
  it('counts confirmed payments only', () => {
    const r = balances([{ id: 'a', section: 'primary' }, { id: 'b', section: 'jss' }, { id: 'c', section: 'primary' }], items, pays);
    expect(r.map((x) => x.balance)).toEqual([25000, 0, 45000]);
  });
  it('totals and lists debtors, biggest first', () => {
    const r = balances([{ id: 'a', section: 'primary' }, { id: 'b', section: 'jss' }, { id: 'c', section: 'primary' }], items, pays);
    expect(totals(r)).toEqual({ expected: 145000, collected: 75000, outstanding: 70000, percent: 52 });
    expect(debtorsList(r).map((x) => x.id)).toEqual(['c', 'a']);
  });
  it('does not count an overpayment as collected beyond what is due', () => {
    const r = balances([{ id: 'b', section: 'jss' }], items, [{ student_id: 'b', amount: 60000, status: 'confirmed' }]);
    expect(totals(r).collected).toBe(55000);
    expect(r[0].balance).toBe(-5000);
  });
});

describe('amounts, receipts and messages', () => {
  it('parses naira amounts', () => {
    expect(parseAmount('25,000')).toBe(25000);
    expect(parseAmount('₦ 1 500')).toBe(1500);
    expect(parseAmount('0')).toBeNull();
    expect(parseAmount('12.5')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('-5')).toBeNull();
  });
  it('formats receipt numbers and links', () => {
    expect(receiptNo(7)).toBe('R-0007');
    expect(receiptNo(null)).toBe('Not issued');
    expect(whatsappLink('+234 801 234 5678', 'Hi there')).toBe('https://wa.me/2348012345678?text=Hi%20there');
    expect(reminderText('Sample School', 'Sample Pupil', 25000)).toContain('₦25,000');
  });
});
