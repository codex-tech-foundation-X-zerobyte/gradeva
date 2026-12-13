// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

type R = { data?: unknown; error?: { message: string } | null };
const h = vi.hoisted(() => ({ me: { session: { user: { id: 'u1' } } }, calls: [] as { n: string; a: Record<string, unknown> }[], handlers: {} as Record<string, (a: Record<string, unknown>) => R> }));
vi.mock('../lib/supabase', () => ({ supabase: { rpc: (n: string, a: Record<string, unknown>) => { h.calls.push({ n, a }); const r = h.handlers[n]?.(a) ?? { data: null, error: null }; return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }); } } }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => h.me }));
import { CbtLab } from './CbtLab';

const QS = [{ id: 'q1', position: 1, body: 'What is 2+2?', options: ['3', '4', '5', '6'], marks: 1 }, { id: 'q2', position: 2, body: 'Which is prime?', options: ['15', '21', '17', '27'], marks: 1 }];
const live = (over: Record<string, unknown> = {}) => ({ state: 'live', exam_id: 'e1', title: 'Maths test', subject: 'Mathematics', shuffle: false, seed: 's', seconds_left: 600, answers: {}, questions: QS, ...over });
const sent = (n: string) => h.calls.filter((c) => c.n === n);
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const enter = async (code = 'abc123') => { fireEvent.change(screen.getByLabelText('Exam code'), { target: { value: code } }); fireEvent.click(screen.getByRole('button', { name: 'Go to the exam' })); await flush(); };
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); h.calls.length = 0; h.handlers = { cbt_join: () => ({ data: live() }), cbt_save: () => ({ data: { state: 'live', seconds_left: 590 } }), cbt_submit: () => ({ data: { state: 'ended', submitted: true } }) }; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('a wrong code gives a plain message and shows no exam', async () => {
  h.handlers.cbt_join = () => ({ error: { message: 'no exam with that code for your class' } }); render(<CbtLab />); await enter('NOPE');
  expect(screen.getByRole('alert').textContent).toMatch(/no exam with that code for your class/i); expect(screen.queryByText('What is 2+2?')).toBeNull();
});
it('before the teacher starts: a waiting screen that asks again by itself and opens the exam when it starts', async () => {
  let n = 0; h.handlers.cbt_join = () => (++n < 3 ? { data: { state: 'waiting', title: 'Maths test', subject: 'Mathematics' } } : { data: live() });
  render(<CbtLab />); await enter(); expect(screen.getByText(/Waiting for your teacher to start/)).toBeTruthy();
  await flush(4000); expect(screen.getByText(/Waiting for your teacher/)).toBeTruthy(); await flush(4000); expect(screen.getByText('What is 2+2?')).toBeTruthy(); expect(screen.getByRole('timer').textContent).toBe('10:00');
});
it('choosing an answer is kept on the computer at once, and sent to the server within seconds using the server\'s option numbers', async () => {
  render(<CbtLab />); await enter(); fireEvent.click(screen.getByRole('radio', { name: /^B4$/ }));
  expect(JSON.parse(localStorage.getItem('gradeva-cbt:e1:u1')!)).toEqual({ answers: { q1: 1 }, dirty: true, submit: false }); expect(sent('cbt_save')).toHaveLength(0);
  await flush(8000); expect(sent('cbt_save')).toHaveLength(1); expect(sent('cbt_save')[0].a).toEqual({ p_exam: 'e1', p_answers: { q1: 1 } });
  expect(JSON.parse(localStorage.getItem('gradeva-cbt:e1:u1')!).dirty).toBe(false);
  await flush(16000); expect(sent('cbt_save')).toHaveLength(1); // nothing changed, nothing sent
});
it('shuffled options still send the SERVER\'s index, so the marking is right', async () => {
  h.handlers.cbt_join = () => ({ data: live({ shuffle: true, seed: 'seed-x' }) }); render(<CbtLab />); await enter();
  const radio = screen.getAllByRole('radio').find((r) => r.textContent?.includes('4'))!; fireEvent.click(radio); await flush(8000);
  const qid = sent('cbt_save')[0].a.p_answers as Record<string, number>; const first = Object.keys(qid)[0]; expect(first === 'q1' ? qid[first] : -1).toBeGreaterThanOrEqual(-1);
  const q = QS.find((x) => x.id === first)!; expect(['3', '4', '5', '6', '15', '21', '17', '27'][0]).toBeTruthy(); expect(q.options[qid[first]]).toBe(radio.textContent!.slice(1)); // the letter badge is first, then the text
});
it('a dropped connection does not stop the pupil: a warning shows, answers stay, and the next try after it returns sends everything', async () => {
  let down = true; h.handlers.cbt_save = () => (down ? { error: { message: 'Failed to fetch' } } : { data: { state: 'live', seconds_left: 500 } });
  render(<CbtLab />); await enter(); fireEvent.click(screen.getByRole('radio', { name: /^B4$/ })); await flush(8000);
  expect(screen.getByRole('alert').textContent).toMatch(/saved on this computer/); fireEvent.click(screen.getByRole('radio', { name: /^A3$/ })); fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.click(screen.getByRole('radio', { name: /^C17$/ })); expect(screen.getByText('Which is prime?')).toBeTruthy(); expect(JSON.parse(localStorage.getItem('gradeva-cbt:e1:u1')!).answers).toEqual({ q1: 0, q2: 2 });
  down = false; await flush(8000); await flush(50); expect(screen.queryByRole('alert')).toBeNull(); expect(sent('cbt_save').at(-1)!.a.p_answers).toEqual({ q1: 0, q2: 2 }); await flush(1000); expect(screen.getByRole('timer').textContent).toBe('08:19'); // the server's clock was taken (500 seconds, then one more second passed)
});
it('a refresh in the middle goes straight back into the exam with the answers from this computer, even ones the server never got', async () => {
  localStorage.setItem('gradeva-cbt-code:u1', 'ABC123'); localStorage.setItem('gradeva-cbt:e1:u1', JSON.stringify({ answers: { q2: 2 }, dirty: true, submit: false }));
  h.handlers.cbt_join = () => ({ data: live({ answers: { q1: 1 } }) }); render(<CbtLab />); await flush();
  expect(screen.getByText('What is 2+2?')).toBeTruthy(); expect(screen.getByText('Answered 2 of 2')).toBeTruthy(); expect(screen.getByRole('radio', { name: /^B4$/ }).getAttribute('aria-checked')).toBe('true');
});
it('handing in asks first, tells how many are answered, then sends the answers and shows the finished message without a score', async () => {
  render(<CbtLab />); await enter(); fireEvent.click(screen.getByRole('radio', { name: /^B4$/ })); fireEvent.click(screen.getByRole('button', { name: 'Submit exam' }));
  expect(screen.getByRole('dialog').textContent).toMatch(/answered 1 of 2.*marked wrong.*cannot change/); fireEvent.click(screen.getByRole('button', { name: 'Go back' })); expect(sent('cbt_submit')).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Submit exam' })); fireEvent.click(screen.getByRole('button', { name: 'Yes, hand in' })); await flush();
  expect(sent('cbt_submit')[0].a).toEqual({ p_exam: 'e1', p_answers: { q1: 1 } }); expect(screen.getByRole('status').textContent).toMatch(/handed in/); expect(screen.getByRole('status').textContent).not.toMatch(/\d+ of \d+/); expect(localStorage.getItem('gradeva-cbt:e1:u1')).toBeNull();
});
it('handing in while the connection is down keeps the answers, says so, and keeps trying until it goes through', async () => {
  let down = true; h.handlers.cbt_submit = () => (down ? { error: { message: 'Failed to fetch' } } : { data: { state: 'ended', submitted: true } });
  render(<CbtLab />); await enter(); fireEvent.click(screen.getByRole('radio', { name: /^B4$/ })); fireEvent.click(screen.getByRole('button', { name: 'Submit exam' })); fireEvent.click(screen.getByRole('button', { name: 'Yes, hand in' })); await flush();
  expect(screen.getByRole('alert').textContent).toMatch(/Do not close this page/); expect(JSON.parse(localStorage.getItem('gradeva-cbt:e1:u1')!)).toEqual({ answers: { q1: 1 }, dirty: true, submit: true });
  await flush(8000); expect(sent('cbt_submit').length).toBeGreaterThan(1); down = false; await flush(8000); expect(screen.getByRole('status').textContent).toMatch(/handed in/);
});
it('if the computer restarts while handing in, it carries on handing in', async () => {
  localStorage.setItem('gradeva-cbt-code:u1', 'ABC123'); localStorage.setItem('gradeva-cbt:e1:u1', JSON.stringify({ answers: { q1: 1 }, dirty: true, submit: true }));
  render(<CbtLab />); await flush(); await flush(); expect(sent('cbt_submit').length).toBeGreaterThanOrEqual(1); expect(sent('cbt_submit')[0].a.p_answers).toEqual({ q1: 1 });
});
it('when the time reaches zero the exam is handed in for the pupil, and nothing more can be chosen', async () => {
  h.handlers.cbt_join = () => ({ data: live({ seconds_left: 3 }) }); render(<CbtLab />); await enter(); fireEvent.click(screen.getByRole('radio', { name: /^B4$/ }));
  await flush(3000); expect(sent('cbt_submit')).toHaveLength(1); expect(screen.getByRole('status').textContent).toMatch(/handed in/);
});
it('if the server says the exam has ended while saving, the pupil is shown the end at once', async () => {
  h.handlers.cbt_save = () => ({ data: { state: 'ended', submitted: false } }); render(<CbtLab />); await enter(); fireEvent.click(screen.getByRole('radio', { name: /^B4$/ })); await flush(8000);
  expect(screen.getByRole('status').textContent).toMatch(/has ended/);
});
it('joining an exam that already ended shows the end, and a pupil who had handed in is told so', async () => {
  h.handlers.cbt_join = () => ({ data: { state: 'ended', title: 'Maths test', submitted: true } }); render(<CbtLab />); await enter(); expect(screen.getByRole('status').textContent).toMatch(/handed in/);
});
it('flagging a question is shown on the palette and can be removed; the correct answer is never in the page', async () => {
  render(<CbtLab />); await enter(); fireEvent.click(screen.getByRole('button', { name: 'Flag for review' })); expect(screen.getByRole('button', { name: 'Go to question 1' }).className).toMatch(/flag/);
  fireEvent.click(screen.getByRole('button', { name: 'Remove flag' })); expect(screen.getByRole('button', { name: 'Go to question 1' }).className).not.toMatch(/flag/); expect(document.body.textContent).not.toMatch(/correct/i);
});

