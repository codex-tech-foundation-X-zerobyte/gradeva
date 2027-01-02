import { describe, expect, it } from 'vitest';
import { pickSlug } from './SchoolContext';

// Installed PWA launches at start_url; older installs carry no ?school= and sessionStorage is gone.
describe('pickSlug (remembered school)', () => {
  const host = 'gradeva-kremz.vercel.app';
  it('explicit ?school= wins and is remembered', () => {
    expect(pickSlug(host, '/staff/', '?school=caritas-secondary', '', 'other-school'))
      .toEqual({ slug: 'caritas-secondary', remember: true });
  });
  it('installed app with no query opens the remembered school', () => {
    expect(pickSlug(host, '/staff/', '', '', 'caritas-secondary'))
      .toEqual({ slug: 'caritas-secondary', remember: false });
    expect(pickSlug(host, '/parent/', '', '', 'caritas-secondary').slug).toBe('caritas-secondary');
  });
  it('no school known anywhere stays null (the find-your-school screen)', () => {
    expect(pickSlug(host, '/staff/', '', '', null).slug).toBeNull();
    expect(pickSlug(host, '/staff/', '', '', '!!bad!!').slug).toBeNull();
  });
  it('remembered school never leaks onto landing or admin', () => {
    expect(pickSlug(host, '/', '', '', 'caritas-secondary').slug).toBeNull();
    expect(pickSlug(host, '/admin/', '', '', 'caritas-secondary').slug).toBeNull();
    expect(pickSlug(host, '/pricing', '', '', 'caritas-secondary').slug).toBeNull();
  });
  it('invalid explicit school link does not silently swap to the remembered school', () => {
    expect(pickSlug(host, '/staff/', '?school=!!', '', 'caritas-secondary').slug).toBeNull();
  });
  it('school subdomain wins and updates memory', () => {
    expect(pickSlug('caritas-secondary.gradeva.example', '/staff/', '', 'gradeva.example', 'other-school'))
      .toEqual({ slug: 'caritas-secondary', remember: true });
  });
});
