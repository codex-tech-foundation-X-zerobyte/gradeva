// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./supabase', () => ({ supabase: {} }));
import { cacheGet, clearOffline, enqueue, flush, isNetworkError, pendingFor, readQueue, saveOrQueue, withCache, withCacheValue, type QueuedWrite } from './offline';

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
  it('shows the saved list when the server has not answered in time, and a late answer still refreshes it', async () => {
    await withCache('u1', 'k', async () => [1, 2]);
    let answer: (v: number[]) => void = () => undefined;
    const slow = new Promise<number[]>((r) => { answer = r; });
    expect(await withCache('u1', 'k', () => slow, 20)).toEqual([1, 2]); // did not wait for it
    answer([1, 2, 3]); await new Promise((r) => setTimeout(r, 10));
    expect(cacheGet('u1', 'k')).toEqual([1, 2, 3]);
  });
  it('does not make the teacher wait the full time when the server cannot be reached at all', async () => {
    await withCache('u1', 'k', async () => [1, 2]);
    vi.stubEnv('VITE_SUPABASE_URL', 'http://down.test'); vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const t = Date.now();
    expect(await withCache('u1', 'k', () => new Promise<number[]>(() => undefined), 5000)).toEqual([1, 2]);
    expect(Date.now() - t).toBeLessThan(1500); // about the 0.7 second ping, not the 5 seconds
    vi.unstubAllEnvs(); vi.unstubAllGlobals();
  });
  it('a slow connection that does answer the ping still gets the whole time to deliver', async () => {
    await withCache('u1', 'k', async () => [1, 2]);
    vi.stubEnv('VITE_SUPABASE_URL', 'http://up.test'); vi.stubGlobal('fetch', vi.fn(async () => ({ status: 401 })));
    expect(await withCache('u1', 'k', () => new Promise<number[]>((r) => setTimeout(() => r([7, 8, 9]), 1200)), 3000)).toEqual([7, 8, 9]); // waited past the ping and got the fresh list
    vi.unstubAllEnvs(); vi.unstubAllGlobals();
  });
  it('without a saved copy it waits for the network however long it takes', async () => {
    expect(await withCache('u1', 'new', () => new Promise<number[]>((r) => setTimeout(() => r([9]), 60)), 10)).toEqual([9]);
  });
  it('an empty answer while the phone says online but the server cannot be reached gives the saved list, not an empty one', async () => {
    await withCache('u1', 'pupils:c1', async () => [{ id: 'p1' }]);
    vi.stubEnv('VITE_SUPABASE_URL', 'http://down.test'); vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await withCache('u1', 'pupils:c1', async () => [])).toEqual([{ id: 'p1' }]);
    vi.unstubAllEnvs(); vi.unstubAllGlobals();
  });
  it('an empty answer from a server that does answer is believed: the class really has no pupils now', async () => {
    await withCache('u1', 'pupils:c1', async () => [{ id: 'p1' }]);
    vi.stubEnv('VITE_SUPABASE_URL', 'http://up.test'); vi.stubGlobal('fetch', vi.fn(async () => ({ status: 401 })));
    expect(await withCache('u1', 'pupils:c1', async () => [])).toEqual([]);
    vi.unstubAllEnvs(); vi.unstubAllGlobals();
  });
  it('a single saved value behaves the same: slow server gives the saved term', async () => {
    await withCacheValue('u1', 'term', async () => ({ term: 2 }));
    expect(await withCacheValue('u1', 'term', () => new Promise<{ term: number } | null>(() => undefined), 20)).toEqual({ term: 2 });
  });
  it('log out wipes the queue and the saved lists', async () => {
    enqueue('u1', 'A', 'attendance', rows, 'k'); await withCache('u1', 'k', async () => [1]);
    clearOffline(); expect(readQueue()).toHaveLength(0); expect(cacheGet('u1', 'k')).toBeNull();
  });
});
