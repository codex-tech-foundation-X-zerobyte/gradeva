// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const rpc = vi.fn(); const update = vi.fn();
vi.mock('./lib/supabase', () => ({ supabase: {
  rpc: (...a: unknown[]) => rpc(...a),
  from: (t: string) => { const c: Record<string, unknown> = {}; for (const k of ['select', 'eq', 'in', 'order']) c[k] = () => c;
    c.single = () => Promise.resolve({ data: { report_template: 'classic' } }); c.update = (v: unknown) => ({ eq: () => { update(t, v); return Promise.resolve({ error: null }); } });
    c.then = (f: (v: unknown) => unknown) => Promise.resolve({ data: [{ student_id: 'p1', item: 'Neatness', rating: 4 }], error: null }).then(f); return c; } } }));
const SCHOOL = { school: { id: 's1' } }; const AUTH = { session: { user: { id: 'u1' } } }; // stable objects, like the real providers
vi.mock('./auth/SchoolContext', () => ({ useSchool: () => SCHOOL }));
vi.mock('./auth/AuthContext', () => ({ useAuth: () => AUTH }));
const grading = { ca: 40, exam: 60, bands: [{ min: 70, grade: 'A', remark: 'Excellent' }, { min: 0, grade: 'F', remark: 'Fail' }] };
vi.mock('./results/api', () => ({
  loadTerm: async () => ({ session: '2026/2027', term: 1, grading, hold: false }),
  loadClasses: async () => [{ id: 'c3', name: 'Primary 3', section: 'primary' }, { id: 'c4', name: 'Primary 4', section: 'primary' }],
  loadAssignments: async () => [{ class_id: 'c3', subject: null }],
  loadPupils: async () => [{ id: 'p1', full_name: 'Amaka', class_id: 'c3' }, { id: 'p2', full_name: 'Tobenna', class_id: 'c3' }, { id: 'p3', full_name: 'Ruth', class_id: 'c3' }],
  loadScores: async () => [
    { student_id: 'p1', subject: 'English', ca: 30, exam: 40, status: 'approved' }, { student_id: 'p1', subject: 'Maths', ca: 30, exam: 35, status: 'approved' },
    { student_id: 'p2', subject: 'English', ca: 10, exam: 20, status: 'approved' }, { student_id: 'p2', subject: 'Maths', ca: 10, exam: 15, status: 'approved' },
    { student_id: 'p3', subject: 'English', ca: 20, exam: 28, status: 'approved' }, { student_id: 'p3', subject: 'Maths', ca: 20, exam: 29, status: 'approved' }] }));

beforeEach(() => { rpc.mockReset(); update.mockReset(); });
afterEach(cleanup);

const card = (over: object) => ({ state: 'ok', school: { name: 'Alpha', motto: null, logo_url: null }, student: { name: 'Amaka', admission_no: 'A1', class: 'P3' }, session: '2026/2027', term: 2, grading,
  subjects: [{ subject: 'Maths', ca: 35, exam: 55 }], position: 1, class_size: 10, attendance: null, teacher_comment: null, principal_comment: null,
  ratings: { Neatness: 5, Punctuality: 4 }, cumulative: [{ subject: 'Maths', t1: 80, t2: 90, t3: null }], ...over });

it('report card shows each layout, and the ratings', async () => {
  const { ReportCardView } = await import('./results/ReportCard');
  const { unmount } = render(<ReportCardView c={card({ template: 'classic' }) as never} />);
  expect(screen.getByText('Remark')).toBeTruthy(); expect(screen.getByText(/5 of 5, Excellent/)).toBeTruthy(); expect(screen.getByText(/4 of 5, Very good/)).toBeTruthy(); unmount();
  const b = render(<ReportCardView c={card({ template: 'compact' }) as never} />);
  expect(screen.queryByText('Remark')).toBeNull(); expect(screen.queryByText('Exam')).toBeNull(); b.unmount();
  render(<ReportCardView c={card({ template: 'cumulative' }) as never} />);
  expect(screen.getByText('Term 3')).toBeTruthy(); expect(screen.getByText('85')).toBeTruthy(); expect(screen.getAllByText('-').length).toBe(1);
});

