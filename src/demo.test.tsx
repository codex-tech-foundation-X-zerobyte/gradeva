// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const signIn = vi.fn();
vi.mock('./lib/supabase', () => ({ ROOT_DOMAIN: 'gradeva.example', supabase: { auth: { signInWithPassword: (a: unknown) => signIn(a) }, rpc: vi.fn() } }));
let SCHOOL: { school: { id: string; name: string; is_demo?: boolean } } = { school: { id: 's1', name: 'Greenfield (Demo)', is_demo: true } };
vi.mock('./auth/SchoolContext', () => ({ useSchool: () => SCHOOL }));
vi.mock('./pages/Brand', () => ({ Wordmark: () => <span>Gradeva</span>, AuthShell: ({ title, subtitle, children, tabs }: { title: string; subtitle?: string; children: unknown; tabs?: string }) => <div>{tabs && <nav><a href="/parent">Parent</a><a href="/student">Student</a><a href="/staff">School</a></nav>}<h1>{title}</h1><p>{subtitle}</p>{children as never}</div> }));
beforeEach(() => { signIn.mockReset(); vi.unstubAllEnvs(); }); afterEach(cleanup);

describe('demo logins', () => {
  it('builds the same login addresses the seed script creates', async () => {
    const { DEMO_ACCOUNTS, demoEmail } = await import('./lib/demo');
    const script = readFileSync(join(process.cwd(), 'scripts/seed-demo.mjs'), 'utf8');
    for (const a of DEMO_ACCOUNTS) expect(script).toContain(`'${a.role}'`);
    expect(script).toContain('`demo-${role}@${DOMAIN}`');
    expect(demoEmail('bursar', 'x.com')).toBe('demo-bursar@x.com');
    expect(DEMO_ACCOUNTS.map((a) => a.role)).toEqual(['owner', 'principal', 'bursar', 'teacher', 'parent']);
  });
  it('says so plainly when the password is not configured, and never calls the server', async () => {
    vi.stubEnv('VITE_DEMO_PASSWORD', '');
    const { signInAsDemo } = await import('./lib/demo');
    expect(await signInAsDemo('owner')).toBe('The demo is not set up yet.'); expect(signIn).not.toHaveBeenCalled();
  });
  it('signs in with the demo address, and reports a failure without leaking details', async () => {
    vi.stubEnv('VITE_DEMO_PASSWORD', 'a-long-demo-password');
    const { signInAsDemo } = await import('./lib/demo');
    signIn.mockResolvedValueOnce({ error: null });
    expect(await signInAsDemo('teacher')).toBeNull(); expect(signIn).toHaveBeenCalledWith({ email: 'demo-teacher@demo.gradeva.app', password: 'a-long-demo-password' });
    signIn.mockResolvedValueOnce({ error: { message: 'Invalid login credentials for user abc' } });
    expect(await signInAsDemo('teacher')).toBe('Could not open the demo. Please try again in a moment.');
  });
});

describe('school front door', () => {
  const home = async () => { const { SchoolHome } = await import('./pages/SchoolHome'); return render(<MemoryRouter initialEntries={['/']}><Routes><Route path="/" element={<SchoolHome />} /><Route path="/staff" element={<p>STAFF APP</p>} /><Route path="/parent" element={<p>PARENT APP</p>} /></Routes></MemoryRouter>); };
  it('a demo school offers the five people, and staff go to the staff app', async () => {
    vi.stubEnv('VITE_DEMO_PASSWORD', 'a-long-demo-password'); signIn.mockResolvedValue({ error: null });
    await home();
    expect(screen.getAllByRole('button', { name: /Enter as/ })).toHaveLength(5); expect(screen.getByText(/nothing is saved/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Enter as Bursar/ }));
    await waitFor(() => screen.getByText('STAFF APP')); expect(signIn).toHaveBeenCalledWith(expect.objectContaining({ email: 'demo-bursar@demo.gradeva.app' }));
  });
  it('the parent goes to the parent app', async () => {
    vi.stubEnv('VITE_DEMO_PASSWORD', 'a-long-demo-password'); signIn.mockResolvedValue({ error: null });
    await home(); fireEvent.click(screen.getByRole('button', { name: /Enter as Parent/ })); await waitFor(() => screen.getByText('PARENT APP'));
  });
  it('shows an error and stays put when the demo cannot open', async () => {
    vi.stubEnv('VITE_DEMO_PASSWORD', 'a-long-demo-password'); signIn.mockResolvedValue({ error: { message: 'x' } });
    await home(); fireEvent.click(screen.getByRole('button', { name: /Enter as Owner|Enter as Proprietor/ }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/Could not open the demo/)); expect(screen.queryByText('STAFF APP')).toBeNull();
  });
  it('a normal school still offers Parent, Student and School tabs, and no demo buttons', async () => {
    SCHOOL = { school: { id: 's2', name: 'Real School' } };
    await home(); expect(screen.queryByRole('button', { name: /Enter as/ })).toBeNull(); expect(screen.getByText('Parent')).toBeTruthy(); expect(screen.getByText('Student')).toBeTruthy(); expect(screen.getByText('School')).toBeTruthy();
    SCHOOL = { school: { id: 's1', name: 'Greenfield (Demo)', is_demo: true } };
  });
});