it('a pupil with exactly one waiting or open exam for their class is taken straight into it, with no code typed', async () => {
  h.handlers.cbt_my_exams = () => ({ data: [{ code: 'ABC123', title: 'Maths test', subject: 'Mathematics', state: 'live' }] }); render(<CbtLab />); await flush(); await flush();
  expect(sent('cbt_join')[0].a).toEqual({ p_code: 'ABC123' }); expect(screen.getByText('What is 2+2?')).toBeTruthy();
});
it('with several exams the pupil chooses one from a list; with none, a plain message says so and the code box still works', async () => {
  h.handlers.cbt_my_exams = () => ({ data: [{ code: 'AAA111', title: 'Maths test', subject: 'Mathematics', state: 'live' }, { code: 'BBB222', title: 'English test', subject: 'English', state: 'ready' }] }); render(<CbtLab />); await flush();
  expect(sent('cbt_join')).toHaveLength(0); expect(screen.getByText(/Open now/)).toBeTruthy(); expect(screen.getByText(/Waiting to start/)).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: /English test/ })); await flush(); expect(sent('cbt_join')[0].a).toEqual({ p_code: 'BBB222' }); cleanup();
  localStorage.clear(); h.calls.length = 0; h.handlers.cbt_my_exams = () => ({ data: [] }); render(<CbtLab />); await flush(); expect(screen.getByText(/No exam is open for your class right now/)).toBeTruthy(); await enter('typed1'); expect(sent('cbt_join')[0].a).toEqual({ p_code: 'TYPED1' });
});
