// @vitest-environment jsdom
// A real school outgrows one request fast: the server returns at most 1000 rows and does not say it stopped. These screens
// read a whole school's rows, so each is checked against a database that behaves the same way (see testing/fakeDb MAX_ROWS).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { fakeDb, MAX_ROWS, type Fake } from './testing/fakeDb';

let db: Fake;
vi.mock('./lib/supabase', () => ({ supabase: { from: (t: string) => (db.client.from as (t: string) => unknown)(t), rpc: (n: string, a: unknown) => db.client.rpc(n, a), functions: { invoke: vi.fn() } } }));
vi.mock('./auth/SchoolContext', () => ({ useSchool: () => ({ school: { id: 's1', name: 'Test school' } }) }));
vi.mock('./auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u1' } } }) }));
vi.mock('./results/api', () => ({
  loadClasses: async () => [{ id: 'c1', name: 'Primary 1', section: 'primary' }],
  loadPupils: async () => [{ id: 'p1', full_name: 'Amaka', class_id: 'c1' }],
  loadAssignments: async () => [],
}));
afterEach(cleanup);

it('the fake database really does stop at 1000 rows, as the server does', async () => {
  db = fakeDb({ things: Array.from({ length: 2500 }, (_, i) => ({ id: `t${i}` })) });
  const r = await (db.client.from('things') as unknown as PromiseLike<{ data: unknown[] }>);
  expect(r.data).toHaveLength(MAX_ROWS);
});

it('attendance overview: shows the totals the server worked out, so a big school is never cut at 1000 marks', async () => {
  // The server counted 2500 marks (1000 present, 1500 absent): 40%. The phone only ever receives these few numbers.
  db = fakeDb();
  const overview = { classes: [{ class_id: 'c1', present: 1000, late: 0, absent: 1500 }], often: [{ student_id: 'p1', full_name: 'Amaka', class_id: 'c1', days: 12 }] };
  const rpc = vi.fn(async () => ({ data: overview, error: null })); (db.client as { rpc: unknown }).rpc = rpc;
  const { Overview } = await import('./attendance/Pages');
  render(<Overview />);
  const row = (await screen.findAllByText('Primary 1'))[0].closest('tr')!;
  expect(within(row).getByText('40%')).toBeTruthy();
  expect(screen.getByText('12 days')).toBeTruthy(); // and the often-absent pupil, named by the server
  expect(rpc).toHaveBeenCalledWith('attendance_overview', { p_school: 's1', p_days: 30 });
});

it('attendance overview: a class with no marks says no register yet, and an empty often-absent list says no one', async () => {
  db = fakeDb(); (db.client as { rpc: unknown }).rpc = async () => ({ data: { classes: [], often: [] }, error: null });
  const { Overview } = await import('./attendance/Pages');
  render(<Overview />);
  expect(await screen.findByText('No register yet')).toBeTruthy();
  expect(screen.getByText('No one yet.')).toBeTruthy();
});

it('attendance overview: if the server cannot be reached it says so instead of staying on Loading forever', async () => {
  db = fakeDb(); (db.client as { rpc: unknown }).rpc = async () => ({ data: null, error: { message: 'TypeError: Failed to fetch' } });
  const { Overview } = await import('./attendance/Pages');
  render(<Overview />);
  expect(await screen.findByText(/Could not load the attendance overview/)).toBeTruthy();
});

it('parents: all 1200 are listed, and the bulk button says what one click really does', { timeout: 20000 }, async () => {
  db = fakeDb({ parents: Array.from({ length: 1200 }, (_, i) => ({ id: `p${String(i).padStart(4, '0')}`, school_id: 's1', full_name: `Parent ${String(i).padStart(4, '0')}`, phone: '08030000000', user_id: null, student_parents: [] })) });
  const { ParentsPage } = await import('./people/PeoplePages');
  render(<ParentsPage />);
  const btn = await screen.findByRole('button', { name: /Create logins for the next 200 of 1200 parents without one/ });
  expect(btn).toBeTruthy();
  await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(1201)); // header plus every parent
});

it('parents: the button names the real number when it is small, and handles one', async () => {
  db = fakeDb({ parents: [{ id: 'p1', school_id: 's1', full_name: 'Mrs Okafor', phone: '08030000001', user_id: null, student_parents: [] }, { id: 'p2', school_id: 's1', full_name: 'Mr Bello', phone: '08030000002', user_id: 'x', student_parents: [] }] });
  const { ParentsPage } = await import('./people/PeoplePages');
  render(<ParentsPage />);
  expect(await screen.findByRole('button', { name: 'Create logins for 1 parent without one' })).toBeTruthy();
});

beforeEach(() => { db = fakeDb(); });
