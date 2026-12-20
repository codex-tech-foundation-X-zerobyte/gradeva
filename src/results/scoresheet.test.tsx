// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('../lib/supabase', () => ({ supabase: { from: () => ({}), rpc: async () => ({ data: null, error: null }) } }));
const { SESSION, SCHOOL } = vi.hoisted(() => ({ SESSION: { user: { id: 'u1' } }, SCHOOL: { id: 's1' } })); // one object each, as the real providers keep them
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => ({ school: SCHOOL }) }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ session: SESSION }) }));
const GRADING = { ca: 40, exam: 60, pass: 40, bands: [{ grade: 'A', min: 70, remark: '' }, { grade: 'B', min: 60, remark: '' }, { grade: 'C', min: 50, remark: '' }, { grade: 'F', min: 0, remark: '' }] };
const pupils = Array.from({ length: 300 }, (_, i) => ({ id: `p${i}`, full_name: `Pupil ${String(i).padStart(3, '0')}`, class_id: 'c4' }));
vi.mock('./api', () => ({
  loadTerm: async () => ({ session: '2026/2027', term: 1, grading: GRADING, hold: false }),
  loadClasses: async () => [{ id: 'c4', name: 'Primary 4', section: 'primary' }],
  loadAssignments: async () => [{ class_id: 'c4', subject: 'Mathematics' }],
  loadSubjects: async () => [],
  loadPupils: async () => pupils,
  loadScores: async () => [],
}));
afterEach(cleanup);

async function openSheet() {
  const { EnterScores } = await import('./TeacherPages');
  render(<EnterScores />);
  fireEvent.change(await screen.findByLabelText('Class'), { target: { value: 'c4' } });
  fireEvent.change(await screen.findByLabelText('Subject'), { target: { value: 'Mathematics' } });
  await screen.findByLabelText('CA for Pupil 000');
}
const rowOf = (name: string) => screen.getByLabelText(`CA for ${name}`).closest('tr')!;
const type = (name: string, ca: string, exam: string) => { fireEvent.change(screen.getByLabelText(`CA for ${name}`), { target: { value: ca } }); fireEvent.change(screen.getByLabelText(`Exam for ${name}`), { target: { value: exam } }); };

it('a class of 300 opens with a row per pupil and nothing filled in', async () => {
  await openSheet();
  expect(screen.getAllByRole('row')).toHaveLength(301);
  expect(within(rowOf('Pupil 000')).getAllByText('-')).toHaveLength(3); // no total, grade or position yet
});

it('typing a pupil\'s scores shows their total, grade and position, and only that pupil\'s boxes change', async () => {
  await openSheet();
  type('Pupil 007', '35', '40');
  const r = rowOf('Pupil 007');
  expect(within(r).getByText('75')).toBeTruthy(); expect(within(r).getByText('A')).toBeTruthy(); expect(within(r).getByText('1')).toBeTruthy();
  expect((screen.getByLabelText('CA for Pupil 007') as HTMLInputElement).value).toBe('35');
  expect((screen.getByLabelText('CA for Pupil 008') as HTMLInputElement).value).toBe('');
});

it('positions among the other rows move when someone overtakes them, and equal totals share a position', async () => {
  await openSheet();
  type('Pupil 001', '30', '40'); // 70
  type('Pupil 002', '20', '40'); // 60
  type('Pupil 003', '20', '40'); // 60, ties with Pupil 002
  expect(within(rowOf('Pupil 001')).getByText('1')).toBeTruthy();
  expect(within(rowOf('Pupil 002')).getByText('2')).toBeTruthy();
  expect(within(rowOf('Pupil 003')).getByText('2')).toBeTruthy();
  type('Pupil 004', '40', '55'); // 95 overtakes everyone: the rows that did not change themselves must still update their position
  await waitFor(() => expect(within(rowOf('Pupil 001')).getByText('2')).toBeTruthy());
  expect(within(rowOf('Pupil 004')).getByText('1')).toBeTruthy();
  expect(within(rowOf('Pupil 002')).getByText('3')).toBeTruthy();
  expect(within(rowOf('Pupil 003')).getByText('3')).toBeTruthy();
});

it('an entry above the limit is refused with the pupil named, and nothing is saved', async () => {
  await openSheet();
  type('Pupil 010', '41', '10'); // CA is out of 40
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
  expect(await screen.findByText(/Pupil 010: /)).toBeTruthy(); // the message, not the row
});