describe('demo address', () => {
  it('points at the demo school wherever the site runs', async () => {
    const { schoolHomeUrl } = await import('./lib/tenant');
    const loc = (h: string, port = '') => ({ hostname: h, protocol: 'https:', port, origin: `https://${h}${port ? ':' + port : ''}` });
    expect(schoolHomeUrl('demo', 'gradeva.app', loc('gradeva.app'))).toBe('https://demo.gradeva.app/');
    expect(schoolHomeUrl('demo', 'gradeva.app', loc('www.gradeva.app'))).toBe('https://demo.gradeva.app/');
    expect(schoolHomeUrl('demo', 'gradeva.app', { ...loc('localhost', '5173'), protocol: 'http:' })).toBe('http://demo.localhost:5173/');
    expect(schoolHomeUrl('demo', 'gradeva.app', loc('gradeva-xyz.vercel.app'))).toBe('https://gradeva-xyz.vercel.app/?school=demo');
  });
});

describe('demo notices and links', () => {
  it('the landing page links to the demo school', async () => {
    vi.doMock('./lib/supabase', () => ({ ROOT_DOMAIN: 'gradeva.example', supabase: { from: () => { const c: Record<string, unknown> = {}; for (const k of ['select', 'eq', 'order']) c[k] = () => c; c.then = (f: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(f); return c; } } }));
    vi.resetModules();
    const { Landing } = await import('./pages/Landing');
    render(<MemoryRouter><Landing /></MemoryRouter>);
    const links = screen.getAllByRole('link', { name: /demo school/i });
    expect(links.length).toBeGreaterThanOrEqual(2); expect(links[0].getAttribute('href')).toBe('http://demo.localhost:3000/'); // the test browser runs on localhost:3000
  });
  it('the policy notice does not bother demo visitors', async () => {
    vi.resetModules();
    const { PolicyNotice } = await import('./legal/PolicyNotice');
    const { container, unmount } = render(<MemoryRouter><PolicyNotice /></MemoryRouter>); expect(container.textContent).toBe(''); unmount();
    SCHOOL = { school: { id: 's2', name: 'Real School' } };
    vi.resetModules(); const again = await import('./legal/PolicyNotice');
    render(<MemoryRouter><again.PolicyNotice /></MemoryRouter>); expect(screen.getByText(/updated our policies/i)).toBeTruthy();
    SCHOOL = { school: { id: 's1', name: 'Greenfield (Demo)', is_demo: true } };
  });
});

describe('the front door links to applications', () => {
  it('shows Apply for admission only when the school takes applications', async () => {
    const { SchoolHome } = await import('./pages/SchoolHome');
    SCHOOL = { school: { id: 's3', name: 'Open School', admissions_open: true } as never };
    const a = render(<MemoryRouter><SchoolHome /></MemoryRouter>); expect(screen.getByText('Apply for admission')).toBeTruthy(); a.unmount();
    SCHOOL = { school: { id: 's4', name: 'Closed School', admissions_open: false } as never };
    render(<MemoryRouter><SchoolHome /></MemoryRouter>); expect(screen.queryByText('Apply for admission')).toBeNull();
    SCHOOL = { school: { id: 's1', name: 'Greenfield (Demo)', is_demo: true } };
  });
});
