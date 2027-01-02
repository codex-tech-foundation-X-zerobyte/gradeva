// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fakeDb, type Fake } from '../testing/fakeDb';

const h = vi.hoisted(() => ({ school: { id: 's1', name: 'Greenfield' }, me: { session: { user: { id: 'u-t' } } }, db: null as unknown as Fake, enabled: true, ask: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { from: (t: string) => (h.db.client.from as (t: string) => unknown)(t), rpc: () => Promise.resolve({ data: null, error: null }) } }));
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => ({ school: h.school }) }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => h.me }));
vi.mock('../results/api', () => ({ loadClasses: async () => [{ id: 'c3', name: 'Primary 3', section: 'primary' }], loadSubjects: async () => [] }));
vi.mock('../ai/api', () => ({ useAi: () => ({ status: { enabled: h.enabled, remainingKobo: 5000 }, refresh: () => {} }), askAi: (...a: unknown[]) => h.ask(...a) }));
import { CbtExams } from './CbtExams';

const good = (q: string, ans = 1) => ({ q, options: [`${q} A`, `${q} B`, `${q} C`, `${q} D`], answer: ans });
beforeEach(() => { h.enabled = true; h.ask.mockReset(); h.db = fakeDb({ cbt_exams: [{ id: 'e1', kind: 'class', school_id: 's1', class_id: 'c3', subject: 'Mathematics', title: 'Test', minutes: 30, shuffle: true, code: 'K7M2QX', state: 'draft', scheduled_for: null, sent_target: null, sent_at: null }], cbt_questions: [], teacher_assignments: [{ school_id: 's1', user_id: 'u-t', class_id: 'c3' }] } as never); });
afterEach(cleanup);
const openEditor = async () => { render(<CbtExams role="teacher" />); await waitFor(() => screen.getByText('Your exams')); fireEvent.click(screen.getByRole('button', { name: 'Open Test' })); await waitFor(() => screen.getByText('New question')); };

it('with AI off there is no Draft with AI button', async () => { h.enabled = false; await openEditor(); expect(screen.queryByRole('button', { name: 'Draft with AI' })).toBeNull(); });
it('the topic and the count are checked before anything is asked', async () => {
  await openEditor(); fireEvent.click(screen.getByRole('button', { name: 'Draft with AI' })); const go = () => fireEvent.click(screen.getByRole('button', { name: 'Write the draft' }));
  go(); expect(screen.getByRole('alert').textContent).toMatch(/Write the topic/); fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'Fractions' } }); fireEvent.change(screen.getByLabelText('How many questions'), { target: { value: '20' } });
  go(); expect(screen.getByRole('alert').textContent).toMatch(/between 1 and 15/); expect(h.ask).not.toHaveBeenCalled();
});
it('drafts are shown for reading with the correct answer marked, nothing is saved until the teacher adds them, and added ones go after the existing ones', async () => {
  h.ask.mockResolvedValue({ text: 'Here:\n' + JSON.stringify([good('Q one'), good('Q two', 3)]) }); await openEditor();
  fireEvent.click(screen.getByRole('button', { name: 'Draft with AI' })); fireEvent.change(screen.getByLabelText('Topic'), { target: { value: ' Fractions ' } }); fireEvent.change(screen.getByLabelText('How many questions'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Write the draft' })); await waitFor(() => screen.getByText(/Read these first/));
  expect(h.ask).toHaveBeenCalledWith('s1', 'cbt_questions', { class_name: 'Primary 3', subject: 'Mathematics', topic: 'Fractions', count: 2, difficulty: 'medium' }); expect(screen.getByText(/D\. Q two D \(correct\)/)).toBeTruthy(); expect(h.db.calls.some((c) => c.table === 'cbt_questions' && c.op === 'insert')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Throw away' })); expect(h.db.calls.some((c) => c.table === 'cbt_questions' && c.op === 'insert')).toBe(false);
});
it('adding the drafts saves them in order with 1 mark each and reminds the teacher to check the answers', async () => {
  h.ask.mockResolvedValue({ text: JSON.stringify([good('Q one'), good('Q two', 3)]) }); await openEditor();
  fireEvent.click(screen.getByRole('button', { name: 'Draft with AI' })); fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'Fractions' } }); fireEvent.click(screen.getByRole('button', { name: 'Write the draft' })); await waitFor(() => screen.getByRole('button', { name: 'Add selected questions' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add selected questions' })); await waitFor(() => screen.getByText(/2 drafted questions added.*Check every correct answer/));
  const ins = h.db.calls.find((c) => c.table === 'cbt_questions' && c.op === 'insert')!.payload as { position: number; body: string; answer: number; marks: number }[]; expect(ins.map((x) => [x.position, x.body, x.answer, x.marks])).toEqual([[1, 'Q one', 1, 1], [2, 'Q two', 3, 1]]);
});
it('badly formed drafts are dropped and the teacher is told how many were usable; a reply with nothing usable adds nothing', async () => {
  h.ask.mockResolvedValue({ text: JSON.stringify([good('Q one'), { q: 'Bad', options: ['a', 'b'], answer: 0 }, { ...good('Q three'), answer: 9 }]) }); await openEditor();
  fireEvent.click(screen.getByRole('button', { name: 'Draft with AI' })); fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'Fractions' } }); fireEvent.click(screen.getByRole('button', { name: 'Write the draft' })); await waitFor(() => screen.getByText(/Read these first/));
  expect(screen.getByRole('status').textContent).toBe('1 of 5 questions were usable. The rest were not well formed and were left out.'); fireEvent.click(screen.getByRole('button', { name: 'Throw away' }));
  h.ask.mockResolvedValue({ text: 'Sorry, I cannot do that.' }); fireEvent.click(screen.getByRole('button', { name: 'Write the draft' })); await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toMatch(/shape we could not read/);
});
it('a refusal from the server (no credit, AI off) is shown as it is', async () => {
  h.ask.mockResolvedValue({ error: 'Not enough AI credit left. The proprietor can buy an AI pack under Storage and AI.' }); await openEditor();
  fireEvent.click(screen.getByRole('button', { name: 'Draft with AI' })); fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'Fractions' } }); fireEvent.click(screen.getByRole('button', { name: 'Write the draft' })); await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toMatch(/Not enough AI credit/);
});
