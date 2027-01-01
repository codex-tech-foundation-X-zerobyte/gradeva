// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fakeDb, type Fake } from './testing/fakeDb';

const h = vi.hoisted(() => ({ db: null as unknown as Fake, rpc: vi.fn(), rpcResult: { data: 1, error: null } as { data: unknown; error: null | { message: string } }, me: 'u-teacher' }));
vi.mock('./lib/supabase', () => ({ supabase: { from: (t: string) => (h.db.client.from as (t: string) => unknown)(t), rpc: (...a: unknown[]) => { h.rpc(...a); return Promise.resolve(h.rpcResult); } } }));
vi.mock('./auth/SchoolContext', () => ({ useSchool: () => ({ school: { id: 's1', name: 'Greenfield' } }) }));
vi.mock('./auth/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: h.me } } }) }));
const stu = (id: string, name: string, dob: string | null, status = 'active') => ({ id, admission_no: 'A' + id, full_name: name, class_id: 'c3', user_id: null, status, date_of_birth: dob, classes: { name: 'Primary 3' }, student_parents: [] });
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const todayStr = () => iso(new Date()); const plusDays = (n: number) => iso(new Date(Date.now() + n * 86400000)); // staff register reads the device date
vi.mock('./people/api', () => ({ loadStudents: async () => { const t = new Date(Date.now() + 3600_000).toISOString().slice(0, 10); const y = Number(t.slice(0, 4)); const md = (n: number) => new Date(Date.now() + 3600_000 + n * 86400000).toISOString().slice(4, 10);
  return [stu('1', 'Amaka Eze', `${y - 9}${md(0)}`), stu('2', 'Bayo Ade', `${y - 10}${md(2)}`), stu('3', 'Nodate Kid', null), stu('4', 'Gone Kid', `${y - 8}${md(0)}`, 'withdrawn')]; } }));
vi.mock('./results/api', () => ({ loadClasses: async () => [{ id: 'c3', name: 'Primary 3', section: 'primary' }, { id: 'c4', name: 'Primary 4', section: 'primary' }], loadSubjects: async () => [{ section: 'primary', name: 'English' }, { section: 'primary', name: 'Mathematics' }] }));
beforeEach(() => { h.db = fakeDb({}); h.rpc.mockReset(); h.rpcResult = { data: 1, error: null }; h.me = 'u-teacher';
  h.db.store.members = [{ school_id: 's1', user_id: 'u-teacher', full_name: 'Mrs Ada', role: 'teacher', active: true }, { school_id: 's1', user_id: 'u-bola', full_name: 'Mr Bola', role: 'teacher', active: true }, { school_id: 's1', user_id: 'u-pri', full_name: 'Principal Okoro', role: 'principal', active: true }]; });
afterEach(cleanup);

// ---------- birthdays page ----------
it('birthdays: today and this week, pupils who left not shown, a count of pupils with no date', async () => {
  const { BirthdaysPage } = await import('./birthdays/BirthdaysPage'); render(<BirthdaysPage />); await waitFor(() => screen.getByText('Amaka Eze'));
  expect(screen.getByText('turns 9')).toBeTruthy(); expect(screen.getByText('Bayo Ade')).toBeTruthy(); expect(screen.queryByText('Gone Kid')).toBeNull();
  expect(screen.getByText('No date of birth yet').parentElement!.textContent).toMatch(/1/); expect(screen.getByRole('button', { name: 'Send greetings to 1 parent' })).toBeTruthy();
});
it('birthdays: greeting one parent or everyone sends the right pupils, and says when nothing new was sent', async () => {
  const { BirthdaysPage } = await import('./birthdays/BirthdaysPage'); render(<BirthdaysPage />); await waitFor(() => screen.getByText('Amaka Eze'));
  fireEvent.click(screen.getByLabelText('Greet the parent of Amaka Eze')); await waitFor(() => screen.getByRole('status'));
  expect(h.rpc).toHaveBeenCalledWith('send_birthday_greetings', { p_school: 's1', p_students: ['1'] }); expect(screen.getByRole('status').textContent).toBe('Greeting sent to the parents of 1 pupil.');
  h.rpcResult = { data: 0, error: null }; fireEvent.click(screen.getByRole('button', { name: 'Send greetings to 1 parent' })); await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Those parents were already greeted today.'));
  expect(h.rpc).toHaveBeenLastCalledWith('send_birthday_greetings', { p_school: 's1', p_students: null });
  h.rpcResult = { data: null, error: { message: 'x' } }; fireEvent.click(screen.getByRole('button', { name: 'Send greetings to 1 parent' })); await waitFor(() => screen.getByRole('alert'));
});

// ---------- staff leave ----------
const todayPlus = (n: number) => plusDays(n);
it('leave: validation happens before anything is sent', async () => {
  const { validateLeave, leaveDays } = await import('./staff/StaffLeave'); const T = '2026-12-04';
  expect(validateLeave('', '', '', T)).toMatch(/Choose/); expect(validateLeave('2026-12-10', '2026-12-08', '', T)).toMatch(/cannot be before/); expect(validateLeave('2026-12-01', '2026-12-03', '', T)).toMatch(/already ended/);
  expect(validateLeave('2026-12-05', '2027-04-01', '', T)).toMatch(/90 days/); expect(validateLeave('2026-12-05', '2026-12-07', 'x'.repeat(301), T)).toMatch(/300/); expect(validateLeave('2026-12-05', '2026-12-07', 'Hospital', T)).toBeNull(); expect(leaveDays('2026-12-05', '2026-12-07')).toBe(3);
});
it('leave: a teacher asks, sees her own request as waiting, and can withdraw it', async () => {
  const { StaffLeave } = await import('./staff/StaffLeave'); render(<StaffLeave role="teacher" />); await waitFor(() => screen.getByText('No requests yet.'));
  expect(screen.queryByText('Waiting for approval')).toBeNull();
  fireEvent.change(screen.getByLabelText('From'), { target: { value: todayPlus(5) } }); fireEvent.change(screen.getByLabelText('To'), { target: { value: todayPlus(7) } }); fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Hospital' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send request' })); await waitFor(() => screen.getByRole('status'));
  expect(h.db.calls.find((c) => c.table === 'staff_leave')!.payload).toMatchObject({ school_id: 's1', kind: 'sick', from_day: todayPlus(5), to_day: todayPlus(7), reason: 'Hospital' });
  h.db.store.staff_leave = [{ id: 'l1', school_id: 's1', user_id: 'u-teacher', kind: 'sick', from_day: todayPlus(5), to_day: todayPlus(7), reason: 'Hospital', status: 'waiting', decision_note: null }];
  cleanup(); render(<StaffLeave role="teacher" />); await waitFor(() => screen.getByText(/3 days/)); expect(screen.getByText('Waiting')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Withdraw request/ })); await waitFor(() => expect(h.db.store.staff_leave).toHaveLength(0));
});
it('leave: a bad request is refused on the screen and nothing is sent', async () => {
  const { StaffLeave } = await import('./staff/StaffLeave'); render(<StaffLeave role="teacher" />); await waitFor(() => screen.getByText('No requests yet.'));
  fireEvent.click(screen.getByRole('button', { name: 'Send request' })); expect(screen.getByRole('alert').textContent).toMatch(/Choose the first and last day/); expect(h.db.calls.some((c) => c.table === 'staff_leave')).toBe(false);
});
it('leave: the principal sees what is waiting, not their own, and decides with a note; the proprietor can decide their own', async () => {
  h.db.store.staff_leave = [{ id: 'l1', school_id: 's1', user_id: 'u-teacher', kind: 'sick', from_day: todayPlus(5), to_day: todayPlus(5), reason: 'Clinic', status: 'waiting', decision_note: null },
    { id: 'l2', school_id: 's1', user_id: 'u-pri', kind: 'casual', from_day: todayPlus(9), to_day: todayPlus(9), reason: 'Event', status: 'waiting', decision_note: null }];
  h.me = 'u-pri'; const { StaffLeave } = await import('./staff/StaffLeave'); render(<StaffLeave role="principal" />); await waitFor(() => screen.getByText('Waiting for approval'));
  const box = screen.getByText('Waiting for approval').closest('section')!; expect(within(box).getByText('Mrs Ada')).toBeTruthy(); expect(within(box).queryByText('Principal Okoro')).toBeNull();
  fireEvent.change(screen.getByLabelText('Note for Mrs Ada'), { target: { value: 'Get well soon' } }); fireEvent.click(screen.getByLabelText('Approve leave for Mrs Ada'));
  await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('decide_leave', { p_id: 'l1', p_approve: true, p_note: 'Get well soon' })); await waitFor(() => screen.getByRole('status'));
  cleanup(); render(<StaffLeave role="owner" />); await waitFor(() => screen.getByText('Waiting for approval')); expect(within(screen.getByText('Waiting for approval').closest('section')!).getByText('Principal Okoro')).toBeTruthy();
});
it('leave: an already-decided request says so', async () => {
  h.db.store.staff_leave = [{ id: 'l1', school_id: 's1', user_id: 'u-teacher', kind: 'sick', from_day: todayPlus(5), to_day: todayPlus(5), reason: '', status: 'waiting', decision_note: null }]; h.me = 'u-pri'; h.rpcResult = { data: null, error: { message: 'that request was already decided' } };
  const { StaffLeave } = await import('./staff/StaffLeave'); render(<StaffLeave role="principal" />); await waitFor(() => screen.getByLabelText('Decline leave for Mrs Ada')); fireEvent.click(screen.getByLabelText('Decline leave for Mrs Ada'));
  await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toBe('That request was already decided.');
});
it('staff register: a person on approved leave today is pre-marked On leave, and what the person clicks is not overwritten', async () => {
  h.db.store.staff_leave = [{ id: 'l1', school_id: 's1', user_id: 'u-teacher', kind: 'sick', from_day: todayStr(), to_day: todayPlus(2), reason: '', status: 'approved', decision_note: null },
    { id: 'l2', school_id: 's1', user_id: 'u-bola', kind: 'sick', from_day: todayStr(), to_day: todayPlus(2), reason: '', status: 'waiting', decision_note: null }];
  const { StaffAttendance } = await import('./staff/StaffAttendance'); render(<StaffAttendance />);
  await waitFor(() => expect(screen.getByLabelText('On leave: Mrs Ada').getAttribute('aria-pressed')).toBe('true')); expect(screen.getByText(/approved leave today/)).toBeTruthy();
  expect(screen.getByLabelText('On leave: Mr Bola').getAttribute('aria-pressed')).toBe('false'); // a waiting request does not count
  fireEvent.click(screen.getByLabelText('Present: Mrs Ada')); expect(screen.getByLabelText('Present: Mrs Ada').getAttribute('aria-pressed')).toBe('true');
});

