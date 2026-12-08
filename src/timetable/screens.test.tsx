// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fakeDb, type Fake } from '../testing/fakeDb';

let db: Fake;
vi.mock('../lib/supabase', () => ({ supabase: { from: (t: string) => (db.client.from as (t: string) => unknown)(t), rpc: (n: string, a: unknown) => db.client.rpc(n, a) } }));
const SCHOOL = { school: { id: 's1' } }; const AUTH = { session: { user: { id: 't1' } } };
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => SCHOOL })); vi.mock('../auth/AuthContext', () => ({ useAuth: () => AUTH }));
vi.mock('../results/api', () => ({
  loadClasses: async () => [{ id: 'c3', name: 'Primary 3', section: 'primary' }, { id: 'c4', name: 'Primary 4', section: 'primary' }],
  loadSubjects: async () => [{ section: 'primary', name: 'Maths' }, { section: 'primary', name: 'English' }],
  loadAssignments: async () => [{ class_id: 'c3', subject: null }], loadPupils: async () => [{ id: 'p1' }, { id: 'p2' }] }));
const PERIODS = [{ school_id: 's1', period: 1, label: 'First', starts: '08:00', ends: '08:40', is_break: false }, { school_id: 's1', period: 2, label: 'Break', starts: '08:40', ends: '09:00', is_break: true }, { school_id: 's1', period: 3, label: 'Third', starts: '09:00', ends: '09:40', is_break: false }];
beforeEach(() => { db = fakeDb({ timetable_periods: PERIODS, members: [{ school_id: 's1', user_id: 't1', full_name: 'Mrs One', role: 'teacher' }, { school_id: 's1', user_id: 't2', full_name: 'Mr Two', role: 'teacher' }], timetable_slots: [] }); }); afterEach(cleanup);

it('editor: saves a lesson as you choose it, adds the teacher, shows break rows, and clears a lesson', async () => {
  const { TimetableEditor } = await import('./TimetablePages');
  render(<TimetableEditor />); await waitFor(() => screen.getByLabelText('Class'));
  fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c3' } });
  await waitFor(() => screen.getByLabelText('Monday First subject'));
  expect(screen.getAllByText('Break').length).toBeGreaterThan(0); expect(screen.queryByLabelText('Monday Break subject')).toBeNull(); // no lessons in a break
  fireEvent.change(screen.getByLabelText('Monday First subject'), { target: { value: 'Maths' } });
  await waitFor(() => expect(db.store.timetable_slots).toHaveLength(1));
  expect(db.store.timetable_slots[0]).toMatchObject({ school_id: 's1', class_id: 'c3', day: 1, period: 1, subject: 'Maths', teacher_id: null });
  fireEvent.change(await screen.findByLabelText('Monday First teacher'), { target: { value: 't2' } });
  await waitFor(() => expect(db.store.timetable_slots[0]).toMatchObject({ teacher_id: 't2' })); expect(db.store.timetable_slots).toHaveLength(1); // changed, not duplicated
  fireEvent.change(screen.getByLabelText('Monday First subject'), { target: { value: '' } });
  await waitFor(() => expect(db.store.timetable_slots).toHaveLength(0));
});

it('editor: a teacher already teaching elsewhere gets a plain explanation and nothing changes', async () => {
  const { TimetableEditor } = await import('./TimetablePages');
  render(<TimetableEditor />); await waitFor(() => screen.getByLabelText('Class')); fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c3' } });
  await waitFor(() => screen.getByLabelText('Monday First subject')); fireEvent.change(screen.getByLabelText('Monday First subject'), { target: { value: 'Maths' } });
  await waitFor(() => expect(db.store.timetable_slots).toHaveLength(1));
  db.fail['timetable_slots.upsert'] = 'duplicate key value violates unique constraint "timetable_teacher_once"';
  fireEvent.change(await screen.findByLabelText('Monday First teacher'), { target: { value: 't1' } });
  await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/already teaching another class/)); expect(db.store.timetable_slots[0].teacher_id).toBeNull();
});

