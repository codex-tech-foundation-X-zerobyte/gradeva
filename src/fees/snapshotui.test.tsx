// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ rpc: vi.fn(), insert: vi.fn(), insertError: null as null | object, rpcResult: { data: [{ issued: 2, skipped: 0 }], error: null } as { data: unknown; error: null | { message: string } },
  prevItems: [] as object[], prevAdjs: [] as object[], prevSnaps: [] as object[] }));
vi.mock('../lib/supabase', () => ({ supabase: {
  from: () => ({ insert: (v: unknown) => { h.insert(v); return Promise.resolve({ error: h.insertError }); } }),
  rpc: (...a: unknown[]) => { h.rpc(...a); return Promise.resolve(h.rpcResult); } } }));
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => ({ school: { id: 's1' } }) }));
vi.mock('./api', () => ({ loadFeeItems: async () => h.prevItems, loadAdjustments: async () => h.prevAdjs, loadSnapshots: async () => h.prevSnaps }));

const items = [{ name: 'Tuition', section: 'primary', amount: 50000, required: true }, { name: 'Books', section: 'primary', amount: 8000, required: true }];
const lines = [{ name: 'Tuition', amount: 45000, required: true }, { name: 'Books', amount: 8000, required: true }];
const kid = (id: string, name: string, cls = 'Primary 3', status = 'active') => ({ id, full_name: name, class_name: cls, section: 'primary', status, parents: [] });
const data = (over: object = {}) => ({ info: { name: 'Alpha', current_session: '2026/2027', current_term: 1 }, items, kids: [kid('a', 'Amaka Eze'), kid('b', 'Bayo Ade')], pays: [], currentPays: [], rows: [], adjs: [], parts: [], snaps: [], ...over }) as never;
const snap = (id: string, gross = 53000, cls = 'Primary 3') => ({ student_id: id, class_name: cls, section: 'primary', lines, gross, issued_at: '2026-09-28T10:00:00Z' });
beforeEach(() => { h.rpc.mockReset(); h.insert.mockReset(); h.insertError = null; h.rpcResult = { data: [{ issued: 2, skipped: 0 }], error: null }; h.prevItems = []; h.prevAdjs = []; h.prevSnaps = []; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

// ---------- issuing ----------
it('issuing: before any issue the bursar can issue for everyone, and the result is reported', async () => {
  const { TermInvoices } = await import('./MoneyPages'); const reload = vi.fn();
  render(<TermInvoices data={data()} reload={reload} />);
  expect(screen.getByText(/Not issued yet/)).toBeTruthy(); expect(screen.queryByRole('button', { name: 'Re-issue all' })).toBeNull();
  h.rpcResult = { data: [{ issued: 2, skipped: 1 }], error: null };
  fireEvent.click(screen.getByRole('button', { name: 'Issue invoices for 2 pupils' }));
  await waitFor(() => screen.getByRole('status'));
  expect(h.rpc).toHaveBeenCalledWith('issue_invoices', { p_school: 's1', p_replace: false });
  expect(screen.getByRole('status').textContent).toMatch(/2 invoice\(s\) issued\. 1 skipped because their class has no fees yet\. Add fees for that section/); expect(reload).toHaveBeenCalled();
});
it('issuing: some issued, one missing: add the missing one, and re-issue all only after asking', async () => {
  const { TermInvoices } = await import('./MoneyPages');
  render(<TermInvoices data={data({ snaps: [{ ...snap('a', 58000), lines: [{ name: 'Tuition', amount: 50000, required: true }, { name: 'Books', amount: 8000, required: true }] }] })} reload={() => {}} />);
  expect(screen.getByText(/Issued 28 Sep\w* 2026 for 1 of 2 pupils/)).toBeTruthy();
  const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.click(screen.getByRole('button', { name: 'Re-issue all' })); expect(h.rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Re-issue all' })); await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('issue_invoices', { p_school: 's1', p_replace: true })); expect(ask).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Issue for 1 pupil with none' })); await waitFor(() => expect(h.rpc).toHaveBeenLastCalledWith('issue_invoices', { p_school: 's1', p_replace: false }));
});
it('issuing: a fee change after issue shows a warning with the pupils; no change, no warning', async () => {
  const { TermInvoices } = await import('./MoneyPages');
  const { unmount } = render(<TermInvoices data={data({ snaps: [snap('a'), snap('b')] })} reload={() => {}} />); // issued with tuition 45,000, today 50,000
  expect(screen.getByRole('alert').textContent).toMatch(/2 pupils would now owe a different amount/);
  fireEvent.click(screen.getByRole('button', { name: 'See the 2 pupils' })); expect(screen.getByText('Amaka Eze, Bayo Ade')).toBeTruthy(); unmount();
  const same = [{ ...snap('a', 58000), lines: [{ name: 'Tuition', amount: 50000, required: true }, { name: 'Books', amount: 8000, required: true }] }, { ...snap('b', 58000), lines: [{ name: 'Tuition', amount: 50000, required: true }, { name: 'Books', amount: 8000, required: true }] }];
  render(<TermInvoices data={data({ snaps: same })} reload={() => {}} />); expect(screen.queryByRole('alert')).toBeNull();
});
it('issuing: a refusal is explained in plain words and nothing is claimed', async () => {
  const { TermInvoices } = await import('./MoneyPages');
  h.rpcResult = { data: null, error: { message: 'set up the fee structure for this term first' } };
  render(<TermInvoices data={data()} reload={() => {}} />); fireEvent.click(screen.getByRole('button', { name: /Issue invoices/ }));
  await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toMatch(/fee structure/); expect(screen.queryByRole('status')).toBeNull();
});

