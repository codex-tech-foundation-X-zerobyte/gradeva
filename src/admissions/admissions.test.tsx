// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { friendlyApplyError, validateApplication } from './logic';

const rpc = vi.fn(); const update = vi.fn(); const del = vi.fn(); const invoke = vi.fn();
let INFO: unknown = [{ name: 'Alpha School', admissions_open: true, classes: ['Primary 1', 'Primary 3'] }];
let APPS: unknown[] = []; let OPEN = true; let LINK: unknown[] = [{ parent_id: 'p1', parents: { id: 'p1', user_id: null } }];
const MAKE = vi.fn();
vi.mock('../lib/supabase', () => ({ ROOT_DOMAIN: 'gradeva.example', supabase: {
  functions: { invoke: (n: string, o: unknown) => { invoke(n, o); return Promise.resolve((invoke as unknown as { next?: unknown }).next ?? { data: { ok: true }, error: null }); } },
  rpc: (n: string, a: unknown) => { rpc(n, a); return Promise.resolve(n === 'get_apply_info' ? { data: INFO, error: null } : (rpc as unknown as { next?: unknown }).next ?? { error: null }); },
  from: (t: string) => { const c: Record<string, unknown> = {}; for (const k of ['select', 'eq', 'order', 'limit']) c[k] = () => c;
    c.single = () => Promise.resolve({ data: { admissions_open: OPEN } });
    c.update = (v: unknown) => ({ eq: () => { update(t, v); return Promise.resolve({ error: null }); } });
    c.delete = () => ({ eq: (_k: string, id: string) => { del(id); return Promise.resolve({ error: null }); } });
    c.then = (f: (v: unknown) => unknown) => Promise.resolve({ data: t === 'applications' ? APPS : t === 'student_parents' ? LINK : [], error: null }).then(f); return c; } } }));
const SCHOOL = { slug: 'alpha', school: { id: 's1', slug: 'alpha', name: 'Alpha School', admissions_open: true } };
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => SCHOOL }));
vi.mock('../pages/Brand', () => ({ AuthShell: ({ title, subtitle, children }: { title: string; subtitle?: string; children: unknown }) => <div><h1>{title}</h1><p>{subtitle}</p>{children as never}</div> }));
vi.mock('../people/api', () => ({ loadClasses: async () => [{ id: 'c1', name: 'Primary 1' }, { id: 'c3', name: 'Primary 3' }], loadStudents: async () => [{ admission_no: `ADM/${new Date().getFullYear()}/007` }, { admission_no: `ADM/${new Date().getFullYear()}/010` }, { admission_no: 'ADM/1999/099' }], makeLogins: (...a: unknown[]) => MAKE(...a) }));
beforeEach(() => { MAKE.mockReset(); MAKE.mockResolvedValue({ creds: [{ id: 'p1', login: '2348031234567', secret: 'Zq7mKp2x' }], error: null }); LINK = [{ parent_id: 'p1', parents: { id: 'p1', user_id: null } }]; rpc.mockReset(); invoke.mockReset(); (invoke as unknown as { next?: unknown }).next = undefined; update.mockReset(); del.mockReset(); (rpc as unknown as { next?: unknown }).next = undefined; OPEN = true; INFO = [{ name: 'Alpha School', admissions_open: true, classes: ['Primary 1', 'Primary 3'] }]; }); afterEach(cleanup);

describe('checks before sending', () => {
  const ok = { child: 'Ada Obi', dob: '2020-05-01', className: 'Primary 1', parent: 'Mrs Obi', phone: '0803 123 4567', note: '' };
  it('accepts a good form and every phone style', () => { expect(validateApplication(ok, '2026-12-03')).toBeNull(); for (const p of ['08031234567', '8031234567', '+234 803 123 4567', '2348031234567']) expect(validateApplication({ ...ok, phone: p })).toBeNull(); });
  it('explains each mistake', () => {
    expect(validateApplication({ ...ok, child: 'A' })).toMatch(/child/); expect(validateApplication({ ...ok, dob: '2999-01-01' }, '2026-12-03')).toMatch(/date of birth/);
    expect(validateApplication({ ...ok, className: '' })).toMatch(/class/); expect(validateApplication({ ...ok, parent: '' })).toMatch(/parent/);
    expect(validateApplication({ ...ok, phone: '12345' })).toMatch(/phone/); expect(validateApplication({ ...ok, note: 'x'.repeat(501) })).toMatch(/500/);
  });
  it('shows our own messages and hides anything else', () => {
    expect(friendlyApplyError('This phone number has applied a few times today. Please wait, or call the school.')).toMatch(/few times today/);
    expect(friendlyApplyError('permission denied for table applications')).toBe('Could not send your application. Please try again, or call the school.'); expect(friendlyApplyError(undefined)).toMatch(/Could not send/);
  });
});

