/** Slows down guessing at the sign-in screen: five wrong tries lock that login for a minute, then two, then four. This is a courtesy
 *  for honest users; the real limit is Supabase's own rate limit on the server (see GO-LIVE.md). */
const MAX_TRIES = 5;
const state = new Map<string, { fails: number; until: number; rounds: number }>();

export function lockedForSeconds(key: string, now = Date.now()): number {
  const s = state.get(key.trim().toLowerCase());
  return s && s.until > now ? Math.ceil((s.until - now) / 1000) : 0;
}
export function recordFailure(key: string, now = Date.now()): void {
  const k = key.trim().toLowerCase();
  const s = state.get(k) ?? { fails: 0, until: 0, rounds: 0 };
  s.fails += 1;
  if (s.fails >= MAX_TRIES) { s.fails = 0; s.until = now + 60_000 * 2 ** Math.min(s.rounds, 4); s.rounds += 1; }
  state.set(k, s);
}
export function recordSuccess(key: string): void { state.delete(key.trim().toLowerCase()); }
export function resetLoginGuard(): void { state.clear(); }
