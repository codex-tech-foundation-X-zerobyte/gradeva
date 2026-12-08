// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fakeDb, type Fake } from '../testing/fakeDb';

const h = vi.hoisted(() => ({ school: { id: 's1', name: 'Greenfield' }, db: null as unknown as Fake, rpc: vi.fn(), invoke: vi.fn(), open: true, rpcError: null as null | { message: string }, results: {} as Record<string, { data: unknown; error: unknown }> }));
vi.mock('../lib/supabase', () => ({ supabase: { from: (t: string) => (h.db.client.from as (t: string) => unknown)(t),
  rpc: (n: string, a: unknown) => { h.rpc(n, a); if (n === 'subaccounts_open') return Promise.resolve({ data: h.open, error: null }); return Promise.resolve({ data: null, error: h.rpcError }); },
  functions: { invoke: (n: string, o: { body: { action?: string } }) => { h.invoke(n, o); return Promise.resolve(h.results[o.body.action ?? ''] ?? { data: {}, error: null }); } } } }));
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => ({ school: h.school }) }));
beforeEach(() => { h.db = fakeDb({ payout_accounts: [], platform_settings: [], packs: [], plans: [] }); h.rpc.mockReset(); h.invoke.mockReset(); h.open = true; h.rpcError = null;
  h.results = { banks: { data: { banks: [{ name: 'GTBank', code: '058' }, { name: 'Access Bank', code: '044' }] }, error: null } }; });
afterEach(cleanup);
const card = async () => { const { PayoutCard } = await import('./PayoutCard'); render(<PayoutCard />); };

