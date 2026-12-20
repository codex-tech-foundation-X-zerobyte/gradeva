// @vitest-environment jsdom
// The SDK announces the session again every time the tab regains focus and every time the token refreshes.
// That used to send the whole app back to "Loading..." and throw away what a teacher had typed. It must not.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { fakeDb, type Fake } from './../testing/fakeDb';

let db: Fake; let announce: (s: unknown) => void = () => undefined; const queries = vi.fn();
const session = (token = 'a') => ({ access_token: token, refresh_token: 'r', user: { id: 'u1' } });
vi.mock('../lib/supabase', () => ({
  LOGIN_DOMAIN: 'x.test',
  supabase: {
    from: (t: string) => { queries(t); return (db.client.from as (t: string) => unknown)(t); },
    auth: {
      storageKey: 'sb-x-auth-token',
      getSession: async () => ({ data: { session: session() } }),
      onAuthStateChange: (cb: (e: string, s: unknown) => void) => { announce = (s) => cb('SIGNED_IN', s); return { data: { subscription: { unsubscribe: () => undefined } } }; },
      signOut: async () => undefined, signInWithPassword: async () => ({ error: null }),
    },
  },
}));
const { SCHOOL } = vi.hoisted(() => ({ SCHOOL: { id: 's1' } })); // one object, as the real provider keeps it in state
vi.mock('./SchoolContext', () => ({ useSchool: () => ({ slug: 'greenfield', school: SCHOOL }) }));
beforeEach(() => { localStorage.clear(); queries.mockClear(); db = fakeDb({ platform_admins: [], members: [{ school_id: 's1', user_id: 'u1', role: 'teacher', active: true }], parents: [], students: [] }); });
afterEach(cleanup);

async function mountApp() {
  const { AuthProvider, useAuth } = await import('./AuthContext');
  const mounts = vi.fn();
  function Typed({ ws }: { ws: string[] }) { useEffect(() => { mounts(); }, []); return <p>ready:{ws.join(',')}</p>; } // stands for a screen holding what the teacher has typed
  function AppRoot() { const { ready, loading, workspaces } = useAuth(); return !loading && ready && workspaces.length > 0 ? <Typed ws={workspaces} /> : <p>loading</p>; } // like the real app: until it knows who this is, the screen is thrown away
  render(<AuthProvider><AppRoot /></AuthProvider>);
  await screen.findByText('ready:teacher');
  return { mounts };
}

it('the SDK repeating the same session (tab focus) does not restart anything', async () => {
  const { mounts } = await mountApp();
  const before = queries.mock.calls.length;
  for (let i = 0; i < 5; i++) await act(async () => { announce(session()); }); // five tab focuses, each a new object
  expect(queries.mock.calls.length).toBe(before);   // nothing asked the server again
  expect(screen.getByText('ready:teacher')).toBeTruthy(); // never back to "loading"
  expect(mounts).toHaveBeenCalledTimes(1);          // the screen was never rebuilt, so typed scores survive
});

it('a refreshed token does not send the app back to Loading either', async () => {
  const { mounts } = await mountApp();
  const before = queries.mock.calls.length;
  await act(async () => { announce(session('refreshed')); });
  expect(queries.mock.calls.length).toBe(before); expect(mounts).toHaveBeenCalledTimes(1);
});

it('on a phone that knows this person, it opens straight from the saved workspaces and confirms in the background', async () => {
  localStorage.setItem('gradeva-workspaces:u1:s1', JSON.stringify(['teacher']));
  const { AuthProvider, useAuth } = await import('./AuthContext');
  const seen: string[] = [];
  function Screen() { const { ready, workspaces } = useAuth(); seen.push(ready ? `ready:${workspaces.join(',')}` : 'loading'); return null; }
  render(<AuthProvider><Screen /></AuthProvider>);
  await vi.waitFor(() => expect(queries).toHaveBeenCalled());
  expect(seen.filter((x) => x.startsWith('ready:teacher')).length).toBeGreaterThan(0);
  expect(seen.slice(2)).not.toContain('loading'); // after the session arrived it never showed loading again
});

it('when the server is unreachable it keeps what the phone knew instead of deciding the person has no access', async () => {
  localStorage.setItem('gradeva-workspaces:u1:s1', JSON.stringify(['teacher']));
  db = fakeDb(); // nothing answers properly: every read errors like a dead connection
  const down = { select: () => down, eq: () => down, limit: () => down, maybeSingle: async () => ({ data: null, error: { message: 'TypeError: Failed to fetch' } }), then: (r: (v: unknown) => void) => r({ data: null, error: { message: 'TypeError: Failed to fetch' } }) };
  db.client.from = (() => down) as never;
  const { AuthProvider, useAuth } = await import('./AuthContext');
  function Screen() { const { ready, workspaces } = useAuth(); return <p>{ready ? `ready:${workspaces.join(',')}` : 'loading'}</p>; }
  render(<AuthProvider><Screen /></AuthProvider>);
  await screen.findByText('ready:teacher');
  await new Promise((r) => setTimeout(r, 50));
  expect(screen.getByText('ready:teacher')).toBeTruthy(); // still a teacher, not "no access"
});

it('the app is handed the very same session object after a token refresh, so screens that depend on it do not reload and lose what was typed', async () => {
  const { AuthProvider, useAuth } = await import('./AuthContext');
  const seen: unknown[] = [];
  function Spy() { const { session: s } = useAuth(); seen.push(s); return null; }
  render(<AuthProvider><Spy /></AuthProvider>);
  await vi.waitFor(() => expect(seen.some((x) => x !== null)).toBe(true));
  const first = seen.find((x) => x !== null);
  await act(async () => { announce(session('refreshed-1')); announce(session('refreshed-2')); });
  expect(seen.filter((x) => x !== null).every((x) => x === first)).toBe(true);
  expect(seen[seen.length - 1]).toBe(first);
});