it('promotion: decides per pupil, preselects the passes, and promotes only the selected', async () => {
  const { Promotion } = await import('./results/ReportSuite');
  rpc.mockResolvedValue({ data: 1, error: null });
  render(<Promotion />);
  await waitFor(() => screen.getByLabelText('Class to review'));
  fireEvent.change(screen.getByLabelText('Class to review'), { target: { value: 'c3' } });
  await waitFor(() => screen.getByText('Amaka'));
  const row = (n: string) => screen.getByText(n).closest('tr')!.textContent;
  expect(row('Amaka')).toMatch(/Promote/); expect(row('Tobenna')).toMatch(/Repeat/); expect(row('Ruth')).toMatch(/Principal decides/); // 48.5 average is within 3 of 50
  await waitFor(() => expect((screen.getByLabelText('Select Amaka') as HTMLInputElement).checked).toBe(true)); // the passes are ticked by an effect after the rows appear
  expect((screen.getByLabelText('Select Tobenna') as HTMLInputElement).checked).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: /Promote 1 pupil/ }));
  expect(screen.getByRole('alert').textContent).toMatch(/Choose the class/); expect(rpc).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Move to'), { target: { value: 'c4' } });
  fireEvent.click(screen.getByRole('button', { name: /Promote 1 pupil/ }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith('promote_students', { p_ids: ['p1'], p_to: 'c4' }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/1 pupil\(s\) promoted/));
});

it('promotion: lowering the pass mark changes the decisions, and graduate sends a null class', async () => {
  const { Promotion } = await import('./results/ReportSuite');
  rpc.mockResolvedValue({ data: 2, error: null });
  render(<Promotion />);
  await waitFor(() => screen.getByLabelText('Class to review'));
  fireEvent.change(screen.getByLabelText('Class to review'), { target: { value: 'c3' } });
  await waitFor(() => screen.getByText('Ruth'));
  fireEvent.change(screen.getByLabelText('Pass mark'), { target: { value: '45' } });
  await waitFor(() => expect(screen.getByText('Ruth').closest('tr')!.textContent).toMatch(/Promote/));
  expect((screen.getByLabelText('Select Tobenna') as HTMLInputElement).checked).toBe(false); // 27.5 average stays a repeat
  fireEvent.change(screen.getByLabelText('Move to'), { target: { value: 'graduate' } });
  fireEvent.click(screen.getByRole('button', { name: /Promote 2 pupil/ }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith('promote_students', { p_ids: ['p1', 'p3'], p_to: null }));
});

it('behaviour ratings: loads existing, saves only filled pupils', async () => {
  const { Behaviour } = await import('./results/ReportSuite');
  rpc.mockResolvedValue({ error: null });
  render(<Behaviour />);
  await waitFor(() => screen.getByLabelText('Class'));
  fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c3' } });
  await waitFor(() => expect((screen.getByLabelText('Amaka Neatness') as HTMLSelectElement).value).toBe('4'));
  fireEvent.change(screen.getByLabelText('Amaka Honesty'), { target: { value: '5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save ratings' }));
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
  expect(rpc).toHaveBeenCalledWith('save_ratings', { p_student: 'p1', p_session: '2026/2027', p_term: 1, p_ratings: { Neatness: 4, Honesty: 5 } });
});

it('report layout: picks a layout and saves it', async () => {
  const { ReportLayout } = await import('./results/ReportSuite');
  render(<ReportLayout />);
  await waitFor(() => screen.getByText('In use'));
  fireEvent.click(screen.getByRole('button', { name: 'Use Compact' }));
  await waitFor(() => expect(update).toHaveBeenCalledWith('schools', { report_template: 'compact' }));
});
