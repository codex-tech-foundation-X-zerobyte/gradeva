import { describe, expect, it } from 'vitest';
import { resolveSlug, schoolUrl } from './tenant';

describe('resolveSlug', () => {
  it('reads the school from the subdomain', () => {
    expect(resolveSlug('sample.gradeva.example', 'gradeva.example')).toEqual({ slug: 'sample', via: 'host' });
    expect(resolveSlug('sample.localhost:5173', '')).toEqual({ slug: 'sample', via: 'host' });
  });
  it('treats the bare domain, reserved names and nested subdomains as the platform', () => {
    for (const h of ['gradeva.example', 'www.gradeva.example', 'admin.gradeva.example', 'a.b.gradeva.example']) {
      expect(resolveSlug(h, 'gradeva.example').slug).toBeNull();
    }
  });
  it('opens the landing page on localhost and vercel.app by default', () => {
    expect(resolveSlug('localhost:5173', 'gradeva.example').slug).toBeNull();
    expect(resolveSlug('gradeva-git-main.vercel.app', '').slug).toBeNull();
  });
  it('uses ?school= only where subdomains are not possible', () => {
    expect(resolveSlug('localhost:5173', '', 'demo')).toEqual({ slug: 'demo', via: 'query' });
    expect(resolveSlug('gradeva.vercel.app', '', 'demo')).toEqual({ slug: 'demo', via: 'query' });
    expect(resolveSlug('gradeva.example', 'gradeva.example', 'demo').slug).toBeNull();
    expect(resolveSlug('localhost', '', 'Bad Name!').slug).toBeNull();
  });
});

describe('schoolUrl', () => {
  const loc = (hostname: string, port = '', protocol = 'https:') => ({ protocol, hostname, port, origin: `${protocol}//${hostname}${port ? ':' + port : ''}` });
  it('builds the right address for each place', () => {
    expect(schoolUrl('sample', 'parent', 'gradeva.example', loc('gradeva.example'))).toBe('https://sample.gradeva.example/parent');
    expect(schoolUrl('sample', 'staff', 'gradeva.example', loc('www.gradeva.example'))).toBe('https://sample.gradeva.example/staff');
    expect(schoolUrl('sample', 'student', '', loc('localhost', '5173', 'http:'))).toBe('http://sample.localhost:5173/student');
    expect(schoolUrl('sample', 'staff', '', loc('gradeva.vercel.app'))).toBe('https://gradeva.vercel.app/staff?school=sample');
  });
});
