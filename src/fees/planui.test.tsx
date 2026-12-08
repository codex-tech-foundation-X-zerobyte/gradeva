// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const h = vi.hoisted(() => ({ invoke: vi.fn(), rpc: vi.fn(), insert: vi.fn(), rpcFail: new Set<number>(), calls: 0, feeData: null as unknown }));
vi.mock('../lib/supabase', () => {
  const chain: Record<string, unknown> = {};
  for (const m of ['eq', 'order', 'range', 'select']) chain[m] = () => chain;
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: [], count: 0 }).then(res);
  return { supabase: { functions: { invoke: (...a: unknown[]) => h.invoke(...a) }, rpc: (...a: unknown[]) => { h.rpc(...a); const n = h.calls++; return Promise.resolve(h.rpcFail.has(n) ? { data: null, error: { message: 'x' } } : { data: 1, error: null }); },
    from: () => ({ select: () => chain, insert: (v: unknown) => { h.insert(v); return Promise.resolve({ error: null }); } }) } };
});
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => ({ school: { id: 's1', name: 'Greenfield' } }) }));
vi.mock('./useFeeData', () => ({ useFeeData: () => ({ data: h.feeData, reload: () => {} }) }));

const parts = [{ due_date: '2026-10-12', percent: 25 }, { due_date: '2026-11-09', percent: 25 }, { due_date: '2026-12-07', percent: 25 }, { due_date: '2027-01-11', percent: 25 }];
const kid = (id: string, full_name: string, phone: string | null = '2348030000001', status = 'active') => ({ id, full_name, class_name: 'Primary 3', section: 'primary', status, parents: phone ? [{ id: 'p' + id, full_name: 'P', phone }] : [] });
const bal = (id: string, due: number, paid: number) => ({ id, due, paid, balance: due - paid });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
  h.invoke.mockReset().mockResolvedValue({ data: { error: 'Paystack busy' }, error: null }); h.rpc.mockReset(); h.insert.mockReset(); h.rpcFail.clear(); h.calls = 0;
  h.feeData = { info: { current_session: '2026/2027', current_term: 1 }, parts, kids: [kid('A', 'Amaka Eze'), kid('B', 'Bayo Ade'), kid('C', 'Chidi Okoro'), kid('D', 'Ada Gone', null, 'withdrawn')],
    rows: [bal('A', 40000, 12000), bal('B', 40000, 30000), bal('C', 40000, 0), bal('D', 20000, 0)] };
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

// ---------- parent: pay online ----------
async function openPay(over: Partial<{ due: number; paid: number; parts: unknown[] }> = {}) {
  const { PayOnline } = await import('./PayOnline');
  render(<PayOnline studentId="k1" due={over.due ?? 40000} paid={over.paid ?? 12000} parts={(over.parts ?? parts) as never} onPaid={() => {}} />);
}
it('pay online: offers due now, the next part, the full balance and another amount, with what is due now chosen', async () => {
  await openPay();
  expect((screen.getByLabelText('What is due now') as HTMLInputElement).checked).toBe(true);
  expect(screen.getByText(/Part 2 was due on 9 Nov/)).toBeTruthy(); expect(screen.getByText(/Part 3, due 7 Dec/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Pay ₦8,000 with Paystack' })).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Up to the next part')); expect(screen.getByRole('button', { name: 'Pay ₦18,000 with Paystack' })).toBeTruthy();
  fireEvent.click(screen.getByLabelText('The full balance')); expect(screen.getByRole('button', { name: 'Pay ₦28,000 with Paystack' })).toBeTruthy();
});
it('pay online: the chosen amount, and only that, is sent for the right pupil', async () => {
  await openPay(); fireEvent.click(screen.getByLabelText('Up to the next part')); fireEvent.click(screen.getByRole('button', { name: /Pay ₦18,000/ }));
  await waitFor(() => expect(h.invoke).toHaveBeenCalled());
  expect(h.invoke.mock.calls[0][0]).toBe('paystack-pay'); expect(h.invoke.mock.calls[0][1].body).toMatchObject({ student_id: 'k1', amount: 18000 });
  await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toBe('Paystack busy');
});
it('pay online: another amount is checked against the balance before anything is sent', async () => {
  await openPay(); fireEvent.click(screen.getByLabelText('Another amount'));
  const box = screen.getByLabelText('Amount to pay'); const go = () => fireEvent.click(screen.getByRole('button', { name: /Pay|Opening/ }));
  fireEvent.change(box, { target: { value: '30000' } }); go(); expect(screen.getByRole('alert').textContent).toMatch(/more than your balance of ₦28,000/);
  fireEvent.change(box, { target: { value: '50' } }); go(); expect(screen.getByRole('alert').textContent).toMatch(/at least ₦100/);
  fireEvent.change(box, { target: { value: 'abc' } }); expect((screen.getByRole('button', { name: /Pay/ }) as HTMLButtonElement).disabled).toBe(true);
  expect(h.invoke).not.toHaveBeenCalled();
  fireEvent.change(box, { target: { value: '₦5,000' } }); go(); await waitFor(() => expect(h.invoke.mock.calls[0][1].body.amount).toBe(5000));
});
it('pay online: with no payment plan there is just the full balance and another amount', async () => {
  await openPay({ parts: [] }); expect(screen.queryByLabelText('What is due now')).toBeNull(); expect(screen.queryByLabelText('Up to the next part')).toBeNull();
  expect((screen.getByLabelText('The full balance') as HTMLInputElement).checked).toBe(true); expect(screen.getByRole('button', { name: 'Pay ₦28,000 with Paystack' })).toBeTruthy();
});
it('pay online: nothing owed, or under ₦100, shows a message and no pay button', async () => {
  await openPay({ paid: 40000 }); expect(screen.getByText('Nothing is owed this term.')).toBeTruthy(); expect(screen.queryByRole('button')).toBeNull(); cleanup();
  await openPay({ paid: 39950 }); expect(screen.getByText(/below the online minimum of ₦100/)).toBeTruthy(); expect(screen.queryByRole('button')).toBeNull();
});

