// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const h = vi.hoisted(() => ({ rpc: vi.fn(), rpcResult: { data: null, error: null } as { data: unknown; error: null | { message: string } }, reload: vi.fn(), data: null as unknown,
  prevItems: [] as object[], prevAdjs: [] as object[], prevSnaps: [] as object[] }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => { h.rpc(...a); return Promise.resolve(h.rpcResult); } } }));
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => ({ school: { id: 's1' } }) }));
vi.mock('../fees/useFeeData', () => ({ useFeeData: () => ({ data: h.data, reload: h.reload }) }));
vi.mock('../fees/api', () => ({ loadFeeItems: async () => h.prevItems, loadAdjustments: async () => h.prevAdjs, loadSnapshots: async () => h.prevSnaps }));
vi.mock('../fees/FeeEditor', () => ({ FeeEditor: () => <div>FEE EDITOR</div> }));
vi.mock('../fees/MoneyPages', () => ({ InstalmentsPage: () => <div>INSTALMENTS PAGE</div>, TermInvoices: () => <div>TERM INVOICES</div>, CarryForward: () => <div>CARRY FORWARD</div> }));

const item = (name: string, amount = 1000) => ({ name, section: 'primary', amount, required: true });
const kid = (id: string, name: string, status = 'active') => ({ id, full_name: name, class_name: 'Primary 3', section: 'primary', status, parents: [] });
const base = (over: object = {}) => ({ info: { current_session: '2026/2027', current_term: 1 }, items: [], kids: [kid('a', 'Amaka'), kid('b', 'Bayo')], pays: [], adjs: [], parts: [], snaps: [], rows: [], ...over });
beforeEach(() => { h.rpc.mockReset(); h.reload.mockReset(); h.rpcResult = { data: null, error: null }; h.prevItems = []; h.prevAdjs = []; h.prevSnaps = []; h.data = base(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const open = async () => { const { StartTerm } = await import('./StartTerm'); render(<StartTerm />); };

it('shows the current and the next term and what starting does', async () => {
  await open();
  expect(screen.getAllByText('2026/2027, term 1').length).toBeGreaterThan(0); expect(screen.getByText('2026/2027, term 2')).toBeTruthy();
  expect(screen.getByText(/stay exactly as they are/)).toBeTruthy(); expect(screen.getByRole('button', { name: 'Start term 2' })).toBeTruthy();
});
it('after term 3 the next term is term 1 of the next session, with a reminder to promote pupils first', async () => {
  h.data = base({ info: { current_session: '2026/2027', current_term: 3 } }); await open();
  expect(screen.getByText('2027/2028, term 1')).toBeTruthy(); expect(screen.getByText(/Promote the pupils first under Promotion/)).toBeTruthy(); expect(screen.getByRole('button', { name: 'Start term 1' })).toBeTruthy();
});
it('mid-session there is no promotion reminder', async () => { await open(); expect(screen.queryByText(/Promote the pupils first/)).toBeNull(); });
it('starting asks first; cancelling changes nothing; confirming sends exactly the next term and the dates', async () => {
  await open(); const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.change(screen.getByLabelText('Term starts'), { target: { value: '2027-01-08' } }); fireEvent.change(screen.getByLabelText('Term ends'), { target: { value: '2027-03-26' } });
  fireEvent.click(screen.getByRole('button', { name: 'Start term 2' })); expect(h.rpc).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Start term 2' }));
  await waitFor(() => screen.getByRole('status'));
  expect(h.rpc).toHaveBeenCalledWith('start_new_term', { p_school: 's1', p_session: '2026/2027', p_term: 2, p_starts: '2027-01-08', p_ends: '2027-03-26' });
  expect(screen.getByRole('status').textContent).toMatch(/Term 2 has started/); expect(h.reload).toHaveBeenCalled(); expect(ask.mock.calls[0][0]).toMatch(/records of term 1 stay as they are/);
});
it('dates are optional, and an end before the start is refused before anything is sent', async () => {
  await open(); vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(screen.getByRole('button', { name: 'Start term 2' })); await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('start_new_term', expect.objectContaining({ p_starts: null, p_ends: null })));
  h.rpc.mockReset(); fireEvent.change(screen.getByLabelText('Term starts'), { target: { value: '2027-03-01' } }); fireEvent.change(screen.getByLabelText('Term ends'), { target: { value: '2027-02-01' } });
  fireEvent.click(screen.getByRole('button', { name: 'Start term 2' })); expect(screen.getByRole('alert').textContent).toMatch(/cannot end before it starts/); expect(h.rpc).not.toHaveBeenCalled();
});
it('if someone else already moved the term the proprietor is told, and success is not claimed', async () => {
  h.rpcResult = { data: null, error: { message: 'the term has already changed, reload the page and check' } }; await open(); vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(screen.getByRole('button', { name: 'Start term 2' })); await waitFor(() => screen.getByRole('alert'));
  expect(screen.getByRole('alert').textContent).toMatch(/already changed/); expect(screen.queryByRole('status')).toBeNull();
});
it('with no session or term set it asks the proprietor to set them first and offers no start button', async () => {
  h.data = base({ info: { current_session: null, current_term: null } }); await open(); expect(screen.getByText(/Set the current session and term first/)).toBeTruthy(); expect(screen.queryByRole('button', { name: /Start term/ })).toBeNull();
});

// ---------- checklist ----------
const step = (title: RegExp) => screen.getByText(title).closest('div[style]')!.parentElement as HTMLElement;
it('checklist: with no fees it offers to copy last term\'s fees, and copying calls the database and refreshes', async () => {
  h.prevItems = [item('Tuition'), item('Books')]; await open();
  const copy = await screen.findByRole('button', { name: 'Copy 2 fee items' }); expect(screen.getByText(/every pupil owes ₦0/)).toBeTruthy();
  h.rpcResult = { data: 2, error: null }; fireEvent.click(copy); await waitFor(() => screen.getByRole('status'));
  expect(h.rpc).toHaveBeenCalledWith('copy_fees_from_previous', { p_school: 's1' }); expect(screen.getByRole('status').textContent).toBe('2 fee item(s) copied from last term.'); expect(h.reload).toHaveBeenCalled();
});
it('checklist: last term had no fees to copy, so there is no copy button and the page says to set them by hand', async () => {
  await open(); await waitFor(() => screen.getByText(/last term has none to copy/)); expect(screen.queryByRole('button', { name: /^Copy \d/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Set fees by hand' })); expect(screen.getByText('FEE EDITOR')).toBeTruthy();
});
it('checklist: fees set means the step is done and invoices can be opened; with no fees invoices are blocked', async () => {
  await open(); expect((screen.getByRole('button', { name: 'Open Invoices' }) as HTMLButtonElement).disabled).toBe(true); expect(screen.getByText('Copy or set the fees first.')).toBeTruthy(); cleanup();
  h.data = base({ items: [item('Tuition')] }); await open(); expect(screen.getByText('1 fee items are set for this term.')).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Open Invoices' }) as HTMLButtonElement).disabled).toBe(false); expect(screen.getByText('0 of 2 pupils have a term 1 invoice.')).toBeTruthy();
});
it('checklist: invoices step is done only when everyone in school has one', async () => {
  const snap = (id: string) => ({ student_id: id, class_name: 'Primary 3', section: 'primary', lines: [{ name: 'Tuition', amount: 1000, required: true }], gross: 1000, issued_at: '2026-09-28T10:00:00Z' });
  h.data = base({ items: [item('Tuition')], snaps: [snap('a')] }); await open(); expect(within(step(/Issue the invoices/)).getByText(/to do/)).toBeTruthy(); cleanup();
  h.data = base({ items: [item('Tuition')], snaps: [snap('a'), snap('b')] }); await open(); expect(within(step(/Issue the invoices/)).getByText(/\(done\)/)).toBeTruthy();
});
it('checklist: carry-forward shows how many owe and how much, from last term\'s issued invoices; done when nobody owes', async () => {
  h.prevSnaps = [{ student_id: 'a', class_name: 'Primary 3', section: 'primary', lines: [], gross: 40000, issued_at: '2026-04-01T10:00:00Z' }, { student_id: 'b', class_name: 'Primary 3', section: 'primary', lines: [], gross: 30000, issued_at: '2026-04-01T10:00:00Z' }];
  h.data = base({ info: { current_session: '2026/2027', current_term: 2 }, pays: [{ student_id: 'a', amount: 10000, status: 'confirmed', session: '2026/2027', term: 1 }] });
  await open(); await waitFor(() => screen.getByText('2 pupils owe ₦60,000 from last term.')); expect(within(step(/Carry forward unpaid fees/)).getByText(/to do/)).toBeTruthy(); cleanup();
  h.prevSnaps = []; h.data = base({ info: { current_session: '2026/2027', current_term: 2 } }); await open(); await waitFor(() => screen.getByText('Nobody has unpaid fees left to carry forward.')); expect(within(step(/Carry forward unpaid fees/)).getByText(/\(done\)/)).toBeTruthy();
});
it('checklist: each action opens its screen inside the page, one at a time', async () => {
  h.data = base({ items: [item('Tuition')] }); await open();
  fireEvent.click(screen.getByRole('button', { name: 'Open Instalments' })); expect(screen.getByText('INSTALMENTS PAGE')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Open Invoices' })); expect(screen.getByText('TERM INVOICES')).toBeTruthy(); expect(screen.queryByText('INSTALMENTS PAGE')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Review and add' })); expect(screen.getByText('CARRY FORWARD')).toBeTruthy(); expect(screen.queryByText('TERM INVOICES')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Close' })); expect(screen.queryByText('CARRY FORWARD')).toBeNull();
});
it('checklist: a payment plan already set shows as done', async () => {
  h.data = base({ parts: [{ due_date: '2027-01-20', percent: 50 }, { due_date: '2027-02-20', percent: 50 }] }); await open(); expect(screen.getByText('2 parts are set.')).toBeTruthy(); expect(within(step(/Set the payment plan dates/)).getByText(/\(done\)/)).toBeTruthy();
});