it('payout card: while Gradeva has not opened it, the school sees "coming soon" and no form', async () => {
  h.open = false; await card(); await waitFor(() => screen.getByText(/Coming soon/)); expect(screen.queryByLabelText('Account number')).toBeNull(); expect(h.invoke).not.toHaveBeenCalled();
});
it('payout card: when open, bad details are refused on the screen and nothing is sent', async () => {
  await card(); await waitFor(() => screen.getByRole('option', { name: 'GTBank' }));
  fireEvent.click(screen.getByRole('button', { name: 'Send request' })); expect(screen.getByRole('alert').textContent).toBe('Choose your bank.');
  fireEvent.change(screen.getByLabelText('Bank'), { target: { value: '058' } }); fireEvent.click(screen.getByRole('button', { name: 'Send request' })); expect(screen.getByRole('alert').textContent).toMatch(/exactly 10 digits/);
  fireEvent.change(screen.getByLabelText('Account number'), { target: { value: '01234abc567890' } }); expect((screen.getByLabelText('Account number') as HTMLInputElement).value).toBe('0123456789'); // letters are dropped as typed, length capped
  fireEvent.click(screen.getByRole('button', { name: 'Send request' })); expect(screen.getByRole('alert').textContent).toMatch(/Write the name/);
  expect(h.rpc.mock.calls.some((c) => c[0] === 'request_payout_account')).toBe(false);
});
it('payout card: a good request is sent with the bank name from the list, and the form is cleared', async () => {
  await card(); await waitFor(() => screen.getByRole('option', { name: 'GTBank' }));
  fireEvent.change(screen.getByLabelText('Bank'), { target: { value: '058' } }); fireEvent.change(screen.getByLabelText('Account number'), { target: { value: '0123456789' } }); fireEvent.change(screen.getByLabelText('Name on the account'), { target: { value: 'Greenfield School' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send request' })); await waitFor(() => screen.getByRole('status'));
  expect(h.rpc).toHaveBeenCalledWith('request_payout_account', { p_school: 's1', p_bank_code: '058', p_bank_name: 'GTBank', p_account_number: '0123456789', p_account_name: 'Greenfield School' }); expect((screen.getByLabelText('Account number') as HTMLInputElement).value).toBe('');
});
it('payout card: shows the account masked while waiting and when active, and an active one cannot be edited', async () => {
  h.db.store.payout_accounts = [{ school_id: 's1', status: 'requested', bank_name: 'GTBank', account_number: '0123456789', account_name: 'Greenfield', reject_reason: null }]; await card();
  await waitFor(() => screen.getByText(/Waiting for Gradeva to check GTBank, \*\*\*\*\*\*6789/)); expect(screen.queryByText(/0123456789/)).toBeNull(); cleanup();
  h.db.store.payout_accounts[0].status = 'active'; await card(); await waitFor(() => screen.getByText(/settled to GTBank, \*\*\*\*\*\*6789/)); expect(screen.queryByLabelText('Account number')).toBeNull();
});
it('payout card: a rejected request shows the reason and lets the school fix it', async () => {
  h.db.store.payout_accounts = [{ school_id: 's1', status: 'rejected', bank_name: 'GTBank', account_number: '0123456789', account_name: 'X', reject_reason: 'Name does not match' }]; await card();
  await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toMatch(/Name does not match/); expect(screen.getByLabelText('Account number')).toBeTruthy();
});
it('payout card: the database refusing (not the proprietor, or not open) gives a plain message', async () => {
  h.rpcError = { message: 'only the proprietor can do that' }; await card(); await waitFor(() => screen.getByRole('option', { name: 'GTBank' }));
  fireEvent.change(screen.getByLabelText('Bank'), { target: { value: '058' } }); fireEvent.change(screen.getByLabelText('Account number'), { target: { value: '0123456789' } }); fireEvent.change(screen.getByLabelText('Name on the account'), { target: { value: 'Greenfield' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send request' })); await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toMatch(/Only the proprietor can/);
});

it('admin: approve is offered, a name mismatch shows the bank\'s answer and only then offers Approve anyway; reject needs a reason', async () => {
  h.db.store.payout_accounts = [{ school_id: 's1', status: 'requested', bank_name: 'GTBank', account_number: '0123456789', account_name: 'Adaeze Nwosu', schools: { name: 'Greenfield' }, requested_at: 'x' }];
  h.results.approve = { data: { error: 'The bank says this account belongs to "KELECHI OBI"', bank_name: 'KELECHI OBI' }, error: null };
  const { PayoutRequests } = await import('../admin/AdminPages'); render(<PayoutRequests canEdit />); await waitFor(() => screen.getByText('Greenfield'));
  expect(screen.queryByRole('button', { name: 'Approve anyway' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Approve' })); await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toMatch(/KELECHI OBI/);
  expect(h.invoke).toHaveBeenLastCalledWith('paystack-subaccount', { body: { action: 'approve', school_id: 's1' } });
  h.results.approve = { data: { ok: true }, error: null }; fireEvent.click(screen.getByRole('button', { name: 'Approve anyway' })); await waitFor(() => screen.getByRole('status'));
  expect(h.invoke).toHaveBeenLastCalledWith('paystack-subaccount', { body: { action: 'approve', school_id: 's1', override: true } });
  vi.spyOn(window, 'prompt').mockReturnValue('   '); fireEvent.click(screen.getByRole('button', { name: 'Reject' })); expect(h.invoke.mock.calls.filter((c) => (c[1] as { body: { action: string } }).body.action === 'reject')).toHaveLength(0);
  vi.spyOn(window, 'prompt').mockReturnValue('Name does not match'); fireEvent.click(screen.getByRole('button', { name: 'Reject' })); await waitFor(() => expect(h.invoke).toHaveBeenLastCalledWith('paystack-subaccount', { body: { action: 'reject', school_id: 's1', reason: 'Name does not match' } }));
});
it('admin: a viewer who cannot edit sees the requests but no buttons', async () => {
  h.db.store.payout_accounts = [{ school_id: 's1', status: 'requested', bank_name: 'GTBank', account_number: '0123456789', account_name: 'X', schools: { name: 'Greenfield' }, requested_at: 'x' }];
  const { PayoutRequests } = await import('../admin/AdminPages'); render(<PayoutRequests canEdit={false} />); await waitFor(() => screen.getByText('Greenfield')); expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
});
it('admin: AI cannot be switched on without a price, a bad price is refused, and a good save writes all three settings', async () => {
  const upserts: unknown[] = []; const real = h.db.client.from;
  h.db.client.from = (t: string) => { const b = (real as (t: string) => Record<string, unknown>)(t); const orig = b.upsert as (p: unknown, o?: unknown) => unknown; b.upsert = (p: unknown, o?: unknown) => { if (t === 'platform_settings') upserts.push(p); return orig(p, o); }; return b; };
  const { PacksAndCommission } = await import('../admin/AdminPages'); render(<PacksAndCommission canEdit />); await waitFor(() => screen.getByLabelText('Switch AI on'));
  fireEvent.click(screen.getByLabelText('Switch AI on')); fireEvent.click(screen.getByRole('button', { name: /Save packs/ })); await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toMatch(/price above zero/); expect(upserts).toHaveLength(0);
  fireEvent.change(screen.getByLabelText('AI price per 1,000 tokens'), { target: { value: '-3' } }); fireEvent.click(screen.getByRole('button', { name: /Save packs/ })); await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/for example 2.5/)); expect(upserts).toHaveLength(0);
  fireEvent.change(screen.getByLabelText('AI price per 1,000 tokens'), { target: { value: '2.5' } }); fireEvent.click(screen.getByLabelText('Open Paystack subaccounts')); fireEvent.click(screen.getByRole('button', { name: /Save packs/ })); await waitFor(() => screen.getByRole('status'));
  expect(upserts).toContainEqual([{ key: 'ai_enabled', value: 'true' }, { key: 'ai_price_per_1k_tokens', value: '2.5' }, { key: 'paystack_subaccounts_on', value: 'true' }]);
});