// ---------- bursar: reminders ----------
async function openMessages() { const { Messages } = await import('./Messages'); render(<Messages />); await waitFor(() => screen.getByRole('group', { name: 'Who to remind' })); }
const tab = (label: RegExp) => within(screen.getByRole('group', { name: 'Who to remind' })).getByRole('button', { name: label });
it('reminders: three audiences with counts, overdue first, pupils who left included', async () => {
  await openMessages();
  expect(tab(/Overdue now/).textContent).toBe('Overdue now (3)'); expect(tab(/Due within 7 days/).textContent).toBe('Due within 7 days (3)'); expect(tab(/Everyone/).textContent).toBe('Everyone with a balance (4)');
  expect(tab(/Overdue now/).getAttribute('aria-pressed')).toBe('true');
  const rows = screen.getAllByRole('row').slice(1).filter((r) => r.querySelector('a, td[colspan]') || r.textContent?.includes('Primary 3'));
  expect(rows[0].textContent).toMatch(/Chidi Okoro.*₦20,000/); expect(screen.getByText('Ada Gone')).toBeTruthy();
  expect(screen.getByText(/Pupils who left are included/)).toBeTruthy();
});
it('reminders: the message is filled in for the first parent in the preview, and each audience has its own wording', async () => {
  await openMessages();
  expect(screen.getByText(/Preview for Chidi Okoro/).parentElement!.textContent).toMatch(/₦20,000 of Chidi Okoro's school fees was due and is not yet paid/);
  fireEvent.click(tab(/Due within 7 days/));
  expect(screen.getByText(/Preview for Chidi Okoro/).parentElement!.textContent).toMatch(/₦30,000 of Chidi Okoro's school fees is due on 7 Dec/);
  fireEvent.click(tab(/Everyone/)); expect(screen.getByText(/Preview for Chidi Okoro/).parentElement!.textContent).toMatch(/Chidi Okoro has an outstanding balance of ₦40,000/);
});
it('reminders: a personal message goes to each parent separately with their own amount', async () => {
  await openMessages(); fireEvent.click(screen.getByRole('button', { name: 'Send 3 reminders in the app' }));
  await waitFor(() => screen.getByRole('status')); expect(screen.getByRole('status').textContent).toBe('Sent to the parents of 3 pupils.');
  expect(h.rpc).toHaveBeenCalledTimes(3);
  const sent = h.rpc.mock.calls.map((c) => c[1] as { p_students: string[]; p_message: string }); expect(sent.map((s) => s.p_students)).toEqual([['C'], ['D'], ['A']]);
  expect(sent[0].p_message).toMatch(/₦20,000 of Chidi Okoro/); expect(sent[2].p_message).toMatch(/₦8,000 of Amaka Eze/); expect(sent.every((s) => !s.p_message.includes('{'))).toBe(true);
});
it('reminders: a message with no blanks goes out in one call to everyone', async () => {
  await openMessages(); fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'School fees reminder. Please pay.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send 3 reminders in the app' })); await waitFor(() => screen.getByRole('status'));
  expect(h.rpc).toHaveBeenCalledTimes(1); expect((h.rpc.mock.calls[0][1] as { p_students: string[] }).p_students).toEqual(['C', 'D', 'A']);
});
it('reminders: if some fail the bursar is told how many, and success is not claimed', async () => {
  h.rpcFail.add(1); await openMessages(); fireEvent.click(screen.getByRole('button', { name: 'Send 3 reminders in the app' }));
  await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toBe('1 reminder could not be sent. 2 went out.'); expect(screen.queryByRole('status')).toBeNull();
});
it('reminders: a message that is too long for any parent is refused before sending', async () => {
  await openMessages(); fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'x'.repeat(495) + ' {child}' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send 3 reminders in the app' })); expect(screen.getByRole('alert').textContent).toMatch(/over 500 letters/); expect(h.rpc).not.toHaveBeenCalled();
});
it('reminders: WhatsApp links carry that pupil\'s own message and phone, and opening one is logged', async () => {
  await openMessages(); const link = screen.getAllByRole('link', { name: 'Open WhatsApp' })[0] as HTMLAnchorElement;
  expect(link.href).toMatch(/^https:\/\/wa\.me\/2348030000001\?text=/); expect(decodeURIComponent(link.href.split('text=')[1])).toMatch(/₦20,000 of Chidi Okoro/);
  fireEvent.click(link); expect(h.insert).toHaveBeenCalledWith(expect.objectContaining({ school_id: 's1', student_id: 'C', channel: 'whatsapp' }));
  expect(screen.getByText('No phone number')).toBeTruthy(); // Ada Gone has no parent phone
});
it('reminders: with no payment plan the page says so and "overdue now" is everyone with a balance', async () => {
  (h.feeData as { parts: unknown[] }).parts = []; await openMessages();
  expect(screen.getByText(/no payment plan, so "Overdue now" means everyone with a balance/)).toBeTruthy(); expect(tab(/Overdue now/).textContent).toBe('Overdue now (4)'); expect(tab(/Due within 7 days/).textContent).toBe('Due within 7 days (0)');
  expect(screen.getAllByText('Whole balance').length).toBe(4); fireEvent.click(tab(/Due within 7 days/)); expect(screen.getByText(/Nobody has a part due in the next 7 days/)).toBeTruthy();
  expect((screen.getByRole('button', { name: 'Send 0 reminders in the app' }) as HTMLButtonElement).disabled).toBe(true);
});