// ---------- lesson plans ----------
const plan = (id: string, user: string, cls: string, subject: string, status: string, topic = 'Fractions') => ({ id, school_id: 's1', user_id: user, class_id: cls, subject, week_of: '', topic, objectives: 'Learn A', activities: 'Do B', materials: 'Paper', assessment: 'Quiz', status, principal_note: null });
it('lesson plans: week helpers and who is missing', async () => {
  const { mondayOf, addWeeks, missingPlans } = await import('./staff/LessonPlans');
  expect(mondayOf('2026-12-06')).toBe('2026-11-30'); expect(mondayOf('2026-12-07')).toBe('2026-12-07'); expect(mondayOf('2026-12-04')).toBe('2026-11-30'); expect(addWeeks('2026-12-07', -1)).toBe('2026-11-30');
  expect(missingPlans([{ user_id: 'a', class_id: 'c3' }, { user_id: 'a', class_id: 'c3' }, { user_id: 'b', class_id: 'c3' }, { user_id: 'c', class_id: 'c4' }], [{ user_id: 'a', class_id: 'c3', status: 'sent' }, { user_id: 'b', class_id: 'c3', status: 'draft' }])).toEqual([{ user_id: 'b', class_id: 'c3' }, { user_id: 'c', class_id: 'c4' }]);
});
async function openPlans(role: string) { const { LessonPlans, mondayOf } = await import('./staff/LessonPlans'); const monday = mondayOf(todayStr()); for (const r of h.db.store.lesson_plans ?? []) r.week_of = monday; render(<LessonPlans role={role} />); await waitFor(() => screen.getByText(/Week of/)); return monday; }
it('lesson plans: a teacher writes a plan for a class she is assigned to and sends it to the principal', async () => {
  h.db.store.teacher_assignments = [{ school_id: 's1', user_id: 'u-teacher', class_id: 'c3', subject: null }]; const monday = await openPlans('teacher');
  expect(within(screen.getByLabelText('Class')).queryByText('Primary 4')).toBeNull(); // not hers
  fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c3' } }); fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Mathematics' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send to principal' })); expect(screen.getByRole('alert').textContent).toMatch(/Choose the class, the subject and write the topic/);
  fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'Equivalent fractions' } }); fireEvent.click(screen.getByRole('button', { name: 'Send to principal' })); await waitFor(() => screen.getByText('Plan sent to the principal.'));
  expect(h.db.calls.find((c) => c.table === 'lesson_plans')!.payload).toMatchObject({ school_id: 's1', class_id: 'c3', subject: 'Mathematics', week_of: monday, topic: 'Equivalent fractions', status: 'sent' });
});
it('lesson plans: a draft can be saved, changed and deleted; a seen plan cannot be changed', async () => {
  h.db.store.teacher_assignments = [{ school_id: 's1', user_id: 'u-teacher', class_id: 'c3', subject: null }];
  h.db.store.lesson_plans = [plan('p1', 'u-teacher', 'c3', 'English', 'draft', 'Reported speech'), plan('p2', 'u-teacher', 'c3', 'Mathematics', 'seen', 'Fractions')]; await openPlans('teacher');
  expect(screen.queryByLabelText('Change Fractions')).toBeNull(); expect(screen.getByLabelText('Change Reported speech')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Change Reported speech')); expect((screen.getByLabelText('Topic') as HTMLInputElement).value).toBe('Reported speech'); fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'Direct speech' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' })); await waitFor(() => screen.getByText('Draft saved.')); expect(h.db.store.lesson_plans.find((r) => r.id === 'p1')!.topic).toBe('Direct speech');
  vi.spyOn(window, 'confirm').mockReturnValue(true); fireEvent.click(screen.getByLabelText('Delete Direct speech')); await waitFor(() => expect(h.db.store.lesson_plans.some((r) => r.id === 'p1')).toBe(false));
});
it('lesson plans: a duplicate is explained, not shown as a database error', async () => {
  h.db.store.teacher_assignments = [{ school_id: 's1', user_id: 'u-teacher', class_id: 'c3', subject: null }]; h.db.fail['lesson_plans.insert'] = 'duplicate key value'; await openPlans('teacher');
  fireEvent.change(screen.getByLabelText('Class'), { target: { value: 'c3' } }); fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'English' } }); fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'X' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save draft' })); await waitFor(() => screen.getByRole('alert')); expect(screen.getByRole('alert').textContent).toMatch(/already have a plan for this class and subject/);
});
it('lesson plans: the principal sees sent plans and who has not sent one, opens a plan and marks it seen with a comment', async () => {
  h.me = 'u-pri'; h.db.store.teacher_assignments = [{ school_id: 's1', user_id: 'u-teacher', class_id: 'c3', subject: null }, { school_id: 's1', user_id: 'u-bola', class_id: 'c4', subject: null }];
  h.db.store.lesson_plans = [plan('p1', 'u-teacher', 'c3', 'Mathematics', 'sent', 'Fractions'), plan('p2', 'u-teacher', 'c3', 'English', 'draft', 'Secret draft')]; await openPlans('principal');
  expect(screen.getByText('Mrs Ada')).toBeTruthy(); expect(screen.queryByText(/Secret draft/)).toBeNull(); // drafts are private to the teacher
  const miss = screen.getByText('Mr Bola').closest('tr')!; expect(miss.textContent).toMatch(/Primary 4 · no plan sent/); expect(miss.textContent).toMatch(/Missing/);
  fireEvent.click(screen.getByLabelText('Open Fractions')); expect(screen.getByText(/Learn A/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Comment on Fractions'), { target: { value: 'Add an example' } }); fireEvent.click(screen.getByRole('button', { name: 'Mark seen' }));
  await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('mark_plan_seen', { p_id: 'p1', p_note: 'Add an example' }));
});
it('lesson plans: a teacher with no assigned class is told so and cannot send', async () => { await openPlans('teacher'); expect(screen.getByText(/not assigned to a class yet/)).toBeTruthy(); });
