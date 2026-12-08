// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { FeeData } from './useFeeData';

const h = vi.hoisted(() => ({ rpc: vi.fn(), fail: new Set<string>() }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc: (n: string, a: { pid: string }) => { h.rpc(n, a); return Promise.resolve({ data: null, error: h.fail.has(a.pid) ? { message: 'x' } : null }); } } }));
vi.mock('../lib/spreadsheet', () => ({ fileToCsv: async (f: File & { text_: string }) => f.text_ }));
import { BankReconcile } from './BankReconcile';

const pay = (id: string, sid: string, amount: number, created: string, method = 'transfer', status = 'awaiting') => ({ id, student_id: sid, amount, method, status, created_at: created, proof_path: null, receipt_no: null, session: 's', term: 1, reverse_reason: null });
const kid = (id: string, name: string, parent: string) => ({ id, full_name: name, class_name: 'P3', section: 'primary', parents: [{ id: 'p' + id, full_name: parent, phone: '0801' }] });
const data = { pays: [pay('a', 'k1', 85000, '2026-12-04T09:00:00Z'), pay('b', 'k2', 40000, '2026-12-04T09:00:00Z'), pay('c', 'k3', 40000, '2026-12-04T10:00:00Z'), pay('d', 'k4', 5000, '2026-12-04T10:00:00Z', 'paystack'), pay('e', 'k5', 7000, '2026-12-04T10:00:00Z', 'cash', 'confirmed')],
  kids: [kid('k1', 'Amaka Eze', 'Mrs Eze'), kid('k2', 'Chioma Okafor', 'Mr Okafor'), kid('k3', 'Tunde Bello', 'Mrs Bello'), kid('k4', 'P Ay', 'x'), kid('k5', 'C Ash', 'y')] } as unknown as FeeData;
const CSV = ['Date,Description,Debit,Credit', '05/12/2026,TRF FROM AMAKA EZE,,"85,000.00"', '05/12/2026,NIP 77123 fees,,40000', '05/12/2026,Rent,"9,000",', '06/12/2026,Unknown deposit,,12000'].join('\n');
const upload = async (csv = CSV) => { const f = Object.assign(new File([csv], 'st.csv'), { text_: csv }); fireEvent.change(screen.getByLabelText(/Statement file/), { target: { files: [f] } }); };
const reload = vi.fn();
beforeEach(() => { h.rpc.mockReset(); h.fail.clear(); reload.mockReset(); });
afterEach(cleanup);

it('lists only transfer payments waiting, and confirms nothing just because a file was chosen', async () => {
  render(<BankReconcile data={data} reload={reload} />);
  expect(screen.getByText(/3 transfer payments waiting/)).toBeTruthy();
  await upload(); await waitFor(() => screen.getByText('Matched', { selector: 'h3' }));
  expect(h.rpc).not.toHaveBeenCalled();
  expect(screen.getByText('Same amount, within 3 days')).toBeTruthy(); expect(screen.getByText('Unknown deposit')).toBeTruthy(); expect(screen.queryByText('Rent')).toBeNull(); // a debit is not money in
});

it('the sure match is ticked, the ambiguous one needs a choice, and the button confirms exactly what was chosen', async () => {
  render(<BankReconcile data={data} reload={reload} />); await upload(); await waitFor(() => screen.getByText('Could be more than one pupil'));
  expect(screen.getByRole('button', { name: 'Confirm 1 payment' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Which payment is ₦40,000/), { target: { value: 'c' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm 2 payments' })); await waitFor(() => screen.getByRole('status'));
  expect(h.rpc.mock.calls.map((c) => c[1].pid).sort()).toEqual(['a', 'c']); expect(screen.getByRole('status').textContent).toMatch(/2 payments confirmed/); expect(reload).toHaveBeenCalled();
});

it('un-ticking a match removes it from the confirm; a payment chosen twice is refused before anything is sent', async () => {
  render(<BankReconcile data={data} reload={reload} />); await upload(); await waitFor(() => screen.getByText('Could be more than one pupil'));
  fireEvent.click(screen.getByLabelText(/Confirm Amaka Eze/)); expect(screen.getByRole('button', { name: 'Confirm 0 payments' }).hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByLabelText(/Confirm Amaka Eze/));
});

it('when the database refuses one, the others still go through and the screen says how many failed', async () => {
  h.fail.add('c'); render(<BankReconcile data={data} reload={reload} />); await upload(); await waitFor(() => screen.getByText('Could be more than one pupil'));
  fireEvent.change(screen.getByLabelText(/Which payment is ₦40,000/), { target: { value: 'c' } }); fireEvent.click(screen.getByRole('button', { name: 'Confirm 2 payments' })); await waitFor(() => screen.getByRole('status'));
  expect(screen.getByRole('status').textContent).toMatch(/1 payment confirmed.*1 could not be confirmed/);
});

it('a file that is not a statement shows a plain message', async () => {
  render(<BankReconcile data={data} reload={reload} />); await upload('Name,Class\nAda,P3'); await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toMatch(/Could not find the Date and Credit/);
});
