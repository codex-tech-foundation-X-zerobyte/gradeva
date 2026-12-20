import { useCallback, useEffect, useRef, useState } from 'react';
import { clearWorkspaces } from '../auth/sessionKeep';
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
const SLOW_MS = 4000;
const SLOW = Symbol('slow');
const later = (ms: number) => new Promise<typeof SLOW>((resolve) => setTimeout(() => resolve(SLOW), ms));
const never = new Promise<never>(() => undefined);

/**
 * Does anything answer at the server? Any reply, even an error, means yes; only a dead connection means no.
 * The phone's own "online" flag is not enough: Wi-Fi with no internet, or data that has run out, still says online.
 */
export async function serverReachable(): Promise<boolean> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!url) return true;
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 2500);
  try { await fetch(`${url}/rest/v1/`, { method: 'HEAD', mode: 'no-cors', signal: ctl.signal }); return true; } catch { return false; } finally { clearTimeout(timer); }
}

/**
 * Resolves with SLOW when the saved copy should be used instead of waiting: after slowMs, or sooner (about a second) if the server cannot be reached at all.
 * A working but slow connection is still given the full slowMs. Call stop() once the real answer is in so no needless ping is sent.
 */
function giveUpTimer(slowMs: number): { promise: Promise<typeof SLOW>; stop: () => void } {
  let stopped = false;
  const probe = later(Math.min(700, slowMs)).then(async (): Promise<typeof SLOW> => (stopped || (await serverReachable()) ? never : SLOW));
  return { promise: Promise.race([later(slowMs), probe]), stop: () => { stopped = true; } };
}

/**
 * Network first, but never at the teacher's expense. With a saved copy:
 *  - a server that has not answered after a few seconds (the SDK retries a dead connection for much longer) gives the saved copy, and a late answer still refreshes it;
 *  - an empty answer from a server that cannot be reached gives the saved copy too, since a failed request looks like "no classes".
 * Without a saved copy it simply waits for the network.
 */
export async function withCache<T extends unknown[]>(userId: string, key: string, fetcher: () => Promise<T>, slowMs = SLOW_MS): Promise<T> {
  const old = cacheGet<T>(userId, key);
  const pending = fetcher();
  const timer = old ? giveUpTimer(slowMs) : null;
  try {
    const fresh = timer ? await Promise.race([pending, timer.promise]) : await pending;
    timer?.stop();
    if (fresh === SLOW) { pending.then((f) => { if (f.length > 0) cachePut(userId, key, f); }).catch(() => undefined); return old as T; }
    const list = fresh as T;
    if (list.length > 0) { cachePut(userId, key, list); return list; }
    if (old && ((typeof navigator !== 'undefined' && navigator.onLine === false) || !(await serverReachable()))) return old;
    return list;
  } catch (e) {
    timer?.stop(); if (old) return old; throw e;
  }
}
/** Same, for a single value such as the current term. */
export async function withCacheValue<T>(userId: string, key: string, fetcher: () => Promise<T | null>, slowMs = SLOW_MS): Promise<T | null> {
  const old = cacheGet<T>(userId, key);
  const pending = fetcher();
  const timer = old ? giveUpTimer(slowMs) : null;
  try {
    const fresh = timer ? await Promise.race([pending, timer.promise]) : await pending;
    timer?.stop();
    if (fresh === SLOW) { pending.then((f) => { if (f) cachePut(userId, key, f); }).catch(() => undefined); return old; }
    if (fresh) { cachePut(userId, key, fresh as T); return fresh as T; }
    return old && ((typeof navigator !== 'undefined' && navigator.onLine === false) || !(await serverReachable())) ? old : null;
  } catch (e) { timer?.stop(); if (old) return old; throw e; }
}
/** Called on log out so the next person on a shared phone sees nothing. */
export function clearOffline() { try { localStorage.removeItem(QUEUE); localStorage.removeItem(CACHE); } catch { /* ignore */ } clearWorkspaces(); }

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
