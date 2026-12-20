import type { Session } from '@supabase/supabase-js';
import type { WorkspaceKey } from '../lib/roles';

/**
 * Things the sign-in layer keeps so the app behaves on a bad phone connection and does not reset itself.
 * All of it is about the person already signed in on this phone; none of it grants anything the server would refuse.
 */

/**
 * Is this the same signed-in person? The SDK announces the session again on every tab focus and every hourly token refresh, each time as a new object.
 * A dozen screens restart their loading (and some throw away what was typed) whenever the session object changes, so the app is given ONE object per person
 * and it is replaced only when the person changes or signs out. Nothing in the app reads the token from here (the SDK attaches the fresh token to requests itself).
 */
export function sameSession(a: Session | null, b: Session | null): boolean {
  if (!a || !b) return a === b;
  return a.user?.id === b.user?.id;
}

/**
 * The session the SDK stored on this phone, even if its access token has expired (they last an hour).
 * With no signal the SDK cannot refresh and tries for about 30 seconds before giving up, which looks like being logged out.
 * The refresh token is still good, so the app opens from the stored person and the SDK refreshes by itself once there is a connection.
 */
export function readStoredSession(storageKey: string): Session | null {
  try {
    const raw = localStorage.getItem(storageKey);
    const s = raw ? (JSON.parse(raw) as Partial<Session>) : null;
    return s && typeof s.access_token === 'string' && typeof s.refresh_token === 'string' && typeof s.user?.id === 'string' ? (s as Session) : null;
  } catch { return null; }
}

const PREFIX = 'gradeva-workspaces:';
const wkey = (uid: string, schoolId: string | null) => `${PREFIX}${uid}:${schoolId ?? 'platform'}`;

/** Which workspaces this person has here, kept so a phone with no signal still knows (the server decides again as soon as it is reachable). */
export function saveWorkspaces(uid: string, schoolId: string | null, found: WorkspaceKey[]): void {
  try { localStorage.setItem(wkey(uid, schoolId), JSON.stringify(found)); } catch { /* storage full or blocked */ }
}
export function readWorkspaces(uid: string, schoolId: string | null): WorkspaceKey[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(wkey(uid, schoolId)) ?? 'null');
    return Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as WorkspaceKey[]) : null;
  } catch { return null; }
}
/** On log out: the next person on a shared phone must find nothing of the last one. */
export function clearWorkspaces(): void {
  try { Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ }
}

/** Same workspaces, whatever the order. Used so a background check that finds nothing new does not rebuild the screen. */
export function sameWorkspaces(a: WorkspaceKey[] | null, b: WorkspaceKey[]): boolean {
  return a !== null && [...a].sort().join('|') === [...b].sort().join('|');
}
