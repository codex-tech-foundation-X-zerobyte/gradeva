import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { clearOffline, isNetworkError } from '../lib/offline';
import { readStoredSession, readWorkspaces, sameSession, sameWorkspaces, saveWorkspaces } from './sessionKeep';
import { LOGIN_DOMAIN, supabase } from '../lib/supabase';
import { toAuthEmail, type LoginKind } from '../lib/identity';
import type { StaffRole, WorkspaceKey } from '../lib/roles';
import { useSchool } from './SchoolContext';

interface AuthState {
  session: Session | null;
  loading: boolean;
  /** Every workspace this person can open in this school (or the platform). */
  workspaces: WorkspaceKey[];
  /** False until we have worked out which workspaces this person has. */
  ready: boolean;
  signIn: (kind: LoginKind, identifier: string, password: string, captchaToken?: string) => Promise<string | null>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);
export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const { slug, school } = useSchool();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [workspaces, setWorkspaces] = useState<WorkspaceKey[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Offline with an expired token the SDK keeps retrying for about 30 seconds. Wait a few seconds, then open from the session stored on the phone.
    const storageKey = (supabase.auth as unknown as { storageKey?: string }).storageKey ?? '';
    const patience = new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000));
    Promise.race([supabase.auth.getSession(), patience]).then((res) => {
      setSession((prev) => { const next = res?.data.session ?? (storageKey ? readStoredSession(storageKey) : null); return sameSession(prev, next) ? prev : next; });
      setLoading(false);
    }).catch(() => { // a failed session read must not leave the app on Loading forever
      setSession((prev) => { const next = storageKey ? readStoredSession(storageKey) : null; return sameSession(prev, next) ? prev : next; });
      setLoading(false);
    });
    // The SDK repeats the session on every tab focus and token refresh. Keep the same object when nothing changed, or every screen restarts.
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_OUT') clearOffline();   // the session ended (logged out, expired, or revoked): no pupil data stays on this device
      setSession((prev) => (sameSession(prev, s) ? prev : s));
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // Which workspaces this person has. Keyed on who and where, not on the session object, so a refreshed token does not send the whole app back to "Loading...".
  const uid = session?.user.id;
  const schoolId = school?.id ?? null;
  useEffect(() => {
    if (!uid) { setWorkspaces([]); setReady(true); return; }
    // Open straight away from what this phone knew last time, then confirm with the server in the background (the server's rules decide what data is returned either way).
    const known = readWorkspaces(uid, schoolId);
    if (known) { setWorkspaces(known); setReady(true); } else setReady(false);
    let cancelled = false;
    (async () => {
      const found: WorkspaceKey[] = [];
      let down = false; // the network, not the server, said no
      const seen = (e: { message: string } | null) => { if (e && isNetworkError(e.message)) down = true; };
      const admin = await supabase.from('platform_admins').select('role').eq('user_id', uid).maybeSingle();
      seen(admin.error);
      if (admin.data) found.push('super');
      if (schoolId) {
        const [m, p, s] = await Promise.all([
          supabase.from('members').select('role').eq('school_id', schoolId).eq('user_id', uid).eq('active', true),
          supabase.from('parents').select('id').eq('school_id', schoolId).eq('user_id', uid).limit(1),
          supabase.from('students').select('id').eq('school_id', schoolId).eq('user_id', uid).limit(1),
        ]);
        [m.error, p.error, s.error].forEach(seen);
        (m.data ?? []).forEach((r: { role: string }) => found.push(r.role as StaffRole));
        if (p.data?.length) found.push('parent');
        if (s.data?.length) found.push('student');
      }
      if (cancelled) return;
      if (down) { if (!known) setWorkspaces([]); } // no signal: keep what this phone knew the last time it was online
      else { saveWorkspaces(uid, schoolId, found); if (!sameWorkspaces(known, found)) setWorkspaces(found); }
      setReady(true);
    })().catch(() => { if (!cancelled) setReady(true); });
    return () => { cancelled = true; };
  }, [uid, schoolId]);

  const signIn = useCallback(async (kind: LoginKind, identifier: string, password: string, captchaToken?: string) => {
    const email = toAuthEmail(kind, slug, identifier, LOGIN_DOMAIN);
    const { error } = await supabase.auth.signInWithPassword({ email, password, ...(captchaToken ? { options: { captchaToken } } : {}) });
    // One message for every failure so nobody can probe which accounts exist.
    return error ? 'Those details do not match. Please check and try again.' : null;
  }, [slug]);

  const signOut = useCallback(async () => { clearOffline(); await supabase.auth.signOut(); }, []);

  const value = useMemo(() => ({ session, loading, workspaces, ready, signIn, signOut }), [session, loading, workspaces, ready, signIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
