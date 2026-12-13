// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fakeDb, type Fake } from '../testing/fakeDb';

type R = { data?: unknown; error?: { message: string } | null };
const h = vi.hoisted(() => ({ school: { id: 's1', name: 'Greenfield' }, me: { session: { user: { id: 'u-t' } } }, db: null as unknown as Fake, calls: [] as { n: string; a: Record<string, unknown> }[], handlers: {} as Record<string, (a: Record<string, unknown>) => R> }));
vi.mock('../lib/supabase', () => ({ supabase: { from: (t: string) => (h.db.client.from as (t: string) => unknown)(t), rpc: (n: string, a: Record<string, unknown>) => { h.calls.push({ n, a }); const r = h.handlers[n]?.(a) ?? { data: null, error: null }; return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }); } } }));
vi.mock('../lib/spreadsheet', () => ({ fileToCsv: async (f: File & { text_: string }) => f.text_ }));
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => ({ school: h.school }) }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => h.me }));
vi.mock('../results/api', () => ({ loadClasses: async () => [{ id: 'c3', name: 'Primary 3', section: 'primary' }, { id: 'c4', name: 'Primary 4', section: 'primary' }], loadSubjects: async () => [{ section: 'primary', name: 'Mathematics' }] }));
import { CbtExams } from './CbtExams';

