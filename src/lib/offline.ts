import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';

/**
 * Offline mode for teachers: scores and attendance are saved on the phone when the network is down,
 * then sent in order when it is back. Money and other people's data are never queued or cached.
 * Everything is per signed-in user and is wiped on log out.
 */
export type OfflineTable = 'attendance' | 'scores';
export interface QueuedWrite { id: string; userId: string; label: string; table: OfflineTable; rows: Record<string, unknown>[]; onConflict: string; createdAt: number; error?: string }
type Result = { error: { message: string } | null };
export type Runner = (op: QueuedWrite) => Promise<Result>;

const QUEUE = 'gradeva-offline-queue';
const CACHE = 'gradeva-offline-cache';
const TABLES: OfflineTable[] = ['attendance', 'scores'];

function load<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
}
function save(key: string, value: unknown): boolean {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } // false: storage full or blocked
}

export const readQueue = (): QueuedWrite[] => load<QueuedWrite[]>(QUEUE, []).filter((o) => TABLES.includes(o.table));
export const pendingFor = (userId: string) => readQueue().filter((o) => o.userId === userId);

/** Adds a write to the queue. Returns false if the phone could not store it (the caller must then tell the teacher). */
export function enqueue(userId: string, label: string, table: OfflineTable, rows: Record<string, unknown>[], onConflict: string): boolean {
  if (!TABLES.includes(table) || rows.length === 0) return false;
  const op: QueuedWrite = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, userId, label, table, rows, onConflict, createdAt: Date.now() };
  return save(QUEUE, [...readQueue(), op]);
}

/** True when the failure is the network, not the server saying no. */
export function isNetworkError(message: string | undefined | null): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout/i.test(message ?? '');
}

let flushing = false;
/** Sends queued writes in order. Stops at the first network failure. A write the server refuses stays in the queue with its error, so nothing is lost silently. */
export async function flush(userId: string, run: Runner): Promise<{ sent: number; failed: number; offline: boolean }> {
  if (flushing) return { sent: 0, failed: 0, offline: false };
  flushing = true;
  let sent = 0; let failed = 0; let offline = false;
  try {
    for (const op of pendingFor(userId)) {
      let res: Result;
      try { res = await run(op); } catch (e) { res = { error: { message: String((e as Error)?.message ?? e) } }; }
      if (!res.error) { save(QUEUE, readQueue().filter((o) => o.id !== op.id)); sent++; continue; }
      if (isNetworkError(res.error.message)) { offline = true; break; }
      failed++;
      save(QUEUE, readQueue().map((o) => (o.id === op.id ? { ...o, error: res.error!.message } : o)));
    }
  } finally { flushing = false; }
  return { sent, failed, offline };
}

/** Try to save now. If the network is down, keep it on the phone instead. */
export async function saveOrQueue(userId: string, label: string, table: OfflineTable, rows: Record<string, unknown>[], onConflict: string, run: Runner = defaultRun): Promise<'saved' | 'queued' | 'error' | 'full'> {
  let res: Result;
  try { res = await run({ id: '', userId, label, table, rows, onConflict, createdAt: Date.now() }); } catch (e) { res = { error: { message: String((e as Error)?.message ?? e) } }; }
  if (!res.error) return 'saved';
  if (!isNetworkError(res.error.message)) return 'error';
  return enqueue(userId, label, table, rows, onConflict) ? 'queued' : 'full';
}

const defaultRun: Runner = async (op) => { const r = await supabase.from(op.table).upsert(op.rows, { onConflict: op.onConflict }); return { error: r.error }; };

/** Class lists and pupil lists, kept so a teacher can open them without network. Only these two kinds are stored. */
export function cachePut(userId: string, key: string, value: unknown) {
  const all = load<Record<string, unknown>>(CACHE, {}); all[`${userId}:${key}`] = value; save(CACHE, all);
}
export function cacheGet<T>(userId: string, key: string): T | null {
  const v = load<Record<string, unknown>>(CACHE, {})[`${userId}:${key}`]; return (v as T) ?? null;
}
/** Network first. If it returns nothing while offline, use the saved copy. */
export async function withCache<T extends unknown[]>(userId: string, key: string, fetcher: () => Promise<T>): Promise<T> {
  try {
    const fresh = await fetcher();
    if (fresh.length > 0) { cachePut(userId, key, fresh); return fresh; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return cacheGet<T>(userId, key) ?? fresh;
    return fresh;
  } catch (e) {
    const old = cacheGet<T>(userId, key); if (old) return old; throw e;
  }
}
/** Same, for a single value such as the current term. */
export async function withCacheValue<T>(userId: string, key: string, fetcher: () => Promise<T | null>): Promise<T | null> {
  try {
    const fresh = await fetcher();
    if (fresh) { cachePut(userId, key, fresh); return fresh; }
    return typeof navigator !== 'undefined' && navigator.onLine === false ? cacheGet<T>(userId, key) : fresh;
  } catch (e) { const old = cacheGet<T>(userId, key); if (old) return old; throw e; }
}
/** Called on log out so the next person on a shared phone sees nothing. */
export function clearOffline() { try { localStorage.removeItem(QUEUE); localStorage.removeItem(CACHE); } catch { /* ignore */ } }

/** For the topbar: how many writes wait, whether the phone is online, and a button to sync now. */
export function useSync(userId: string | undefined) {
  const [state, setState] = useState({ pending: 0, failed: 0, online: typeof navigator === 'undefined' ? true : navigator.onLine, syncing: false });
  const busy = useRef(false);
  const refresh = useCallback(() => {
    const mine = userId ? pendingFor(userId) : [];
    setState((s) => ({ ...s, pending: mine.length, failed: mine.filter((o) => o.error).length, online: navigator.onLine }));
  }, [userId]);
  const sync = useCallback(async () => {
    if (!userId || busy.current) return;
    busy.current = true; setState((s) => ({ ...s, syncing: true }));
    await flush(userId, defaultRun);
    busy.current = false; setState((s) => ({ ...s, syncing: false })); refresh();
  }, [userId, refresh]);
  useEffect(() => {
    refresh(); void sync();
    const on = () => { refresh(); void sync(); };
    window.addEventListener('online', on); window.addEventListener('offline', refresh); window.addEventListener('gradeva-queue', refresh);
    const t = window.setInterval(() => { if (userId && pendingFor(userId).length) void sync(); }, 30_000);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', refresh); window.removeEventListener('gradeva-queue', refresh); window.clearInterval(t); };
  }, [refresh, sync, userId]);
  return { ...state, sync };
}