it('periods: sets up the day from nothing, refuses backwards times, and will not remove a period that has lessons', async () => {
  db = fakeDb({ timetable_periods: [], members: [], timetable_slots: [] });
  const { TimetableEditor } = await import('./TimetablePages');
  render(<TimetableEditor />); await waitFor(() => screen.getByRole('button', { name: 'Set up periods' })); fireEvent.click(screen.getByRole('button', { name: 'Set up periods' }));
  fireEvent.change(screen.getByLabelText('Period 1 ends'), { target: { value: '07:00' } }); fireEvent.click(screen.getByRole('button', { name: 'Save periods' }));
  expect(screen.getByRole('alert').textContent).toMatch(/must start before it ends/); expect(db.store.timetable_periods).toHaveLength(0);
  fireEvent.change(screen.getByLabelText('Period 1 ends'), { target: { value: '08:40' } }); fireEvent.click(screen.getByRole('button', { name: 'Save periods' }));
  await waitFor(() => expect(db.store.timetable_periods).toHaveLength(1)); expect(db.store.timetable_periods[0]).toMatchObject({ school_id: 's1', period: 1, starts: '08:00', ends: '08:40', is_break: false });
});
it('periods: removing one that still has lessons is refused', async () => {
  db = fakeDb({ timetable_periods: PERIODS, members: [], timetable_slots: [{ school_id: 's1', class_id: 'c3', day: 1, period: 3, subject: 'Maths', teacher_id: null }] });
  const { TimetableEditor } = await import('./TimetablePages');
  render(<TimetableEditor />); await waitFor(() => screen.getByRole('button', { name: 'Change periods' })); fireEvent.click(screen.getByRole('button', { name: 'Change periods' }));
  fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[2]); fireEvent.click(screen.getByRole('button', { name: 'Save periods' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/still has lessons/)); expect(db.store.timetable_periods).toHaveLength(3);
});

it('teacher: sees only their own lessons with the class name', async () => {
  db = fakeDb({ timetable_periods: PERIODS, timetable_slots: [{ school_id: 's1', class_id: 'c3', day: 2, period: 1, subject: 'Maths', teacher_id: 't1' }, { school_id: 's1', class_id: 'c4', day: 3, period: 3, subject: 'English', teacher_id: 't2' }] });
  const { MyTimetable } = await import('./TimetablePages'); render(<MyTimetable />); await waitFor(() => screen.getByText('My timetable'));
  expect(screen.getByText('Maths')).toBeTruthy(); expect(screen.getByText('Primary 3')).toBeTruthy(); expect(screen.queryByText('English')).toBeNull();
});
it('family: one grid for two children in the same class, titled with both names', async () => {
  db = fakeDb({ timetable_periods: PERIODS, students: [{ school_id: 's1', id: 'k1', full_name: 'Amaka Eze', class_id: 'c3' }, { school_id: 's1', id: 'k2', full_name: 'Tobe Eze', class_id: 'c3' }, { school_id: 's1', id: 'k3', full_name: 'Left Pupil', class_id: null }], timetable_slots: [{ school_id: 's1', class_id: 'c3', day: 1, period: 1, subject: 'Maths', teacher_id: null }] });
  const { FamilyTimetable } = await import('./TimetablePages'); render(<FamilyTimetable />); await waitFor(() => screen.getByText('Amaka Eze and Tobe Eze'));
  expect(screen.getByText('Maths')).toBeTruthy(); expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(1);
});
it('family: says so when no timetable has been set up', async () => {
  db = fakeDb({ timetable_periods: [], students: [], timetable_slots: [] }); const { FamilyTimetable } = await import('./TimetablePages'); render(<FamilyTimetable />);
  await waitFor(() => expect(screen.getByText(/has not been set up yet/)).toBeTruthy());
});