const exam = (over: Record<string, unknown> = {}) => ({ id: 'e1', kind: 'class', school_id: 's1', class_id: 'c3', subject: 'Mathematics', title: '1st term test', minutes: 30, shuffle: true, code: 'K7M2QX', state: 'draft', scheduled_for: null, sent_target: null, sent_at: null, ...over });
const qrow = (i: number, over: Record<string, unknown> = {}) => ({ id: 'q' + i, exam_id: 'e1', school_id: 's1', position: i, body: `Question ${i}?`, options: ['a', 'b', 'c', 'd'], answer: 0, marks: 1, ...over });
const sent = (n: string) => h.calls.filter((c) => c.n === n);
const setup = (exams: unknown[] = [], qs: unknown[] = [], assigns = [{ class_id: 'c3' }]) => { h.db = fakeDb({ cbt_exams: exams as never[], cbt_questions: qs as never[], teacher_assignments: assigns.map((a) => ({ school_id: 's1', user_id: 'u-t', ...a })) as never[] }); };
beforeEach(() => { h.calls.length = 0; h.handlers = {}; setup(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const open = async (role = 'teacher') => { render(<CbtExams role={role} />); await waitFor(() => screen.getByText('Your exams')); };
const upload = (csv: string) => fireEvent.change(screen.getByLabelText('Upload questions'), { target: { files: [Object.assign(new File([csv], 'q.csv'), { text_: csv })] } });

it('the list shows each exam with its class, question count and a status word; an empty list says what to do', async () => {
  setup([exam(), exam({ id: 'e2', title: 'Quiz', state: 'finished' })], [qrow(1), qrow(2)]); await open();
  expect(screen.getByText('1st term test').closest('tr')!.textContent).toMatch(/Primary 3.*2.*Not scheduled.*Draft/); expect(screen.getByText('Quiz').closest('tr')!.textContent).toMatch(/Finished/); cleanup();
  setup(); await open(); expect(screen.getByText(/No exams yet/)).toBeTruthy();
});
it('a class teacher can only choose their own classes; the principal can choose any', async () => {
  await open(); fireEvent.click(screen.getByRole('button', { name: 'New exam' })); expect(screen.getByRole('option', { name: 'Primary 3' })).toBeTruthy(); expect(screen.queryByRole('option', { name: 'Primary 4' })).toBeNull(); cleanup();
  await open('principal'); fireEvent.click(screen.getByRole('button', { name: 'New exam' })); expect(screen.getByRole('option', { name: 'Primary 4' })).toBeTruthy();
});
it('creating an exam checks every field first, then saves and opens the question editor', async () => {
  await open(); fireEvent.click(screen.getByRole('button', { name: 'New exam' })); const go = () => fireEvent.click(screen.getByRole('button', { name: 'Create and add questions' }));
  go(); expect(screen.getByRole('alert').textContent).toBe('Choose the class.'); fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c3' } });
  go(); expect(screen.getByRole('alert').textContent).toBe('Write the subject.'); fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Mathematics' } });
  go(); expect(screen.getByRole('alert').textContent).toMatch(/Give the exam a name/); fireEvent.change(screen.getByLabelText('Name of the exam'), { target: { value: ' 1st term test ' } });
  fireEvent.change(screen.getByLabelText('Minutes allowed'), { target: { value: '3' } }); go(); expect(screen.getByRole('alert').textContent).toMatch(/between 5 and 240/); expect(h.db.calls.some((c) => c.table === 'cbt_exams')).toBe(false);
  fireEvent.change(screen.getByLabelText('Minutes allowed'), { target: { value: '45' } }); go(); await waitFor(() => screen.getByText('New question'));
  expect(h.db.calls.find((c) => c.table === 'cbt_exams' && c.op === 'insert')!.payload).toMatchObject({ school_id: 's1', kind: 'class', class_id: 'c3', subject: 'Mathematics', title: '1st term test', minutes: 45, shuffle: true, scheduled_for: null });
});
it('a question is checked before saving, then saved trimmed; the exam cannot be made ready with none, and the message is plain', async () => {
  setup([exam()]); h.handlers.cbt_make_ready = () => ({ error: { message: 'add at least one question first' } }); await open(); fireEvent.click(screen.getByRole('button', { name: 'Open 1st term test' })); await waitFor(() => screen.getByText('New question'));
  fireEvent.click(screen.getByRole('button', { name: 'Make exam ready' })); await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toBe('Add at least one question first.');
  fireEvent.click(screen.getByRole('button', { name: 'Save question' })); expect(screen.getByRole('alert').textContent).toBe('Write the question.');
  fireEvent.change(screen.getByLabelText('Question'), { target: { value: '  What is 2+2?  ' } }); ['3', '4', '5', '6'].forEach((v, i) => fireEvent.change(screen.getByLabelText(`Option ${'ABCD'[i]}`), { target: { value: v + ' ' } }));
  fireEvent.click(screen.getByRole('button', { name: 'Save question' })); expect(screen.getByRole('alert').textContent).toBe('Choose the correct answer.');
  fireEvent.click(screen.getByLabelText('Option B is correct')); fireEvent.click(screen.getByRole('button', { name: 'Save question' })); await waitFor(() => screen.getByText('Question saved.'));
  expect(h.db.calls.find((c) => c.table === 'cbt_questions' && c.op === 'insert')!.payload).toMatchObject({ exam_id: 'e1', position: 1, body: 'What is 2+2?', options: ['3', '4', '5', '6'], answer: 1, marks: 1 });
});
it('uploading a sheet adds the good rows after the existing ones and lists each bad row by number', async () => {
  setup([exam()], [qrow(1), qrow(2)]); await open(); fireEvent.click(screen.getByRole('button', { name: 'Open 1st term test' })); await waitFor(() => screen.getByText('New question'));
  upload('Question,A,B,C,D,Answer,Marks\nWhat is 5+5?,9,10,11,12,B,2\n,1,2,3,4,A,1\nSame,1,1,3,4,A,1'); await waitFor(() => screen.getByText('1 question added.'));
  const ins = h.db.calls.find((c) => c.table === 'cbt_questions' && c.op === 'insert')!.payload as { position: number; marks: number; answer: number }[]; expect(ins).toHaveLength(1); expect(ins[0]).toMatchObject({ position: 3, marks: 2, answer: 1 });
  expect(screen.getByRole('alert').textContent).toMatch(/Row 3: the question is empty.*Row 4: two options are the same/);
});
it('a sheet that is not a question sheet adds nothing and says why', async () => {
  setup([exam()]); await open(); fireEvent.click(screen.getByRole('button', { name: 'Open 1st term test' })); await waitFor(() => screen.getByText('New question')); upload('Name,Class\nAda,P3');
  await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0)); expect(screen.getAllByRole('alert').map((x) => x.textContent).join(' ')).toMatch(/needs these columns/); expect(h.db.calls.some((c) => c.table === 'cbt_questions' && c.op === 'insert')).toBe(false);
});
it('a ready exam shows its code and asks before starting; Start runs the server action', async () => {
  setup([exam({ state: 'ready' })], [qrow(1)]); h.handlers.cbt_monitor = () => ({ data: { state: 'ready', code: 'K7M2QX', seconds_left: null, questions: 1, pupils: [{ id: 'p1', name: 'Amaka', state: 'not_signed_in', answered: 0 }, { id: 'p2', name: 'Bayo', state: 'writing', answered: 0 }] } });
  await open(); fireEvent.click(screen.getByRole('button', { name: 'Open 1st term test' })); await waitFor(() => screen.getByLabelText('Exam code')); expect(screen.getByLabelText('Exam code').textContent).toBe('K7M2QX');
  await waitFor(() => screen.getByText(/1 of 2 pupils are signed in/)); fireEvent.click(screen.getByRole('button', { name: 'Start for everyone' })); expect(sent('cbt_start')).toHaveLength(0); fireEvent.click(screen.getByRole('button', { name: 'Yes, start' })); await waitFor(() => expect(sent('cbt_start')).toHaveLength(1));
  expect(sent('cbt_start')[0].a).toEqual({ p_exam: 'e1' });
});
it('a live exam shows each pupil\'s state in words, adds 5 minutes, and asks before finishing', async () => {
  setup([exam({ state: 'live' })], [qrow(1), qrow(2)]); h.handlers.cbt_monitor = () => ({ data: { state: 'live', code: 'K7M2QX', seconds_left: 754, questions: 2, pupils: [{ id: 'p1', name: 'Amaka', state: 'writing', answered: 1 }, { id: 'p2', name: 'Bayo', state: 'submitted', answered: 2 }, { id: 'p3', name: 'Chidi', state: 'disconnected', answered: 1 }, { id: 'p4', name: 'Ngozi', state: 'not_signed_in', answered: 0 }] } });
  await open(); fireEvent.click(screen.getByRole('button', { name: 'Open 1st term test' })); await waitFor(() => screen.getByText('Chidi'));
  expect(screen.getByText('Chidi').closest('tr')!.textContent).toMatch(/Connection lost, answers kept1 of 2/); expect(screen.getByText('Ngozi').closest('tr')!.textContent).toMatch(/Not signed in-/); expect(screen.getByText('Bayo').closest('tr')!.textContent).toMatch(/Submitted2 of 2/); expect(screen.getByRole('timer').textContent).toMatch(/12:34 left/);
  fireEvent.click(screen.getByRole('button', { name: 'Add 5 minutes' })); await waitFor(() => screen.getByText('5 minutes added for everyone.')); expect(sent('cbt_extend')[0].a).toEqual({ p_exam: 'e1', p_minutes: 5 });
  fireEvent.click(screen.getByRole('button', { name: 'Finish exam' })); expect(sent('cbt_finish')).toHaveLength(0); expect(screen.getByText(/handed in with the answers saved so far/)).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Yes, finish now' })); await waitFor(() => expect(sent('cbt_finish')).toHaveLength(1));
});
it('extending beyond 120 minutes gives a plain message', async () => {
  setup([exam({ state: 'live' })], [qrow(1)]); h.handlers.cbt_monitor = () => ({ data: { state: 'live', code: 'K', seconds_left: 60, questions: 1, pupils: [] } }); h.handlers.cbt_extend = () => ({ error: { message: 'add between 1 and 60 minutes (120 in all)' } });
  await open(); fireEvent.click(screen.getByRole('button', { name: 'Open 1st term test' })); await waitFor(() => screen.getByRole('button', { name: 'Add 5 minutes' })); fireEvent.click(screen.getByRole('button', { name: 'Add 5 minutes' })); await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toBe('You cannot add more than 120 minutes in all.');
});
it('after the exam: average, highest and the hardest question, who was handed in or sent late, and the marks go to the chosen column as drafts with a clear count', async () => {
  setup([exam({ state: 'finished' })], [qrow(1), qrow(2)]);
  h.handlers.cbt_monitor = () => ({ data: { state: 'finished', code: 'K', seconds_left: null, questions: 2, pupils: [] } });
  h.handlers.cbt_results = () => ({ data: { target: null, sent_at: null, rows: [{ id: 'p1', name: 'Amaka', score: 3, max: 4, late: false, auto: false }, { id: 'p2', name: 'Bayo', score: 4, max: 4, late: false, auto: true }, { id: 'p3', name: 'Chidi', score: 1, max: 4, late: true, auto: false }], questions: [{ position: 1, body: 'a', correct: 3, sat: 3 }, { position: 2, body: 'b', correct: 1, sat: 3 }] } });
  h.handlers.cbt_send_scores = () => ({ data: { written: 2, skipped: 1 } }); await open(); fireEvent.click(screen.getByRole('button', { name: 'Open 1st term test' })); await waitFor(() => screen.getByText('Sat the exam'));
  expect(screen.getByText('Average').parentElement!.textContent).toMatch(/67%/); expect(screen.getByText('Highest').parentElement!.textContent).toMatch(/100%/); expect(screen.getByText('Hardest question').parentElement!.textContent).toMatch(/Q2/);
  expect(screen.getByText('Bayo').closest('tr')!.textContent).toMatch(/Handed in when you finished/); expect(screen.getByText('Chidi').closest('tr')!.textContent).toMatch(/Sent late/);
  fireEvent.change(screen.getByLabelText('Send the marks to'), { target: { value: 'exam' } }); fireEvent.click(screen.getByRole('button', { name: 'Send marks to scores' })); await waitFor(() => screen.getByRole('status'));
  expect(sent('cbt_send_scores')[0].a).toEqual({ p_exam: 'e1', p_target: 'exam' }); expect(screen.getByRole('status').textContent).toMatch(/2 marks sent as drafts in the Exam column.*1 left alone because.*Approve them/);
});
it('an exam nobody sat shows that, and cannot send marks', async () => {
  setup([exam({ state: 'finished' })], [qrow(1)]); h.handlers.cbt_monitor = () => ({ data: { state: 'finished', code: 'K', seconds_left: null, questions: 1, pupils: [] } }); h.handlers.cbt_results = () => ({ data: { target: null, sent_at: null, rows: [], questions: [{ position: 1, body: 'a', correct: 0, sat: 0 }] } });
  await open(); fireEvent.click(screen.getByRole('button', { name: 'Open 1st term test' })); await waitFor(() => screen.getByText('Nobody sat this exam.')); expect(screen.getByRole('button', { name: 'Send marks to scores' }).hasAttribute('disabled')).toBe(true);
});
it('once live, the question editor is not shown at all', async () => {
  setup([exam({ state: 'live' })], [qrow(1)]); h.handlers.cbt_monitor = () => ({ data: { state: 'live', code: 'K', seconds_left: 60, questions: 1, pupils: [] } }); await open(); fireEvent.click(screen.getByRole('button', { name: 'Open 1st term test' })); await waitFor(() => screen.getByLabelText('Exam code'));
  expect(screen.queryByRole('button', { name: 'Save question' })).toBeNull(); expect(screen.queryByLabelText('Upload questions')).toBeNull(); expect(screen.queryByRole('button', { name: 'Delete exam' })).toBeNull();
});
