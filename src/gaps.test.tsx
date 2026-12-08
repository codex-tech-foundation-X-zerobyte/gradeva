// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const rpc = vi.fn();
const cardFor = (id: string) => id === 'p3' ? { state: 'not_released' } : id === 'p2' ? { state: 'ok', subjects: [] } : { state: 'ok', template: 'classic', school: { name: 'Alpha', motto: null, logo_url: null }, student: { name: id === 'p1' ? 'Amaka' : 'X', admission_no: id, class: 'P3' }, session: '2026/2027', term: 1,
  grading: { ca: 40, exam: 60, bands: [{ min: 0, grade: 'F', remark: 'Fail' }] }, subjects: [{ subject: 'Maths', ca: 30, exam: 40 }], position: 1, class_size: 3, attendance: null, teacher_comment: null, principal_comment: null };
vi.mock('./lib/supabase', () => ({ supabase: { rpc: (n: string, a: { p_student?: string }) => { rpc(n, a); return Promise.resolve(n === 'report_card' ? { data: cardFor(a.p_student!), error: null } : { error: null }); } } }));
const SCHOOL = { school: { id: 's1' } }; vi.mock('./auth/SchoolContext', () => ({ useSchool: () => SCHOOL }));
vi.mock('./results/api', () => ({
  loadTerm: async () => ({ session: '2026/2027', term: 1, grading: {}, hold: false }), loadClasses: async () => [{ id: 'c3', name: 'Primary 3', section: 'primary' }],
  loadPupils: async () => [{ id: 'p1', full_name: 'Amaka', class_id: 'c3' }, { id: 'p2', full_name: 'Empty', class_id: 'c3' }, { id: 'p3', full_name: 'Held', class_id: 'c3' }],
  loadScores: async () => [{ student_id: 'p1', subject: 'Maths', ca: 30, exam: 40, status: 'approved' }, { student_id: 'p3', subject: 'Maths', ca: 5, exam: 5, status: 'draft' }] }));
beforeEach(() => rpc.mockReset()); afterEach(cleanup);

it('batch print: loads a card per pupil, prints only pupils with approved scores, says how many were left out', async () => {
  const { PrintReportCards } = await import('./results/Printing');
  render(<PrintReportCards />);
  await waitFor(() => screen.getByLabelText('Class'));
  fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c3' } });
  await waitFor(() => screen.getByRole('button', { name: /Print 1 report card/ }));
  expect(rpc).toHaveBeenCalledTimes(3);
  expect(screen.getAllByText('Report card')).toHaveLength(1);
  expect(screen.getByText(/2 pupil\(s\) left out/)).toBeTruthy();
  expect(screen.queryByText('Print or save as PDF')).toBeNull(); // no per-card print button in the batch
});

it('broadsheet: shows only approved scores and a download button', async () => {
  const { BroadsheetPage } = await import('./results/Printing');
  render(<BroadsheetPage />);
  await waitFor(() => screen.getByLabelText('Class'));
  fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c3' } });
  await waitFor(() => screen.getByText('Amaka'));
  expect(screen.getByRole('button', { name: /Download for Excel/ })).toBeTruthy();
  const held = screen.getByText('Held').closest('tr')!.textContent; expect(held).toMatch(/-/); // draft scores are not shown
  expect(screen.getByText('Amaka').closest('tr')!.textContent).toMatch(/70/);
});
