import { describe, expect, it } from 'vitest';
import { balances, debtorsList, filterDebtors, dueFor, parseAmount, receiptNo, reminderText, totals, whatsappLink, type FeeItem, type PayLite } from './logic';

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

describe('filterDebtors', () => {
  const kids = [
    { id: 'a', full_name: 'Amaka Okafor', class_name: 'Primary 4', parents: [{ full_name: 'Mrs Ngozi Okafor', phone: '08031234567' }] },
    { id: 'b', full_name: 'Bisi Udeh', class_name: 'Primary 5', parents: [{ full_name: 'Mr Udeh', phone: '07069998888' }] },
    { id: 'c', full_name: 'Chidi Bello', class_name: null, parents: [] },
  ];
  const owing = [{ id: 'a', due: 10, paid: 0, balance: 10 }, { id: 'b', due: 20, paid: 0, balance: 20 }, { id: 'c', due: 5, paid: 0, balance: 5 }];
  const ids = (q: string, c = '') => filterDebtors(owing, kids, q, c).map((r) => r.id);
  it('with no search and no class it keeps everyone, in the order given', () => { expect(ids('')).toEqual(['a', 'b', 'c']); expect(ids('   ')).toEqual(['a', 'b', 'c']); });
  it('finds a pupil by any part of the name, ignoring case', () => { expect(ids('amaka')).toEqual(['a']); expect(ids('UDEH')).toEqual(['b']); });
  it('finds a pupil by the parent name', () => { expect(ids('ngozi')).toEqual(['a']); });
  it('finds a pupil by the parent phone however it is typed', () => { expect(ids('0803 123 4567')).toEqual(['a']); expect(ids('0706')).toEqual(['b']); });
  it('does not match on one or two digits, which would match nearly everyone', () => { expect(ids('08')).toEqual([]); });
  it('filters by class, and a pupil with no class only shows under all classes', () => { expect(ids('', 'Primary 5')).toEqual(['b']); expect(ids('', 'Primary 4')).toEqual(['a']); expect(ids('')).toContain('c'); });
  it('combines the class and the search', () => { expect(ids('okafor', 'Primary 5')).toEqual([]); expect(ids('okafor', 'Primary 4')).toEqual(['a']); });
  it('skips a balance whose pupil is not known rather than crashing', () => { expect(filterDebtors([{ id: 'zz', due: 1, paid: 0, balance: 1 }], kids, '', '')).toEqual([]); });
});
