// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fakeDb, type Fake } from '../testing/fakeDb';

const h = vi.hoisted(() => ({ school: { id: 's1', name: 'Greenfield' }, me: { session: { user: { id: 'u-t' } } }, db: null as unknown as Fake, rpc: vi.fn(), invoke: vi.fn(), ai: { data: { enabled: true, remaining_kobo: 5000 }, error: null } as { data: unknown; error: unknown }, reply: { data: { text: 'x' }, error: null } as { data: unknown; error: unknown } }));
vi.mock('../lib/supabase', () => ({ supabase: { from: (t: string) => (h.db.client.from as (t: string) => unknown)(t),
  rpc: (n: string, a: unknown) => { h.rpc(n, a); return Promise.resolve(n === 'ai_status' ? h.ai : { data: null, error: null }); },
  functions: { invoke: (n: string, o: unknown) => { h.invoke(n, o); return Promise.resolve(h.reply); } } } }));
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => ({ school: h.school }) }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => h.me }));
vi.mock('../results/api', () => ({
  loadTerm: async () => ({ session: '2026/2027', term: 1, grading: {}, hold: false }), loadClasses: async () => [{ id: 'c3', name: 'Primary 3', section: 'primary' }],
  loadAssignments: async () => [{ class_id: 'c3', subject: null }], loadSubjects: async () => [{ section: 'primary', name: 'English' }],
  loadPupils: async () => [{ id: 'k1', full_name: 'Amaka Chidinma Eze', class_id: 'c3' }, { id: 'k2', full_name: 'Bayo Ade', class_id: 'c3' }],
  loadScores: async () => [{ id: 'a', student_id: 'k1', class_id: 'c3', subject: 'English', ca: 30, exam: 48, status: 'approved' }, { id: 'b', student_id: 'k1', class_id: 'c3', subject: 'Maths', ca: 20, exam: 21, status: 'approved' }, { id: 'c', student_id: 'k1', class_id: 'c3', subject: 'Science', ca: 5, exam: 5, status: 'draft' }, { id: 'd', student_id: 'k2', class_id: 'c3', subject: 'English', ca: 9, exam: 9, status: 'draft' }],
}));
beforeEach(() => { h.db = fakeDb({ report_comments: [], lesson_plans: [], members: [], teacher_assignments: [{ school_id: 's1', user_id: 'u-t', class_id: 'c3', subject: null }] }); h.rpc.mockReset(); h.invoke.mockReset();
  h.ai = { data: { enabled: true, remaining_kobo: 5000 }, error: null }; h.reply = { data: { text: 'Amaka is a bright pupil who does well in English. She should practise Maths more.' }, error: null }; });
afterEach(cleanup);
const openComments = async (mode: 'teacher' | 'principal' = 'teacher') => { const { Comments } = await import('../results/TeacherPages'); render(<Comments mode={mode} />); await waitFor(() => screen.getByLabelText('Class')); fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c3' } }); await waitFor(() => screen.getByLabelText('Comment for Amaka Chidinma Eze')); };

it('comments: with AI off there is no AI button at all', async () => {
  h.ai = { data: { enabled: false, remaining_kobo: 0 }, error: null }; await openComments(); await new Promise((r) => setTimeout(r, 30));
  expect(screen.queryByRole('button', { name: /Suggest a comment/ })).toBeNull();
});
it('comments: if the AI status cannot be read the button stays hidden instead of failing later', async () => {
  h.ai = { data: null, error: { message: 'x' } }; await openComments(); await new Promise((r) => setTimeout(r, 30)); expect(screen.queryByRole('button', { name: /Suggest a comment/ })).toBeNull();
});
it('comments: the suggestion uses the first name and approved scores only, fills the box, and saves nothing until Save', async () => {
  await openComments(); const btn = await screen.findByRole('button', { name: 'Suggest a comment for Amaka Chidinma Eze' }); await waitFor(() => expect(btn.hasAttribute('disabled')).toBe(false));
  fireEvent.click(btn); await waitFor(() => expect((screen.getByLabelText('Comment for Amaka Chidinma Eze') as HTMLTextAreaElement).value).toMatch(/bright pupil/));
  expect(h.invoke).toHaveBeenCalledWith('ai-assist', { body: { school_id: 's1', feature: 'report_comment', input: { pupils: [{ first_name: 'Amaka', subjects: [{ subject: 'English', total: 78 }, { subject: 'Maths', total: 41 }] }], by: 'teacher', tone: 'warm' } } });
  expect(h.rpc.mock.calls.some((c) => c[0] === 'save_comment')).toBe(false); expect(screen.getByRole('status').textContent).toMatch(/Read it, change it/);
  fireEvent.click(screen.getByRole('button', { name: 'Save comments' })); await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('save_comment', expect.objectContaining({ p_student: 'k1', p_kind: 'teacher', p_text: expect.stringMatching(/bright pupil/) })));
});
it('comments: a pupil with no approved scores cannot be sent to the AI', async () => {
  await openComments(); const btn = await screen.findByRole('button', { name: 'Suggest a comment for Bayo Ade' }); expect(btn.hasAttribute('disabled')).toBe(true); expect(screen.getByText('Needs approved scores')).toBeTruthy();
  fireEvent.click(btn); expect(h.invoke).not.toHaveBeenCalled();
});
it('comments: a refusal from the server (no credit) is shown with the pupil name and leaves the box as it was', async () => {
  h.reply = { data: { error: 'Not enough AI credit left. The proprietor can buy an AI pack under Storage and AI.' }, error: null };
  await openComments(); const btn = await screen.findByRole('button', { name: 'Suggest a comment for Amaka Chidinma Eze' }); await waitFor(() => expect(btn.hasAttribute('disabled')).toBe(false));
  fireEvent.click(btn); await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toMatch(/Amaka Chidinma Eze: Not enough AI credit/); expect((screen.getByLabelText('Comment for Amaka Chidinma Eze') as HTMLTextAreaElement).value).toBe('');
});
it('comments: the principal asks for a comment "from the principal"', async () => {
  await openComments('principal'); const btn = await screen.findByRole('button', { name: 'Suggest a comment for Amaka Chidinma Eze' }); await waitFor(() => expect(btn.hasAttribute('disabled')).toBe(false)); fireEvent.click(btn);
  await waitFor(() => expect(h.invoke).toHaveBeenCalled()); expect((h.invoke.mock.calls[0][1] as { body: { input: { by: string } } }).body.input.by).toBe('principal');
});
it('comments: a very long answer is cut to the 500 character limit', async () => {
  h.reply = { data: { text: 'a'.repeat(900) }, error: null }; await openComments(); const btn = await screen.findByRole('button', { name: 'Suggest a comment for Amaka Chidinma Eze' }); await waitFor(() => expect(btn.hasAttribute('disabled')).toBe(false)); fireEvent.click(btn);
  await waitFor(() => expect((screen.getByLabelText('Comment for Amaka Chidinma Eze') as HTMLTextAreaElement).value.length).toBe(500));
});

