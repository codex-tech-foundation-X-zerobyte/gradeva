// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fakeDb, type Fake } from '../testing/fakeDb';

const h = vi.hoisted(() => ({ db: null as unknown as Fake, term: { session: '2026/2027', term: 1, grading: {}, hold: false } as unknown, scores: [] as object[], fail: false }));
vi.mock('../lib/supabase', () => ({ supabase: { from: (t: string) => (h.db.client.from as (t: string) => unknown)(t), rpc: vi.fn() } }));
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => ({ school: { id: 's1', name: 'Greenfield' } }) }));
const pupil = (id: string, name: string, cls: string, status = 'active') => ({ id, admission_no: 'A-' + id, full_name: name, class_id: cls, user_id: null, status, classes: { name: cls === 'c3' ? 'Primary 3' : 'Primary 4' }, student_parents: [] });
vi.mock('../people/api', () => ({ loadStudents: async () => [pupil('1', 'Zara Obi', 'c3'), pupil('2', 'Amaka Eze', 'c3'), pupil('3', 'Bayo Ade', 'c4'), pupil('4', 'Gone Kid', 'c3', 'withdrawn')] }));
vi.mock('../results/api', () => ({
  loadClasses: async () => [{ id: 'c3', name: 'Primary 3', section: 'primary' }, { id: 'c4', name: 'Primary 4', section: 'primary' }],
  loadTerm: async () => h.term, loadScores: async () => { if (h.fail) throw new Error('x'); return h.scores; }, loadSubjects: async () => [{ section: 'primary', name: 'English' }, { section: 'primary', name: 'Mathematics' }] }));
const sc = (sid: string, cls: string, subject: string, total: number, status = 'approved') => ({ id: sid + subject, student_id: sid, class_id: cls, subject, ca: 10, exam: total - 10, status, released: false, review_note: null });
beforeEach(() => { h.fail = false; h.db = fakeDb({}); h.term = { session: '2026/2027', term: 1, grading: {}, hold: false }; h.scores = [];
  h.db.store.members = [{ school_id: 's1', user_id: 't1', full_name: 'Mrs Ada', role: 'teacher', active: true }]; h.db.store.teacher_assignments = [{ school_id: 's1', class_id: 'c3', subject: null, user_id: 't1' }]; });
afterEach(cleanup);
async function open(label: string) { const { ReportsCentre } = await import('./ReportsCentre'); render(<ReportsCentre role="principal" />); fireEvent.click(screen.getByRole('button', { name: label })); }

it('promotion list: uses approved scores only, shows the result per pupil and lets the principal change the pass mark', async () => {
  h.scores = [sc('1', 'c3', 'English', 70), sc('1', 'c3', 'Mathematics', 60), sc('2', 'c3', 'English', 30), sc('2', 'c3', 'Mathematics', 30), sc('3', 'c4', 'English', 90, 'draft')];
  await open('Promotion list');
  await waitFor(() => screen.getByText('Zara Obi'));
  const row = (name: string) => screen.getByText(name).closest('tr')!.textContent!;
  expect(row('Zara Obi')).toMatch(/65Promote/); expect(row('Amaka Eze')).toMatch(/30Repeat/); expect(row('Bayo Ade')).toMatch(/Principal decides/); // Bayo has only a draft score
  expect(screen.queryByText('Gone Kid')).toBeNull();
  fireEvent.change(screen.getByLabelText('Pass mark'), { target: { value: '25' } });
  await waitFor(() => expect(screen.getByText('Amaka Eze').closest('tr')!.textContent).toMatch(/30Promote/));
  fireEvent.click(screen.getByLabelText(/Must also pass English and Maths/)); await waitFor(() => expect(screen.getByText(/pass mark 25\)/)).toBeTruthy());
});
it('promotion list: can be limited to one class, and offers print and CSV', async () => {
  h.scores = [sc('3', 'c4', 'English', 80), sc('3', 'c4', 'Mathematics', 80)];
  await open('Promotion list'); await waitFor(() => screen.getByText('Bayo Ade'));
  await waitFor(() => expect(screen.getByLabelText('Class').querySelectorAll('option').length).toBe(3)); fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'Primary 4' } });
  await waitFor(() => expect(screen.queryByText('Zara Obi')).toBeNull()); expect(screen.getByRole('button', { name: 'Download CSV' })).toBeTruthy(); expect(screen.getByRole('button', { name: 'Print' })).toBeTruthy();
});
it('scores not yet entered: shows what is missing and who should enter it', async () => {
  h.scores = [sc('1', 'c3', 'English', 70, 'draft'), sc('2', 'c3', 'English', 60, 'draft'), sc('1', 'c3', 'Mathematics', 60, 'submitted')];
  await open('Scores not yet entered');
  await waitFor(() => screen.getAllByText('Mathematics'));
  const lines = screen.getAllByRole('row').map((r) => r.textContent!);
  expect(lines.some((l) => /Primary 3Mathematics1 of 2Partly enteredMrs Ada/.test(l))).toBe(true);
  expect(lines.some((l) => /Primary 3English/.test(l))).toBe(false); // English in Primary 3 is complete
  expect(lines.some((l) => /Primary 4English1 of 1Not startedNo teacher assigned/.test(l))).toBe(true);
});
it('both reports ask for the term to be set first when there is none', async () => {
  h.term = null; await open('Scores not yet entered'); await waitFor(() => screen.getByText(/Set the current session and term/)); cleanup();
  await open('Promotion list'); await waitFor(() => screen.getByText(/Set the current session and term/));
});
it('a failed load says so instead of showing an empty report', async () => {
  h.fail = true;
  await open('Promotion list'); await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toMatch(/Could not load this report/);
});

it('subject analysis: average, pass rate, strongest and weakest class per subject; drafts and pupils who left are left out', async () => {
  h.scores = [sc('1', 'c3', 'English', 80), sc('2', 'c3', 'English', 40), sc('3', 'c4', 'English', 50), sc('4', 'c3', 'English', 100), sc('1', 'c3', 'English ', 10, 'draft'),
    sc('1', 'c3', 'Maths', 60), sc('3', 'c4', 'Mathematics', 70)];
  await open('Subject analysis'); await waitFor(() => screen.getByText('English'));
  const row = (name: string) => screen.getByText(name).closest('tr')!.textContent!;
  // English: totals 80, 40 (Primary 3) and 50 (Primary 4); the withdrawn pupil's 100 and the draft are not counted. Average 56.7, 2 of 3 reach 50.
  expect(row('English')).toBe('English356.767%Primary 3 (60)Primary 4 (50)');
  // "Maths" and "Mathematics" are one subject
  expect(row('Maths')).toMatch(/^Maths2' ?65|^Maths265/); expect(row('Maths')).toMatch(/Primary 4 \(70\)Primary 3 \(60\)/);
  fireEvent.change(screen.getByLabelText('Pass mark'), { target: { value: '70' } }); await waitFor(() => expect(row('English')).toMatch(/33%/));
  expect(screen.queryByLabelText(/Must also pass English/)).toBeNull();
});
it('subject analysis: one class only says so, and no approved scores shows an empty report, not an error', async () => {
  h.scores = [sc('1', 'c3', 'English', 70)]; await open('Subject analysis'); await waitFor(() => screen.getByText('English'));
  expect(screen.getByText('English').closest('tr')!.textContent).toMatch(/Primary 3 \(70\)Only one class/);
  cleanup(); h.scores = []; await open('Subject analysis'); await waitFor(() => screen.getByText('Nothing to show for this report.'));
});
