// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { Session } from '@supabase/supabase-js';
import { clearWorkspaces, readStoredSession, readWorkspaces, sameSession, sameWorkspaces, saveWorkspaces } from './sessionKeep';
import { readSchoolCopy, saveSchoolCopy } from './schoolCopy';

const sess = (id: string, token = 't1') => ({ access_token: token, refresh_token: 'r', user: { id } }) as unknown as Session;
beforeEach(() => localStorage.clear());

describe('sameSession', () => {
  it('is the same person even as a new object, and even with a refreshed token (the SDK repeats it on every tab focus and every hour)', () => {
    expect(sameSession(sess('u1'), sess('u1'))).toBe(true);
    expect(sameSession(sess('u1', 'a'), sess('u1', 'b'))).toBe(true);
  });
  it('changes for a different person or for signing out or in', () => {
    expect(sameSession(sess('u1'), sess('u2'))).toBe(false);
    expect(sameSession(sess('u1'), null)).toBe(false);
    expect(sameSession(null, sess('u1'))).toBe(false);
    expect(sameSession(null, null)).toBe(true);
  });
});

describe('readStoredSession', () => {
  it('reads the session the SDK stored, even when its access token has expired', () => {
    localStorage.setItem('sb-x-auth-token', JSON.stringify({ access_token: 'old', refresh_token: 'r', expires_at: 1, user: { id: 'u1' } }));
    expect(readStoredSession('sb-x-auth-token')?.user.id).toBe('u1');
  });
  it('returns null for nothing, damage, or an entry without a person', () => {
    expect(readStoredSession('sb-x-auth-token')).toBeNull();
    localStorage.setItem('sb-x-auth-token', '{not json'); expect(readStoredSession('sb-x-auth-token')).toBeNull();
    localStorage.setItem('sb-x-auth-token', JSON.stringify({ access_token: 'a', refresh_token: 'r' })); expect(readStoredSession('sb-x-auth-token')).toBeNull();
  });
});

describe('saved workspaces', () => {
  it('are kept per person and school, and wiped on log out', () => {
    saveWorkspaces('u1', 's1', ['teacher', 'parent']); saveWorkspaces('u1', null, ['super']);
    expect(readWorkspaces('u1', 's1')).toEqual(['teacher', 'parent']);
    expect(readWorkspaces('u1', null)).toEqual(['super']);
    expect(readWorkspaces('u2', 's1')).toBeNull(); // another person on the same phone sees nothing
    clearWorkspaces();
    expect(readWorkspaces('u1', 's1')).toBeNull(); expect(readWorkspaces('u1', null)).toBeNull();
  });
  it('ignore damaged entries', () => {
    localStorage.setItem('gradeva-workspaces:u1:s1', '{"a":1}'); expect(readWorkspaces('u1', 's1')).toBeNull();
    localStorage.setItem('gradeva-workspaces:u1:s1', 'nope'); expect(readWorkspaces('u1', 's1')).toBeNull();
  });
  it('sameWorkspaces ignores order', () => {
    expect(sameWorkspaces(['teacher', 'parent'], ['parent', 'teacher'])).toBe(true);
    expect(sameWorkspaces(['teacher'], ['teacher', 'parent'])).toBe(false);
    expect(sameWorkspaces(null, [])).toBe(false);
  });
});

describe('saved school details', () => {
  const school = { id: 's1', name: 'Greenfield', slug: 'greenfield', logo_url: null, brand_primary: '#1E3A8A', brand_accent: '#F2B705', status: 'active' };
  it('are saved when the school loads and read back by the same slug only', () => {
    saveSchoolCopy('greenfield', school);
    expect(readSchoolCopy('greenfield')?.name).toBe('Greenfield');
    expect(readSchoolCopy('other')).toBeNull();
  });
  it('a copy that is damaged or belongs to another slug is not trusted', () => {
    localStorage.setItem('gradeva-school:greenfield', JSON.stringify({ ...school, slug: 'someone-else' })); expect(readSchoolCopy('greenfield')).toBeNull();
    localStorage.setItem('gradeva-school:greenfield', JSON.stringify({ id: 5 })); expect(readSchoolCopy('greenfield')).toBeNull();
    localStorage.setItem('gradeva-school:greenfield', '{'); expect(readSchoolCopy('greenfield')).toBeNull();
  });
});