const openPlan = async () => { const { LessonPlans } = await import('../staff/LessonPlans'); render(<LessonPlans role="teacher" />); await waitFor(() => screen.getByLabelText('Class')); };
it('lesson plan: the AI draft fills the four boxes from the class, subject and topic, and saves nothing', async () => {
  h.reply = { data: { text: 'Objectives\n- Name common nouns\nMaterials: chalk, textbook\nIntroduction: Ask pupils to name things in the room.\nSteps\n1. Explain nouns\n2. Practise\nAssessment: Five short questions\nHomework: Write ten nouns' }, error: null };
  await openPlan(); fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c3' } }); fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'English' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Draft with AI' })); expect(screen.getByRole('alert').textContent).toMatch(/write the topic first/); expect(h.invoke).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'Nouns' } }); fireEvent.click(screen.getByRole('button', { name: 'Draft with AI' })); await waitFor(() => screen.getByText(/Draft added to the boxes/));
  expect(h.invoke).toHaveBeenCalledWith('ai-assist', { body: { school_id: 's1', feature: 'lesson_plan', input: { class_name: 'Primary 3', subject: 'English', topic: 'Nouns' } } });
  expect((screen.getByLabelText('What pupils will learn') as HTMLTextAreaElement).value).toBe('- Name common nouns');
  expect(h.db.calls.some((c) => c.table === 'lesson_plans')).toBe(false);
});
it('lesson plan: AI off means no Draft with AI button', async () => {
  h.ai = { data: { enabled: false, remaining_kobo: 0 }, error: null }; await openPlan(); await new Promise((r) => setTimeout(r, 30)); expect(screen.queryByRole('button', { name: 'Draft with AI' })).toBeNull();
});
it('lesson plan: an answer that is not in the expected shape is refused rather than put in the boxes', async () => {
  h.reply = { data: { text: 'Sorry, I cannot help with that.' }, error: null }; await openPlan(); fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c3' } }); fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'English' } }); fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'Nouns' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Draft with AI' })); await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toMatch(/shape we could not read/); expect((screen.getByLabelText('What pupils will learn') as HTMLTextAreaElement).value).toBe('');
});

it('comments: draft all sends one batched request, fills boxes, saves nothing until Save', async () => {
  h.reply = { data: { comments: [{ ref: 0, comment: 'Amaka did well in English and should practise Maths.' }], text: 'x' }, error: null };
  await openComments();
  fireEvent.click(await screen.findByRole('button', { name: 'Draft all comments with AI' }));
  await waitFor(() => expect((screen.getByLabelText('Comment for Amaka Chidinma Eze') as HTMLTextAreaElement).value).toMatch(/did well in English/));
  expect(h.invoke).toHaveBeenCalledTimes(1);
  expect((h.invoke.mock.calls[0][1] as { body: { input: { pupils: unknown[] } } }).body.input.pupils).toHaveLength(1);
  expect(h.rpc.mock.calls.some((c) => c[0] === 'save_comment')).toBe(false);
  expect(screen.getByText(/AI drafts only/)).toBeTruthy();
});
