// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fakeDb, type Fake } from '../testing/fakeDb';

let db: Fake;
vi.mock('../lib/supabase', () => ({ supabase: { from: (t: string) => (db.client.from as (t: string) => unknown)(t) } }));
const SCHOOL = { school: { id: 's1' } }; const AUTH = { session: { user: { id: 't1' } } };
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => SCHOOL })); vi.mock('../auth/AuthContext', () => ({ useAuth: () => AUTH }));
vi.mock('../results/api', () => ({
  loadClasses: async () => [{ id: 'c3', name: 'Primary 3', section: 'primary' }, { id: 'c4', name: 'Primary 4', section: 'primary' }],
  loadSubjects: async () => [{ section: 'primary', name: 'Maths' }], loadAssignments: async () => [{ class_id: 'c3', subject: null }],
  loadPupils: async () => [{ id: 'k1' }, { id: 'k2' }, { id: 'k3' }] }));
const iso = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const hw = (id: string, cls: string, due: number, over = {}) => ({ id, school_id: 's1', class_id: cls, subject: 'Maths', title: `Task ${id}`, details: null, due_date: iso(due), created_at: '2026-12-01T00:00:00Z', ...over });
beforeEach(() => { db = fakeDb({ homework: [hw('a', 'c3', 3), hw('b', 'c3', -5), hw('c', 'c4', 2)], homework_done: [{ homework_id: 'a', student_id: 'k1' }, { homework_id: 'a', student_id: 'k2' }] }); }); afterEach(cleanup);

it('teacher: shows only the chosen class, with how many have done it, upcoming first', async () => {
  const { TeacherHomework } = await import('./HomeworkPages'); render(<TeacherHomework />); await waitFor(() => screen.getByLabelText('Class'));
  expect(screen.getAllByRole('option', { name: /Primary/ })).toHaveLength(1); // only the class they are assigned to
  fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c3' } });
  await waitFor(() => screen.getByText(/Task a/)); expect(screen.queryByText(/Task c/)).toBeNull();
  const text = document.querySelector('tbody')!.textContent!; expect(text.indexOf('Task a')).toBeLessThan(text.indexOf('Task b'));
  expect(screen.getByText('2 of 3 done')).toBeTruthy(); expect(screen.getByText('Due in 3 days')).toBeTruthy(); expect(screen.getByText('Past due')).toBeTruthy();
});
it('teacher: checks the form, then sets the homework for the class', async () => {
  const { TeacherHomework } = await import('./HomeworkPages'); render(<TeacherHomework />); await waitFor(() => screen.getByLabelText('Class')); fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c3' } });
  await waitFor(() => screen.getByText('Set homework', { selector: 'h3' }));
  fireEvent.click(screen.getByRole('button', { name: 'Set homework' })); expect(screen.getByRole('alert').textContent).toMatch(/subject/); expect(db.store.homework).toHaveLength(3);
  fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'English' } }); fireEvent.change(screen.getByLabelText('What to do'), { target: { value: 'Essay' } }); fireEvent.change(screen.getByLabelText('Due on'), { target: { value: iso(4) } });
  fireEvent.click(screen.getByRole('button', { name: 'Set homework' })); await waitFor(() => expect(db.store.homework).toHaveLength(4));
  expect(db.store.homework[3]).toMatchObject({ school_id: 's1', class_id: 'c3', subject: 'English', title: 'Essay', details: null, due_date: iso(4) });
  expect(screen.getByRole('status').textContent).toMatch(/Parents have been told/);
});
it('teacher: a server refusal is explained, and removing asks first', async () => {
  const { TeacherHomework } = await import('./HomeworkPages'); render(<TeacherHomework />); await waitFor(() => screen.getByLabelText('Class')); fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c3' } });
  await waitFor(() => screen.getByText(/Task a/)); db.fail['homework.insert'] = 'new row violates row-level security policy for table "homework"';
  fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'English' } }); fireEvent.change(screen.getByLabelText('What to do'), { target: { value: 'Essay' } }); fireEvent.change(screen.getByLabelText('Due on'), { target: { value: iso(4) } });
  fireEvent.click(screen.getByRole('button', { name: 'Set homework' })); await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/only set it for your own classes/));
  fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]); expect(db.store.homework).toHaveLength(3); fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' })); await waitFor(() => expect(db.store.homework).toHaveLength(2));
});
it('family: each child sees their own class, ticks homework done, and can undo', async () => {
  db = fakeDb({ students: [{ school_id: 's1', id: 'k1', full_name: 'Amaka Eze', class_id: 'c3' }, { school_id: 's1', id: 'k4', full_name: 'Tobe Eze', class_id: 'c4' }], homework: db.store.homework, homework_done: [] });
  const { FamilyHomework } = await import('./HomeworkPages'); render(<FamilyHomework />); await waitFor(() => screen.getByText('Amaka Eze'));
  const amaka = screen.getByText('Amaka Eze').closest('section')!; expect(amaka.textContent).toMatch(/Task a/); expect(amaka.textContent).not.toMatch(/Task c/);
  expect(screen.getByText('Tobe Eze').closest('section')!.textContent).toMatch(/Task c/);
  fireEvent.click(screen.getByRole('button', { name: 'Mark done: Amaka Eze, Task a' })); await waitFor(() => expect(db.store.homework_done).toEqual([{ homework_id: 'a', student_id: 'k1' }].map((x) => expect.objectContaining(x))));
  fireEvent.click(await screen.findByRole('button', { name: 'Undo done: Amaka Eze, Task a' })); await waitFor(() => expect(db.store.homework_done).toHaveLength(0));
});
it('family: says so when there is no homework', async () => {
  db = fakeDb({ students: [{ school_id: 's1', id: 'k1', full_name: 'Amaka Eze', class_id: 'c3' }], homework: [], homework_done: [] });
  const { FamilyHomework } = await import('./HomeworkPages'); render(<FamilyHomework />); await waitFor(() => expect(screen.getByText('No homework has been set.')).toBeTruthy());
});
