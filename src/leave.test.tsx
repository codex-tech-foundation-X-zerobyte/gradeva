// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const rpc = vi.fn(); const reload = vi.fn();
vi.mock('./lib/supabase', () => ({ supabase: { rpc: (...a: unknown[]) => { rpc(...a); return Promise.resolve({ error: null }); }, functions: { invoke: vi.fn() } } }));
const SCHOOL = { school: { id: 's1' } }; vi.mock('./auth/SchoolContext', () => ({ useSchool: () => SCHOOL }));
const row = (id: string, name: string, status: string) => ({ id, admission_no: id, full_name: name, class_id: status === 'active' ? 'c3' : null, user_id: null, status, classes: status === 'active' ? { name: 'Primary 3' } : null, student_parents: [] });
vi.mock('./people/api', () => ({ loadStudents: async () => { reload(); return [row('A1', 'Amaka', 'active'), row('G1', 'Grad Pupil', 'graduated')]; }, loadClasses: async () => [{ id: 'c3', name: 'Primary 3', section: 'primary' }], makeLogins: vi.fn() }));
vi.mock('./storage/PupilDocuments', () => ({ PupilDocuments: () => null }));
beforeEach(() => { rpc.mockReset(); reload.mockReset(); }); afterEach(cleanup);

it('lists only pupils in school until you pick another status', async () => {
  const { StudentsPage } = await import('./people/PeoplePages');
  render(<StudentsPage />);
  await waitFor(() => screen.getByText('Amaka'));
  expect(screen.queryByText('Grad Pupil')).toBeNull();
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'graduated' } });
  expect(screen.getByText('Grad Pupil')).toBeTruthy(); expect(screen.queryByText('Amaka')).toBeNull();
});

it('withdrawing asks first, then calls the server with the reason and note', async () => {
  const { StudentsPage } = await import('./people/PeoplePages');
  render(<StudentsPage />);
  await waitFor(() => screen.getByText('Amaka'));
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'transferred' } });
  fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Moved to Lagos' } });
  fireEvent.click(screen.getByRole('button', { name: /Mark as transferred/ }));
  expect(rpc).not.toHaveBeenCalled(); // needs a second, explicit confirm
  fireEvent.click(screen.getByRole('button', { name: 'Yes, confirm' }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith('leave_school', { p_id: 'A1', p_status: 'transferred', p_note: 'Moved to Lagos' }));
});

it('bringing a pupil back needs a class', async () => {
  const { StudentsPage } = await import('./people/PeoplePages');
  render(<StudentsPage />);
  await waitFor(() => screen.getByText('Amaka'));
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'graduated' } });
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  fireEvent.click(screen.getByRole('button', { name: 'Bring back to school' }));
  expect(screen.getByRole('alert').textContent).toMatch(/Choose the class/); expect(rpc).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Class to return to'), { target: { value: 'c3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Bring back to school' }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith('reinstate_student', { p_id: 'G1', p_class: 'c3' }));
});