describe('the public form', () => {
  const fill = () => {
    fireEvent.change(screen.getByLabelText(/Child's full name/), { target: { value: 'Ada Obi' } }); fireEvent.change(screen.getByLabelText(/Class applying for/), { target: { value: 'Primary 1' } });
    fireEvent.change(screen.getByLabelText(/Parent's name/), { target: { value: 'Mrs Obi' } }); fireEvent.change(screen.getByLabelText(/Phone number/), { target: { value: '08031234567' } });
  };
  const open = async () => { const { ApplyPage } = await import('./ApplyPage'); render(<MemoryRouter><ApplyPage /></MemoryRouter>); await waitFor(() => screen.getByLabelText(/Child's full name/)); };
  it('sends the application with the school, and thanks the parent', async () => {
    await open(); fill(); fireEvent.click(screen.getByRole('button', { name: 'Send application' }));
    await waitFor(() => screen.getByText(/Thank you/));
    expect(invoke).toHaveBeenCalledWith('submit-application', { body: { slug: 'alpha', child: 'Ada Obi', dob: null, class_wanted: 'Primary 1', parent: 'Mrs Obi', phone: '08031234567', note: null, captcha: null } });
    expect(rpc).not.toHaveBeenCalledWith('submit_application', expect.anything());   // the database function is no longer reachable from the browser
  });
  it('stops a mistake before it reaches the server', async () => {
    await open(); fill(); fireEvent.change(screen.getByLabelText(/Phone number/), { target: { value: '123' } }); fireEvent.click(screen.getByRole('button', { name: 'Send application' }));
    expect(screen.getByRole('alert').textContent).toMatch(/valid phone/); expect(invoke).not.toHaveBeenCalled();
  });
  it('a robot that fills the hidden box is thanked but nothing is sent', async () => {
    await open(); fill(); fireEvent.change(screen.getByLabelText('Website'), { target: { value: 'http://spam' } }); fireEvent.click(screen.getByRole('button', { name: 'Send application' }));
    await waitFor(() => screen.getByText(/Thank you/)); expect(invoke).not.toHaveBeenCalled();
  });
  it('shows the school message when the server says too many tries', async () => {
    (invoke as unknown as { next?: unknown }).next = { data: { error: 'This phone number has applied a few times today. Please wait, or call the school.' }, error: null };
    await open(); fill(); fireEvent.click(screen.getByRole('button', { name: 'Send application' })); await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/few times today/)); expect(screen.queryByText(/Thank you/)).toBeNull();
  });
  it('says plainly when the school is not taking applications', async () => {
    INFO = [{ name: 'Alpha School', admissions_open: false, classes: [] }]; const { ApplyPage } = await import('./ApplyPage'); render(<MemoryRouter><ApplyPage /></MemoryRouter>);
    await waitFor(() => screen.getByText(/not taking applications online/)); expect(screen.queryByLabelText(/Child's full name/)).toBeNull();
  });
});

describe('the registrar screen', () => {
  const app = (id: string, status: string, over = {}) => ({ id, child_name: `Child ${id}`, date_of_birth: null, class_wanted: 'Primary 3', parent_name: 'Mrs P', parent_phone: '2348031234567', note: null, status, decision_note: null, created_at: '2026-12-01T10:00:00Z', ...over });
  const page = async () => { const { AdmissionsPage } = await import('./AdmissionsPage'); render(<MemoryRouter><AdmissionsPage /></MemoryRouter>); await waitFor(() => screen.getByText('Online admission')); };
  it('shows the share link, and switches applications off and on', async () => {
    APPS = []; await page(); expect(document.body.textContent).toMatch(/Share this link: http:\/\/alpha\.localhost:3000\/apply/);
    fireEvent.click(screen.getByRole('button', { name: 'Stop taking applications' })); await waitFor(() => expect(update).toHaveBeenCalledWith('schools', { admissions_open: false }));
  });
  it('lists who needs a decision, hides decided ones until asked, and can decline or waitlist', async () => {
    APPS = [app('1', 'new'), app('2', 'admitted'), app('3', 'declined')]; await page();
    expect(screen.getByText('Child 1')).toBeTruthy(); expect(screen.queryByText('Child 2')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Waiting list' })); await waitFor(() => expect(rpc).toHaveBeenCalledWith('decide_application', { p_id: '1', p_status: 'waitlist', p_note: null }));
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'all' } }); expect(screen.getByText('Child 2')).toBeTruthy(); expect(screen.getByText('Child 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' })); await waitFor(() => expect(del).toHaveBeenCalledWith('3'));
  });
  it('admitting suggests the class the parent asked for and the next admission number, and needs a class', async () => {
    APPS = [app('1', 'new')]; await page(); fireEvent.click(screen.getByRole('button', { name: 'Admit' }));
    await waitFor(() => expect((screen.getByLabelText('Admission number') as HTMLInputElement).value).toBe(`ADM/${new Date().getFullYear()}/011`)); // after 007 and 010 this year; another year's numbers are ignored
    expect((screen.getByLabelText('Class to admit to') as HTMLSelectElement).value).toBe('c3');
    fireEvent.change(screen.getByLabelText('Class to admit to'), { target: { value: '' } }); fireEvent.click(screen.getAllByRole('button', { name: 'Admit' })[0]);
    expect(screen.getByRole('alert').textContent).toMatch(/Choose the class/);
    fireEvent.change(screen.getByLabelText('Class to admit to'), { target: { value: 'c1' } }); fireEvent.click(screen.getAllByRole('button', { name: 'Admit' })[0]);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('admit_application', { p_id: '1', p_class: 'c1', p_admission_no: `ADM/${new Date().getFullYear()}/011` }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Child 1 is admitted/));
    await waitFor(() => expect(screen.getByText('Zq7mKp2x')).toBeTruthy()); expect(MAKE).toHaveBeenCalledWith('create', 'parent', 's1', ['p1']);
  });
  it('tells the registrar when the admission number is already used', async () => {
    (rpc as unknown as { next?: unknown }).next = { error: { message: 'that admission number is already used' } };
    APPS = [app('1', 'new')]; await page(); fireEvent.click(screen.getByRole('button', { name: 'Admit' })); await waitFor(() => screen.getByLabelText('Admission number'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Admit' })[0]); await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/already used/));
  });
  const admitFirst = async () => { APPS = [app('1', 'new')]; (rpc as unknown as { next?: unknown }).next = { data: 'stu-1', error: null }; await page(); fireEvent.click(screen.getByRole('button', { name: 'Admit' })); await waitFor(() => screen.getByLabelText('Admission number')); fireEvent.change(screen.getByLabelText('Class to admit to'), { target: { value: 'c1' } }); };
  it('admit with the box ticked makes the parent login from the pupil the database returned and shows it once', async () => {
    await admitFirst(); fireEvent.click(screen.getAllByRole('button', { name: 'Admit' })[0]);
    await waitFor(() => screen.getByText('Zq7mKp2x')); expect(screen.getByRole('status').textContent).toMatch(/cannot be shown again/); expect(screen.getByText('2348031234567')).toBeTruthy();
  });
  it('admit with the box unticked makes no login', async () => {
    await admitFirst(); fireEvent.click(screen.getByLabelText("Create the parent's login")); fireEvent.click(screen.getAllByRole('button', { name: 'Admit' })[0]);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Create the parent's login later from Students/)); expect(MAKE).not.toHaveBeenCalled(); expect(screen.queryByText('Zq7mKp2x')).toBeNull();
  });
  it('a parent who already has a login is not given a second one, and is told the child was added to it', async () => {
    LINK = [{ parent_id: 'p1', parents: { id: 'p1', user_id: 'u-existing' } }]; await admitFirst(); fireEvent.click(screen.getAllByRole('button', { name: 'Admit' })[0]);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/already has a parent login/)); expect(MAKE).not.toHaveBeenCalled();
  });
  it('if the login cannot be made the child is still admitted and the registrar is told where to finish', async () => {
    MAKE.mockResolvedValue({ creds: [], error: 'x' }); await admitFirst(); fireEvent.click(screen.getAllByRole('button', { name: 'Admit' })[0]);
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/admitted, but the parent's login could not be made/));
  });
});
