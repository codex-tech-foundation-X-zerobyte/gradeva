// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fakeDb, type Fake } from './testing/fakeDb';

const h = vi.hoisted(() => ({ db: null as unknown as Fake }));
vi.mock('./lib/supabase', () => ({ supabase: { from: (t: string) => (h.db.client.from as (t: string) => unknown)(t), rpc: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock('./auth/SchoolContext', () => ({ useSchool: () => ({ school: { id: 's1', slug: 'greenfield', name: 'Greenfield' } }) }));
const row = (id: string, name: string, status: string, cls: string | null) => ({ id, admission_no: `A-${id}`, full_name: name, class_id: cls, user_id: null, status, classes: cls ? { name: cls === 'c3' ? 'Primary 3' : 'Primary 4' } : null, student_parents: [{ parents: { id: 'p' + id, full_name: 'P', phone: '2348030000001', user_id: null } }] });
vi.mock('./people/api', () => ({ loadStudents: async () => [row('1', 'Zara Obi', 'active', 'c3'), row('2', 'Amaka Eze', 'active', 'c3'), row('3', 'Bayo Ade', 'active', 'c4'), row('4', 'Gone Kid', 'withdrawn', null)] }));
vi.mock('./results/api', () => ({ loadClasses: async () => [{ id: 'c3', name: 'Primary 3', section: 'primary' }, { id: 'c4', name: 'Primary 4', section: 'primary' }] }));
beforeEach(() => { h.db = fakeDb({ schools: [{ id: 's1', name: 'Greenfield', state: 'Anambra', motto: 'Learn well', logo_url: null, current_session: '2026/2027' }] }); });
afterEach(cleanup);

// ---------- Modules page ----------
it('modules: shows each switch, saves only what changed, and tells the menus to refresh', async () => {
  h.db.store.school_modules = [{ school_id: 's1', module: 'homework', enabled: false }];
  const { ModulesPage } = await import('./school/ModulesPage');
  const changed = vi.fn(); window.addEventListener('gradeva-modules', changed);
  render(<ModulesPage />);
  await waitFor(() => screen.getByLabelText('Homework'));
  expect((screen.getByLabelText('Homework') as HTMLInputElement).checked).toBe(false);
  expect((screen.getByLabelText('Timetable') as HTMLInputElement).checked).toBe(true);
  expect((screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled).toBe(true); // nothing changed yet
  fireEvent.click(screen.getByLabelText('Timetable'));
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => screen.getByRole('status'));
  const call = h.db.calls.find((c) => c.table === 'school_modules' && c.op === 'upsert')!;
  expect(call.payload).toEqual([{ school_id: 's1', module: 'timetable', enabled: false }]);
  expect(changed).toHaveBeenCalled();
  expect(screen.getByText('Boarding')).toBeTruthy(); expect(screen.getAllByText('Coming soon')).toHaveLength(4); // planned, not stored
});
it('modules: a failed save says so and does not claim success', async () => {
  h.db.fail['school_modules.upsert'] = 'denied';
  const { ModulesPage } = await import('./school/ModulesPage');
  render(<ModulesPage />);
  await waitFor(() => screen.getByLabelText('Homework'));
  fireEvent.click(screen.getByLabelText('Homework'));
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => screen.getByRole('alert'));
  expect(screen.queryByRole('status')).toBeNull();
});

// ---------- Staff attendance ----------
const staff = () => [{ school_id: 's1', user_id: 'u1', full_name: 'Mrs Ada', role: 'teacher', active: true }, { school_id: 's1', user_id: 'u2', full_name: 'Mr Bola', role: 'bursar', active: true }, { school_id: 's1', user_id: 'u3', full_name: 'Gone Staff', role: 'teacher', active: false }];
it('staff attendance: lists active staff only, refuses a half-marked register, then saves everyone', async () => {
  h.db.store.members = staff();
  const { StaffAttendance } = await import('./staff/StaffAttendance');
  render(<StaffAttendance />);
  await waitFor(() => screen.getByText('Mrs Ada'));
  expect(screen.queryByText('Gone Staff')).toBeNull();
  fireEvent.click(screen.getByLabelText('Late: Mrs Ada'));
  fireEvent.click(screen.getByRole('button', { name: 'Save register' }));
  expect(screen.getByRole('alert').textContent).toMatch(/1 not marked yet/);
  expect(h.db.calls.some((c) => c.table === 'staff_attendance')).toBe(false);
  fireEvent.click(screen.getByLabelText('Absent: Mr Bola'));
  fireEvent.click(screen.getByRole('button', { name: 'Save register' }));
  await waitFor(() => screen.getByRole('status'));
  const rows = h.db.calls.find((c) => c.table === 'staff_attendance')!.payload as { user_id: string; status: string; school_id: string }[];
  expect(rows.map((r) => [r.user_id, r.status])).toEqual([['u1', 'late'], ['u2', 'absent']]);
  expect(rows.every((r) => r.school_id === 's1')).toBe(true);
});
it('staff attendance: counts update as you mark, and saved marks come back when you reopen the day', async () => {
  h.db.store.members = staff();
  const today = new Date(); const d = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  h.db.store.staff_attendance = [{ school_id: 's1', user_id: 'u1', day: d, status: 'present' }, { school_id: 's1', user_id: 'u2', day: d, status: 'absent' }];
  const { StaffAttendance } = await import('./staff/StaffAttendance');
  render(<StaffAttendance />);
  await waitFor(() => expect(screen.getByLabelText('Present: Mrs Ada').getAttribute('aria-pressed')).toBe('true'));
  expect(screen.getByLabelText('Absent: Mr Bola').getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Mark everyone present' }));
  expect(screen.getByLabelText('Present: Mr Bola').getAttribute('aria-pressed')).toBe('true');
});
it('staff attendance: when the module is off the page says so instead of letting you mark', async () => {
  h.db.store.members = staff(); h.db.store.school_modules = [{ school_id: 's1', module: 'staff_attendance', enabled: false }];
  const { StaffAttendance } = await import('./staff/StaffAttendance');
  render(<StaffAttendance />);
  await waitFor(() => screen.getByText(/switched off/));
  expect(screen.queryByRole('button', { name: 'Save register' })).toBeNull();
});

// ---------- ID cards ----------
it('id cards: only pupils in school, one class or one pupil, QR on the back, print button', async () => {
  const { IdCards } = await import('./idcards/IdCards');
  const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
  const { container } = render(<IdCards />);
  await waitFor(() => screen.getByRole('button', { name: 'Print these cards' }));
  const sheet = () => within(container.querySelector('.idsheet') as HTMLElement);
  expect(sheet().getAllByText(/Zara Obi|Amaka Eze|Bayo Ade/)).toHaveLength(3);
  expect(sheet().queryByText('Gone Kid')).toBeNull(); // withdrawn: no card
  await waitFor(() => expect(container.querySelectorAll('img.id-qr')).toHaveLength(3));
  expect((container.querySelector('img.id-qr') as HTMLImageElement).src).toMatch(/^data:image\/svg\+xml/);
  fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c4' } });
  expect(sheet().getAllByText(/Bayo Ade/)).toHaveLength(1); expect(sheet().queryByText('Zara Obi')).toBeNull();
  fireEvent.change(screen.getByLabelText('Class'), { target: { value: '' } });
  fireEvent.change(screen.getByLabelText('One pupil'), { target: { value: '2' } });
  expect(container.querySelectorAll('.idrow')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Print this pupil' }));
  expect(print).toHaveBeenCalled(); print.mockRestore();
  fireEvent.click(screen.getByLabelText(/Back with QR code/)); expect(container.querySelectorAll('.idcard.back')).toHaveLength(0);
});
it('id cards: the back shows the school, state and parent phone, and the front the pupil details', async () => {
  const { IdCards } = await import('./idcards/IdCards');
  const { container } = render(<IdCards />);
  await waitFor(() => screen.getByRole('button', { name: 'Print these cards' }));
  const front = container.querySelector('.idcard.front')!.textContent!; const back = container.querySelector('.idcard.back')!.textContent!;
  expect(front).toMatch(/Amaka Eze/); expect(front).toMatch(/Primary 3/); expect(front).toMatch(/A-2/); expect(front).toMatch(/2026\/2027/);
  expect(back).toMatch(/Greenfield/); expect(back).toMatch(/Anambra State/); expect(back).toMatch(/2348030000001/);
});

// ---------- Reports centre ----------
it('reports: each role is offered only the reports the database lets it read', async () => {
  const { ReportsCentre } = await import('./reports/ReportsCentre');
  const names = (role: string) => { const r = render(<ReportsCentre role={role} />); const t = [...r.container.querySelectorAll('button.linkish')].map((b) => b.textContent); r.unmount(); return t; };
  expect(names('bursar')).toContain('Debtors'); expect(names('bursar')).not.toContain('Staff list'); expect(names('bursar')).not.toContain('Attendance summary by class');
  expect(names('principal')).not.toContain('Debtors'); expect(names('principal')).toContain('Staff list');
  expect(names('registrar')).toContain('Admissions waiting'); expect(names('registrar')).not.toContain('Daily collection');
  expect(names('owner')).toHaveLength(12); expect(names('teacher')).toHaveLength(0);
  expect(names('principal')).toContain('Promotion list'); expect(names('principal')).toContain('Scores not yet entered'); expect(names('registrar')).not.toContain('Promotion list'); expect(names('bursar')).not.toContain('Scores not yet entered');
  expect(names('principal')).toContain('Subject analysis'); expect(names('bursar')).not.toContain('Subject analysis'); expect(names('registrar')).not.toContain('Subject analysis');
});
it('reports: opens the pupil list, filters by class, offers print and CSV', async () => {
  const { ReportsCentre, csvName } = await import('./reports/ReportsCentre');
  render(<ReportsCentre role="owner" />);
  fireEvent.click(screen.getByRole('button', { name: 'Pupil list by class' }));
  await waitFor(() => screen.getByText('Amaka Eze'));
  expect(screen.queryByText('Gone Kid')).toBeNull();
  expect(screen.getByRole('button', { name: 'Print' })).toBeTruthy(); expect(screen.getByRole('button', { name: 'Download CSV' })).toBeTruthy();
  await waitFor(() => expect(within(screen.getByLabelText('Class')).getAllByRole('option')).toHaveLength(3));
  fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'Primary 4' } });
  await waitFor(() => expect(screen.queryByText('Amaka Eze')).toBeNull());
  expect(screen.getByText('Bayo Ade')).toBeTruthy();
  expect(csvName('Fee balances by class (current term)')).toBe('fee-balances-by-class-current-term.csv');
});
it('reports: pupils who left show here, and a staff report reads the members table', async () => {
  h.db.store.members = staff();
  const { ReportsCentre } = await import('./reports/ReportsCentre');
  render(<ReportsCentre role="owner" />);
  fireEvent.click(screen.getByRole('button', { name: 'Pupils who have left' }));
  await waitFor(() => screen.getByText('Gone Kid')); expect(screen.getByText('Withdrawn')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Staff list' }));
  await waitFor(() => screen.getByText('Gone Staff')); expect(screen.getByText('Disabled')).toBeTruthy();
});

// ---------- Menus and sections line up ----------
it('every new menu item opens a real screen for the roles that have it (no "next screen to build" card)', async () => {
  const { renderSection } = await import('./workspace/registry');
  const { NAV } = await import('./lib/roles');
  const want: [string, string][] = [['owner', 'Reports'], ['owner', 'ID cards'], ['owner', 'Staff attendance'], ['owner', 'Modules'], ['principal', 'Reports'], ['principal', 'Staff attendance'], ['bursar', 'Reports'], ['registrar', 'Reports'], ['registrar', 'ID cards'], ['owner', 'Birthdays'], ['principal', 'Birthdays'], ['owner', 'Staff leave'], ['principal', 'Staff leave'], ['teacher', 'Staff leave'], ['bursar', 'Staff leave'], ['registrar', 'Staff leave'], ['owner', 'Lesson plans'], ['principal', 'Lesson plans'], ['teacher', 'Lesson plans'], ['owner', 'Start a new term'], ['owner', 'Storage and AI']];
  for (const [role, section] of want) {
    expect(NAV[role as keyof typeof NAV]).toContain(section);
    expect(renderSection(role as never, section), `${role}/${section}`).not.toBeNull();
  }
  expect(renderSection('teacher', 'Modules')).toBeNull(); // only the proprietor can switch modules
  expect(renderSection('principal', 'ID cards')).toBeNull();
});
