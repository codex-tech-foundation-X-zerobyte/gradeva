// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

vi.mock('../lib/supabase', () => ({ supabase: {} }));
const SCHOOL = { school: { id: 's1' } }; vi.mock('../auth/SchoolContext', () => ({ useSchool: () => SCHOOL }));
const DATA = {
  info: { name: 'Alpha', current_session: '2026/2027', current_term: 2, payment_methods: { transfer: { enabled: false, accounts: [] }, cash: { enabled: true }, pos: { enabled: false }, note: '' } },
  items: [{ name: 'Tuition', section: 'primary', amount: 85000, required: true }],
  kids: [{ id: 'k1', full_name: 'Amaka', class_name: 'P3', section: 'primary', parents: [] }], pays: [], currentPays: [],
  rows: [{ id: 'k1', due: 76500, paid: 40000, balance: 36500 }], adjs: [{ id: 'a', student_id: 'k1', kind: 'discount_percent', value: 10, reason: 'Sibling' }],
  parts: [{ due_date: '2027-01-12', percent: 50 }, { due_date: '2027-03-09', percent: 50 }] };
vi.mock('./useFeeData', () => ({ useFeeData: () => ({ data: DATA, reload: () => {} }) }));
afterEach(cleanup);

it('the parent fee card adds up: fees, discount, a total that matches the balance, and the payment plan', async () => {
  const { ParentSection } = await import('./ParentPages');
  render(<ParentSection section="Fees" />);
  const text = document.body.textContent!;
  expect(text).toMatch(/Discount \(percent\): Sibling-10%/);
  expect(text).toMatch(/Total₦76,500/); expect(text).not.toMatch(/Total₦85,000/);
  expect(text).toMatch(/Balance₦36,500/);
  expect(text).toMatch(/Part 1: by 12 Jan 2027₦38,250/); expect(text).toMatch(/Part 2: by 9 Mar 2027₦38,250/);
  expect(screen.getByText('Payment plan')).toBeTruthy();
});