// ---------- the invoice itself ----------
it('invoice: an issued invoice shows the issued lines and class, and says what today\'s fees would make it', async () => {
  const { Invoices } = await import('./MoneyPages');
  render(<Invoices data={data({ snaps: [snap('a', 53000, 'Primary 2')] })} reload={() => {}} />);
  fireEvent.change(screen.getByLabelText('Pupil'), { target: { value: 'a' } });
  const art = document.querySelector('article')!;
  expect(art.textContent).toMatch(/Class when issued: Primary 2/); expect(art.textContent).toMatch(/Issued 28 Sep\w* 2026/);
  expect(art.textContent).toMatch(/₦45,000/); expect(art.textContent).not.toMatch(/₦50,000/); // today's tuition is not shown
  expect(art.textContent).toMatch(/Total due this term₦53,000/); expect(art.textContent).toMatch(/Today's fees would make it ₦58,000/);
});
it('invoice: a pupil with no issued invoice shows today\'s fees and says it is not issued', async () => {
  const { Invoices } = await import('./MoneyPages');
  render(<Invoices data={data()} reload={() => {}} />); fireEvent.change(screen.getByLabelText('Pupil'), { target: { value: 'a' } });
  const art = document.querySelector('article')!; expect(art.textContent).toMatch(/Not issued yet/); expect(art.textContent).toMatch(/₦58,000/);
});

// ---------- carry forward ----------
const prevPay = (id: string, amount: number) => ({ id: 'p' + id, student_id: id, amount, status: 'confirmed', method: 'cash', session: '2025/2026', term: 3, receipt_no: 1, created_at: '2026-07-01T10:00:00Z', proof_path: null, reverse_reason: null });
it('carry forward: lists last term\'s unpaid from the issued invoices, including pupils who left, and adds the ticked ones', async () => {
  const { CarryForward } = await import('./MoneyPages'); const reload = vi.fn();
  h.prevSnaps = [snap('a', 58000), snap('b', 40000), snap('c', 50000)];
  render(<CarryForward data={data({ kids: [kid('a', 'Amaka Eze'), kid('b', 'Bayo Ade'), kid('c', 'Gone Kid', 'Primary 5', 'withdrawn')], pays: [prevPay('a', 40000), prevPay('b', 40000)] })} reload={reload} />);
  await waitFor(() => screen.getByText('Gone Kid'));
  expect(screen.getByText(/Left school. Still owes, stays visible/)).toBeTruthy(); expect(screen.getByText(/Based on the invoices issued for last term/)).toBeTruthy();
  expect(screen.queryByText('Bayo Ade')).toBeNull(); // paid in full
  expect(screen.getByText(/3 selected|2 selected/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Carry forward Gone Kid'));
  fireEvent.click(screen.getByRole('button', { name: 'Add 1 balance' }));
  await waitFor(() => screen.getByRole('status'));
  expect(h.insert).toHaveBeenCalledWith([{ school_id: 's1', student_id: 'a', session: '2026/2027', term: 1, kind: 'brought_forward', value: 18000, reason: 'Unpaid from 2025/2026 term 3' }]);
  expect(reload).toHaveBeenCalled();
});
it('carry forward: with no issued invoice the rows are marked Estimated and start unticked', async () => {
  const { CarryForward } = await import('./MoneyPages');
  h.prevItems = [{ name: 'Tuition', section: 'primary', amount: 60000, required: true }];
  render(<CarryForward data={data({ pays: [prevPay('a', 10000)] })} reload={() => {}} />);
  await waitFor(() => screen.getAllByText('Estimated'));
  expect((screen.getByLabelText('Carry forward Amaka Eze') as HTMLInputElement).checked).toBe(false);
  expect((screen.getByRole('button', { name: 'Add 0 balances' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByLabelText('Carry forward Amaka Eze')); expect((screen.getByRole('button', { name: 'Add 1 balance' }) as HTMLButtonElement).disabled).toBe(false);
});
it('carry forward: pupils who already have a balance this term are skipped and the page says so; a failed insert changes nothing', async () => {
  const { CarryForward } = await import('./MoneyPages');
  h.prevSnaps = [snap('a', 58000), snap('b', 40000)];
  render(<CarryForward data={data({ adjs: [{ student_id: 'a', kind: 'brought_forward', value: 100, reason: 'x' }] })} reload={() => {}} />);
  await waitFor(() => screen.getByText('Bayo Ade')); expect(screen.queryByText('Amaka Eze')).toBeNull(); expect(screen.getByText(/1 pupil already has a balance brought forward this term and is skipped/)).toBeTruthy();
  h.insertError = { message: 'denied' }; fireEvent.click(screen.getByRole('button', { name: 'Add 1 balance' }));
  await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toMatch(/Nothing was changed/); expect(screen.queryByRole('status')).toBeNull();
});
it('carry forward: nobody owing says so instead of showing an empty table', async () => {
  const { CarryForward } = await import('./MoneyPages');
  render(<CarryForward data={data()} reload={() => {}} />); await waitFor(() => screen.getByText(/Nobody has unpaid fees from last term/)); expect(screen.queryByRole('table')).toBeNull();
});

it('issuing: pupils skipped because their section has no fees are named, with what it means; a pupil who left is not named', async () => {
  const { TermInvoices } = await import('./MoneyPages'); const sec = (id: string, name: string, status = 'active') => ({ ...kid(id, name, 'JSS 1', status), section: 'secondary' });
  h.rpcResult = { data: [{ issued: 2, skipped: 2 }], error: null };
  render(<TermInvoices data={data({ kids: [kid('a', 'Amaka Eze'), sec('c', 'Chidi Obi'), sec('d', 'Dayo Bello'), sec('e', 'Ebuka Left', 'left')] })} reload={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /^Issue invoices for/ })); await waitFor(() => screen.getByRole('status'));
  const t = screen.getByRole('status').textContent!; expect(t).toMatch(/2 skipped \(Chidi Obi, Dayo Bello\) because/); expect(t).not.toMatch(/Ebuka/); expect(t).toMatch(/keep the invoice they had, with their old class/);
});
