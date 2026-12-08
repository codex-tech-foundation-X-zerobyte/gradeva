// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./supabase', () => ({ supabase: {} }));
import { cacheGet, clearOffline, enqueue, flush, isNetworkError, pendingFor, readQueue, saveOrQueue, withCache, type QueuedWrite } from './offline';

const ok = async () => ({ error: null });
const net = async () => ({ error: { message: 'TypeError: Failed to fetch' } });
const rows = [{ student_id: 's1', status: 'present' }];
beforeEach(() => { localStorage.clear(); Object.defineProperty(navigator, 'onLine', { value: true, configurable: true }); });

describe('offline queue', () => {
  it('sends straight away when online and queues nothing', async () => {
    expect(await saveOrQueue('u1', 'Register', 'attendance', rows, 'student_id,day', ok)).toBe('saved');
    expect(readQueue()).toHaveLength(0);
  });
  it('keeps the write on the phone when the network is down, then sends it in order', async () => {
    expect(await saveOrQueue('u1', 'A', 'attendance', rows, 'k', net)).toBe('queued');
    expect(await saveOrQueue('u1', 'B', 'scores', rows, 'k', net)).toBe('queued');
    expect(pendingFor('u1').map((o) => o.label)).toEqual(['A', 'B']);
    const order: string[] = [];
    const r = await flush('u1', async (op: QueuedWrite) => { order.push(op.label); return { error: null }; });
    expect(order).toEqual(['A', 'B']); expect(r).toEqual({ sent: 2, failed: 0, offline: false }); expect(readQueue()).toHaveLength(0);
  });
  it('stops at the first network failure and keeps the rest', async () => {
    enqueue('u1', 'A', 'attendance', rows, 'k'); enqueue('u1', 'B', 'attendance', rows, 'k');
    const r = await flush('u1', net);
    expect(r.offline).toBe(true); expect(readQueue()).toHaveLength(2);
  });
  it('never loses a write the server refuses: it stays with its error', async () => {
    enqueue('u1', 'A', 'scores', rows, 'k'); enqueue('u1', 'B', 'scores', rows, 'k');
    let n = 0;
    const r = await flush('u1', async () => (n++ === 0 ? { error: { message: 'new row violates row-level security policy' } } : { error: null }));
    expect(r).toEqual({ sent: 1, failed: 1, offline: false });
    expect(readQueue()).toHaveLength(1); expect(readQueue()[0].error).toMatch(/row-level/);
  });
  it('does not queue a server refusal when online', async () => {
    expect(await saveOrQueue('u1', 'A', 'scores', rows, 'k', async () => ({ error: { message: 'check constraint' } }))).toBe('error');
    expect(readQueue()).toHaveLength(0);
  });
  it('only flushes the signed-in user, and only allowed tables', async () => {
    enqueue('u1', 'mine', 'attendance', rows, 'k'); enqueue('u2', 'theirs', 'attendance', rows, 'k');
    expect(enqueue('u1', 'money', 'payments' as never, rows, 'k')).toBe(false);
    const sent: string[] = []; await flush('u1', async (op) => { sent.push(op.label); return { error: null }; });
    expect(sent).toEqual(['mine']); expect(pendingFor('u2')).toHaveLength(1);
  });
  it('treats being offline as a network error and reports a full phone', async () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    expect(isNetworkError('anything')).toBe(true);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(await saveOrQueue('u1', 'A', 'attendance', rows, 'k', net)).toBe('full');
    vi.restoreAllMocks();
  });
});

describe('offline lists', () => {
  it('serves the saved class list when offline and the server returns nothing', async () => {
    await withCache('u1', 'pupils:c1', async () => [{ id: 'p1' }]);
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    expect(await withCache('u1', 'pupils:c1', async () => [])).toEqual([{ id: 'p1' }]);
    expect(cacheGet('u2', 'pupils:c1')).toBeNull(); // another user sees nothing
  });
  it('falls back to the saved list when the request throws', async () => {
    await withCache('u1', 'k', async () => [1, 2]);
    expect(await withCache('u1', 'k', async () => { throw new Error('Failed to fetch'); })).toEqual([1, 2]);
  });
  it('log out wipes the queue and the saved lists', async () => {
    enqueue('u1', 'A', 'attendance', rows, 'k'); await withCache('u1', 'k', async () => [1]);
    clearOffline(); expect(readQueue()).toHaveLength(0); expect(cacheGet('u1', 'k')).toBeNull();
  });
});
