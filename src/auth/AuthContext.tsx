import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { clearOffline } from '../lib/offline';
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
  signIn: (kind: LoginKind, identifier: string, password: string) => Promise<string | null>;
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
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const uid = session?.user.id;
    if (!uid) { setWorkspaces([]); setReady(true); return; }
    setReady(false);
    let cancelled = false;
    (async () => {
      const found: WorkspaceKey[] = [];
      const admin = await supabase.from('platform_admins').select('role').eq('user_id', uid).maybeSingle();
      if (admin.data) found.push('super');
      if (school) {
        const [m, p, s] = await Promise.all([
          supabase.from('members').select('role').eq('school_id', school.id).eq('user_id', uid).eq('active', true),
          supabase.from('parents').select('id').eq('school_id', school.id).eq('user_id', uid).limit(1),
          supabase.from('students').select('id').eq('school_id', school.id).eq('user_id', uid).limit(1),
        ]);
        (m.data ?? []).forEach((r: { role: string }) => found.push(r.role as StaffRole));
        if (p.data?.length) found.push('parent');
        if (s.data?.length) found.push('student');
      }
      if (!cancelled) { setWorkspaces(found); setReady(true); }
    })();
    return () => { cancelled = true; };
  }, [session, school]);

  const signIn = useCallback(async (kind: LoginKind, identifier: string, password: string) => {
    const email = toAuthEmail(kind, slug, identifier, LOGIN_DOMAIN);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    // One message for every failure so nobody can probe which accounts exist.
    return error ? 'Those details do not match. Please check and try again.' : null;
  }, [slug]);

  const signOut = useCallback(async () => { clearOffline(); await supabase.auth.signOut(); }, []);

  const value = useMemo(() => ({ session, loading, workspaces, ready, signIn, signOut }), [session, loading, workspaces, ready, signIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
