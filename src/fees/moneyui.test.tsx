// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const insert = vi.fn(); const del = vi.fn(); const rpc = vi.fn();
vi.mock('../lib/supabase', () => ({ supabase: {
  from: () => ({ insert: (v: unknown) => { insert(v); return Promise.resolve({ error: null }); }, delete: () => ({ eq: (_c: string, id: string) => { del(id); return Promise.resolve({ error: null }); } }) }),
  rpc: (...a: unknown[]) => { rpc(...a); return Promise.resolve({ error: null }); } } }));
const SCHOOL = { school: { id: 's1' } }; vi.mock('../auth/SchoolContext', () => ({ useSchool: () => SCHOOL }));
vi.mock('./api', () => ({
  loadFeeItems: async () => [{ name: 'Tuition', section: 'primary', amount: 80000, required: true }],
  loadAdjustments: async () => [], loadSnapshots: async () => [] }));

const now = new Date().toISOString();
const data = (over: object = {}) => ({
  info: { name: 'Alpha School', current_session: '2026/2027', current_term: 2 },
  items: [{ name: 'Tuition', section: 'primary', amount: 80000, required: true }, { name: 'Books', section: 'primary', amount: 5000, required: true }, { name: 'Trip', section: 'primary', amount: 9999, required: false }],
  kids: [{ id: 'k1', full_name: 'Amaka Eze', class_name: 'Primary 3', section: 'primary', parents: [{ id: 'p', full_name: 'Mrs Eze', phone: '2348030000001' }] }],
  pays: [
    { id: 'pay1', student_id: 'k1', amount: 40000, method: 'cash', status: 'confirmed', receipt_no: 7, created_at: now, session: '2026/2027', term: 2, proof_path: null, reverse_reason: null },
    { id: 'pay2', student_id: 'k1', amount: 30000, method: 'transfer', status: 'confirmed', receipt_no: 3, created_at: '2026-04-01T10:00:00Z', session: '2025/2026', term: 3, proof_path: null, reverse_reason: null },
    { id: 'pay3', student_id: 'k1', amount: 9000, method: 'cash', status: 'awaiting', receipt_no: null, created_at: now, session: '2026/2027', term: 2, proof_path: null, reverse_reason: null }],
  currentPays: [], rows: [], adjs: [{ id: 'a1', student_id: 'k1', kind: 'discount_percent', value: 10, reason: 'Sibling' }], parts: [], snaps: [], ...over });
const full = (over: object = {}) => { const d = data(over) as { pays: { session: string; term: number }[]; currentPays: unknown[] }; d.currentPays = d.pays.filter((p) => p.session === '2026/2027' && p.term === 2); return d as never; };
beforeEach(() => { insert.mockReset(); del.mockReset(); rpc.mockReset(); }); afterEach(cleanup);

it('invoice: fees, discount, total, only confirmed payments, plan status', async () => {
  const { Invoices } = await import('./MoneyPages');
  render(<Invoices data={full({ parts: [{ due_date: '2020-01-01', percent: 50 }, { due_date: '2099-01-01', percent: 50 }] })} reload={() => {}} />);
  fireEvent.change(screen.getByLabelText('Pupil'), { target: { value: 'k1' } });
  expect(screen.getByText(/Trip \(optional, not charged\)/)).toBeTruthy();
  const doc = document.querySelector('.receipt')!.textContent!;
  expect(doc).toMatch(/Total due this term.*₦76,500/); // 85,000 less 10%
  expect(doc).toMatch(/Balance.*₦36,500/);              // less the 40,000 confirmed this term
  expect(doc).toMatch(/R-0007/); expect(doc).toMatch(/R-0003/); // payments of all terms listed
  expect(doc).not.toMatch(/9,000/);                      // awaiting payment is not shown
  expect(doc).toMatch(/Covered/); expect(doc).toMatch(/Coming up/); // first part (2020) covered by 40,000 >= 50% of 76,500; second is in 2099
});

it('daily collection: totals the chosen day by method', async () => {
  const { DailyCollection } = await import('./MoneyPages');
  render(<DailyCollection data={full()} />);
  expect(document.querySelector('.receipt')!.textContent).toMatch(/Total ₦40,000 from 1 payment/);
  fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2026-04-01' } });
  expect(document.querySelector('.receipt')!.textContent).toMatch(/Total ₦30,000 from 1 payment/);
  fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2001-01-01' } });
  expect(screen.getByText(/No confirmed payments on this day/)).toBeTruthy();
});

it('instalments: refuses a plan that is not 100 percent, saves one that is', async () => {
  const { InstalmentsPage } = await import('./MoneyPages');
  render(<InstalmentsPage data={full()} reload={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: '3 parts' }));
  fireEvent.change(screen.getByLabelText('Part 1 date'), { target: { value: '2027-01-12' } });
  fireEvent.change(screen.getByLabelText('Part 2 date'), { target: { value: '2027-02-09' } });
  fireEvent.change(screen.getByLabelText('Part 3 date'), { target: { value: '2027-03-09' } });
  fireEvent.change(screen.getByLabelText('Part 3 percent'), { target: { value: '10' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save plan' }));
  expect(screen.getByRole('alert').textContent).toMatch(/add up to 90 percent/); expect(rpc).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Part 3 percent'), { target: { value: '20' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save plan' }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith('save_instalments', { p_school: 's1', p_session: '2026/2027', p_term: 2, p_parts: [{ due_date: '2027-01-12', percent: 50 }, { due_date: '2027-02-09', percent: 30 }, { due_date: '2027-03-09', percent: 20 }] }));
});

it('discounts: validates, saves with the term, asks before removing, and works out last term unpaid', async () => {
  const { Adjustments } = await import('./MoneyPages');
  const t1 = { id: 'pay4', student_id: 'k1', amount: 30000, method: 'cash', status: 'confirmed', receipt_no: 2, created_at: '2026-09-20T10:00:00Z', session: '2026/2027', term: 1, proof_path: null, reverse_reason: null };
  const base = data() as { pays: unknown[] };
  render(<Adjustments data={full({ pays: [...base.pays, t1], rows: [{ id: 'k1', due: 76500, paid: 40000, balance: 36500 }] })} reload={() => {}} />);
  fireEvent.change(screen.getByLabelText('Pupil'), { target: { value: 'k1' } });
  expect(screen.getByText('Sibling')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(screen.getByRole('alert').textContent).toMatch(/reason/i); expect(insert).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Value'), { target: { value: '150' } }); fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'x' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect(screen.getByRole('alert').textContent).toMatch(/more than 100/);
  fireEvent.change(screen.getByLabelText('Value'), { target: { value: '25' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  await waitFor(() => expect(insert).toHaveBeenCalledWith({ school_id: 's1', student_id: 'k1', session: '2026/2027', term: 2, kind: 'discount_percent', value: 25, reason: 'x' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove' })); expect(del).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' })); await waitFor(() => expect(del).toHaveBeenCalledWith('a1'));
  fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'brought_forward' } });
  fireEvent.click(screen.getByRole('button', { name: /Work out last term/ }));
  await waitFor(() => expect((screen.getByLabelText('Value') as HTMLInputElement).value).toBe('50000')); // term 1 fee 80,000 less the 30,000 paid in term 1
});
