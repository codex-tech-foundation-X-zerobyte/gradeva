// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

type R = { data?: unknown; error?: { message: string } | null };
const h = vi.hoisted(() => ({ school: { id: 's1', name: 'Alpha School' }, signIn: vi.fn(), calls: [] as { n: string; a: Record<string, unknown> }[], handlers: {} as Record<string, (a: Record<string, unknown>) => R> }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc: (n: string, a: Record<string, unknown>) => { h.calls.push({ n, a }); const r = h.handlers[n]?.(a) ?? { data: null, error: null }; return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }); } } }));
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => ({ slug: 'alpha', school: h.school }) }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ signIn: h.signIn, session: null }) }));
import { ExamSignIn } from './ExamSignIn';

const QS = [{ id: 'q1', position: 1, body: 'What is 2+2?', options: ['3', '4', '5', '6'], marks: 1 }];
const live = (over: Record<string, unknown> = {}) => ({ state: 'live', exam_id: 'e1', title: 'JSS 1 Entrance', subject: 'Entrance exam', shuffle: false, seed: 's', seconds_left: 600, answers: {}, instructions: 'Answer every question.', questions: QS, ...over });
const ok = (exam: unknown) => ({ data: { ok: true, token: 'tok-1', name: 'Chidi Obi', exam_no: 'AL/ENT/2027/003', exam } });
const sent = (n: string) => h.calls.filter((c) => c.n === n);
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const page = () => render(<MemoryRouter initialEntries={['/exam']}><Routes><Route path="/exam" element={<ExamSignIn />} /><Route path="/student/exam" element={<p>PUPIL EXAM PAGE</p>} /></Routes></MemoryRouter>);
const submit = async (id = 'AL/ENT/2027/003', pin = '482913') => { fireEvent.change(screen.getByLabelText('Registration number or exam number'), { target: { value: id } }); fireEvent.change(screen.getByLabelText('PIN'), { target: { value: pin } }); fireEvent.click(screen.getByRole('button', { name: 'Sign in' })); await flush(); };
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); sessionStorage.clear(); h.calls.length = 0; h.handlers = {}; h.signIn.mockReset(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('the school slug and what was typed are sent; the answer for a wrong PIN and for a wrong number look the same', async () => {
  h.handlers.entrance_login = () => ({ data: { ok: false, reason: 'wrong' } }); page(); await submit(' al/ent/2027/003 ', ' 000000 ');
  expect(sent('entrance_login')[0].a).toEqual({ p_slug: 'alpha', p_exam_no: 'al/ent/2027/003', p_pin: '000000' }); const wrong = screen.getByRole('alert').textContent; expect(h.signIn).not.toHaveBeenCalled(); cleanup();
  h.handlers.entrance_login = () => ({ data: { ok: false, reason: 'unknown' } }); h.signIn.mockResolvedValue('Wrong login'); page(); await submit('NOPE/1', '000000'); expect(screen.getByRole('alert').textContent).toBe(wrong); expect(wrong).toMatch(/number or the PIN is not right/);
});
it('a number that is not an exam number is tried as a pupil\'s admission number, and a good pupil login goes to the pupil\'s Exam page', async () => {
  h.handlers.entrance_login = () => ({ data: { ok: false, reason: 'unknown' } }); h.signIn.mockResolvedValue(null); page(); await submit('GF/2026/014', '123456');
  expect(h.signIn).toHaveBeenCalledWith('student', 'GF/2026/014', '123456'); expect(screen.getByText('PUPIL EXAM PAGE')).toBeTruthy();
});
it('a locked number says how long to wait and does not try a pupil login; a read-only school and a broken connection have their own plain messages', async () => {
  h.handlers.entrance_login = () => ({ data: { ok: false, reason: 'locked', seconds: 590 } }); page(); await submit(); expect(screen.getByRole('alert').textContent).toMatch(/Wait 10 minutes.*ask the school for a new PIN/); expect(h.signIn).not.toHaveBeenCalled(); cleanup();
  h.handlers.entrance_login = () => ({ data: { ok: false, reason: 'readonly' } }); page(); await submit(); expect(screen.getByRole('alert').textContent).toMatch(/cannot run exams right now/); cleanup();
  h.handlers.entrance_login = () => ({ error: { message: 'Failed to fetch' } }); page(); await submit(); expect(screen.getByRole('alert').textContent).toMatch(/Could not connect/);
});
it('a candidate who signs in before the start waits, sees the name, number and instructions, and the exam opens by itself when it starts', async () => {
  let n = 0; h.handlers.entrance_login = () => ok({ state: 'waiting', title: 'JSS 1 Entrance', instructions: 'Answer every question.' }); h.handlers.entrance_join = () => (++n < 2 ? { data: { state: 'waiting', title: 'JSS 1 Entrance', instructions: 'Answer every question.' } } : { data: live() });
  page(); await submit(); expect(screen.getByText(/Waiting for the exam to start/)).toBeTruthy(); expect(screen.getByText(/Chidi Obi · AL\/ENT\/2027\/003/)).toBeTruthy(); expect(screen.getByText('Answer every question.')).toBeTruthy(); expect(sessionStorage.getItem('gradeva-entrance-token:alpha')).toBe('tok-1');
  await flush(4000); expect(screen.getByText(/Waiting for the exam/)).toBeTruthy(); await flush(4000); expect(screen.getByText('What is 2+2?')).toBeTruthy(); expect(sent('entrance_join')[0].a).toEqual({ p_token: 'tok-1' });
});
it('the exam sends answers and the hand-in with the session token (never the exam id or a pupil call), shows no score, and keeps working through a dropped connection', async () => {
  let down = false; h.handlers.entrance_login = () => ok(live()); h.handlers.entrance_save = () => (down ? { error: { message: 'Failed to fetch' } } : { data: { state: 'live', seconds_left: 500 } }); h.handlers.entrance_submit = () => ({ data: { state: 'ended', submitted: true } });
  page(); await submit(); fireEvent.click(screen.getByRole('radio', { name: /^B4$/ })); await flush(8000); expect(sent('entrance_save')[0].a).toEqual({ p_token: 'tok-1', p_answers: { q1: 1 } }); expect(sent('cbt_save')).toHaveLength(0);
  down = true; fireEvent.click(screen.getByRole('radio', { name: /^A3$/ })); await flush(8000); expect(screen.getByRole('alert').textContent).toMatch(/saved on this computer/); expect(JSON.parse(localStorage.getItem('gradeva-cbt:e1:AL/ENT/2027/003')!).answers).toEqual({ q1: 0 });
  fireEvent.click(screen.getByRole('button', { name: 'Submit exam' })); fireEvent.click(screen.getByRole('button', { name: 'Yes, hand in' })); await flush(); down = false; await flush(8000);
  expect(sent('entrance_submit').at(-1)!.a).toEqual({ p_token: 'tok-1', p_answers: { q1: 0 } }); expect(screen.getByRole('status').textContent).toMatch(/handed in.*school will contact your parent/); expect(screen.getByRole('status').textContent).not.toMatch(/\d+%|score/i);
});
it('a refresh in the middle goes straight back in with the saved session; an expired session returns to the sign-in form and clears it', async () => {
  sessionStorage.setItem('gradeva-entrance-token:alpha', 'tok-1'); sessionStorage.setItem('gradeva-entrance-token:alpha:who', JSON.stringify({ name: 'Chidi Obi', exam_no: 'AL/ENT/2027/003' })); h.handlers.entrance_join = () => ({ data: live() });
  page(); await flush(); expect(screen.getByText('What is 2+2?')).toBeTruthy(); expect(screen.getByText(/Chidi Obi/)).toBeTruthy(); cleanup();
  h.handlers.entrance_join = () => ({ data: { state: 'signed_out' } }); page(); await flush(); expect(screen.getByLabelText('PIN')).toBeTruthy(); expect(sessionStorage.getItem('gradeva-entrance-token:alpha')).toBeNull();
});
it('if the session ends in the middle of the exam, the candidate is sent back to sign in with a message, and the answers on the computer are kept', async () => {
  h.handlers.entrance_login = () => ok(live()); h.handlers.entrance_save = () => ({ data: { state: 'signed_out' } }); page(); await submit(); fireEvent.click(screen.getByRole('radio', { name: /^B4$/ })); await flush(8000);
  expect(screen.getByRole('alert').textContent).toMatch(/session ended.*answers on this computer are kept/); expect(screen.getByLabelText('PIN')).toBeTruthy(); expect(JSON.parse(localStorage.getItem('gradeva-cbt:e1:AL/ENT/2027/003')!).answers).toEqual({ q1: 1 });
});
it('signing out clears the session; a closed exam and an ended one show their own message', async () => {
  h.handlers.entrance_login = () => ok({ state: 'closed', title: 'JSS 1 Entrance' }); page(); await submit(); expect(screen.getByRole('alert').textContent).toMatch(/not open yet/); fireEvent.click(screen.getByRole('button', { name: 'Sign out' })); expect(sessionStorage.getItem('gradeva-entrance-token:alpha')).toBeNull(); expect(screen.getByLabelText('PIN')).toBeTruthy(); cleanup();
  h.handlers.entrance_login = () => ok({ state: 'ended', title: 'JSS 1 Entrance', submitted: false }); page(); await submit(); expect(screen.getByRole('status').textContent).toBe('This exam has ended.');
});
