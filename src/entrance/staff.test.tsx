// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { fakeDb, type Fake } from '../testing/fakeDb';

type R = { data?: unknown; error?: { message: string } | null };
const h = vi.hoisted(() => ({ school: { id: 's1', name: 'Alpha School' }, db: null as unknown as Fake, calls: [] as { n: string; a: Record<string, unknown> }[], handlers: {} as Record<string, (a: Record<string, unknown>) => R>, logins: vi.fn() }));
vi.mock('../lib/supabase', () => ({ supabase: { from: (t: string) => (h.db.client.from as (t: string) => unknown)(t), rpc: (n: string, a: Record<string, unknown>) => { h.calls.push({ n, a }); const r = h.handlers[n]?.(a) ?? { data: null, error: null }; return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }); } } }));
vi.mock('../lib/spreadsheet', () => ({ fileToCsv: async (f: File & { text_: string }) => f.text_ }));
vi.mock('../auth/SchoolContext', () => ({ useSchool: () => ({ school: h.school }) }));
vi.mock('../results/api', () => ({ loadClasses: async () => [{ id: 'c1', name: 'JSS 1', section: 'secondary' }, { id: 'c3', name: 'Primary 3', section: 'primary' }] }));
vi.mock('../people/api', () => ({ makeLogins: (...a: unknown[]) => h.logins(...a) }));
import { EntranceExams } from './EntranceExams';

const ex = (over: Record<string, unknown> = {}) => ({ id: 'x1', kind: 'entrance', school_id: 's1', class_id: null, subject: 'Entrance exam', title: 'JSS 1 Entrance 2027', minutes: 60, shuffle: true, code: 'K7M2QX', state: 'draft', scheduled_for: null, sent_target: null, sent_at: null, class_label: 'JSS 1', pass_mark: 50, instructions: 'Answer every question.', number_prefix: 'AL/ENT/2027', ...over });
const sent = (n: string) => h.calls.filter((c) => c.n === n);
const setup = (tables: Record<string, unknown[]> = {}) => { h.db = fakeDb({ cbt_exams: [ex()], cbt_questions: [], entrance_candidates: [], applications: [], ...tables } as never); };
beforeEach(() => { h.calls.length = 0; h.handlers = { entrance_monitor: () => ({ data: { state: 'draft', code: 'K', seconds_left: null, questions: 0, pupils: [] } }) }; h.logins.mockReset(); localStorage.clear(); setup(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const list = async (role = 'registrar') => { render(<EntranceExams role={role} />); await waitFor(() => screen.getByText('Entrance exams')); };
const openExam = async (role = 'registrar', tab?: string) => { await list(role); fireEvent.click(screen.getByRole('button', { name: 'Open JSS 1 Entrance 2027' })); await waitFor(() => screen.getByRole('tab', { name: 'Candidates' })); if (tab) fireEvent.click(screen.getByRole('tab', { name: tab })); };
const upload = (csv: string) => fireEvent.change(screen.getByLabelText('Upload candidates'), { target: { files: [Object.assign(new File([csv], 'c.csv'), { text_: csv })] } });
const app = (id: string, name: string, over: Record<string, unknown> = {}) => ({ id, school_id: 's1', child_name: name, parent_phone: '2348030000001', class_wanted: 'JSS 1', status: 'new', ...over });

it('the list shows only entrance exams with class, pass mark and a status word; class exams are not here', async () => {
  setup({ cbt_exams: [ex(), ex({ id: 'x2', title: 'Old', state: 'finished', pass_mark: 40 }), { ...ex({ id: 'c1', title: 'Class test' }), kind: 'class' }] }); await list();
  expect(screen.getByText('JSS 1 Entrance 2027').closest('tr')!.textContent).toMatch(/JSS 1.*Not scheduled.*50%.*Draft/); expect(screen.getByText('Old').closest('tr')!.textContent).toMatch(/40%.*Finished/); expect(screen.queryByText('Class test')).toBeNull();
});
it('creating checks every field, suggests a number prefix from the school name, and saves an entrance exam with no class', async () => {
  setup({ cbt_exams: [] }); await list(); fireEvent.click(screen.getByRole('button', { name: 'New entrance exam' })); expect((screen.getByLabelText('Exam number prefix') as HTMLInputElement).value).toMatch(/^A\/ENT\/20\d\d$/);
  const go = () => fireEvent.click(screen.getByRole('button', { name: 'Save and add questions' }));
  go(); expect(screen.getByRole('alert').textContent).toMatch(/Give the exam a name/); fireEvent.change(screen.getByLabelText('Name of the exam'), { target: { value: ' JSS 1 Entrance 2027 ' } });
  go(); expect(screen.getByRole('alert').textContent).toMatch(/class the candidates are applying for/); fireEvent.change(screen.getByLabelText('Class they are applying for'), { target: { value: 'JSS 1' } });
  fireEvent.change(screen.getByLabelText('Minutes allowed'), { target: { value: '2' } }); go(); expect(screen.getByRole('alert').textContent).toMatch(/between 5 and 240/); fireEvent.change(screen.getByLabelText('Minutes allowed'), { target: { value: '60' } });
  fireEvent.change(screen.getByLabelText('Pass mark (%)'), { target: { value: '0' } }); go(); expect(screen.getByRole('alert').textContent).toMatch(/between 1 and 100/); fireEvent.change(screen.getByLabelText('Pass mark (%)'), { target: { value: '55' } });
  fireEvent.change(screen.getByLabelText('Exam number prefix'), { target: { value: 'bad prefix' } }); go(); expect(screen.getByRole('alert').textContent).toMatch(/2 to 30 letters/); expect(h.db.calls.some((c) => c.table === 'cbt_exams' && c.op === 'insert')).toBe(false);
  fireEvent.change(screen.getByLabelText('Exam number prefix'), { target: { value: 'al/ent/2027' } }); go(); await waitFor(() => screen.getByRole('tab', { name: 'Candidates' }));
  const p = h.db.calls.find((c) => c.table === 'cbt_exams' && c.op === 'insert')!.payload as Record<string, unknown>; expect(p).toMatchObject({ kind: 'entrance', subject: 'Entrance exam', title: 'JSS 1 Entrance 2027', class_label: 'JSS 1', minutes: 60, pass_mark: 55, number_prefix: 'AL/ENT/2027', shuffle: true }); expect('class_id' in p).toBe(false);
});
it('settings can be changed until the exam starts, then they are locked', async () => {
  await openExam('registrar', 'Settings'); fireEvent.change(screen.getByLabelText('Pass mark (%)'), { target: { value: '60' } }); fireEvent.click(screen.getByRole('button', { name: 'Save settings' })); await waitFor(() => screen.getByRole('status'));
  expect(h.db.calls.find((c) => c.table === 'cbt_exams' && c.op === 'update')!.payload).toMatchObject({ pass_mark: 60, class_label: 'JSS 1' }); cleanup();
  setup({ cbt_exams: [ex({ state: 'live' })] }); await openExam('registrar', 'Settings'); expect((screen.getByLabelText('Pass mark (%)') as HTMLInputElement).disabled).toBe(true); expect(screen.queryByRole('button', { name: 'Save settings' })).toBeNull();
});

it('picking from applications offers only new or waiting applicants for that class who are not already candidates, and shows PINs once with slips', async () => {
  setup({ applications: [app('a1', 'Amaka Eze'), app('a2', 'Wrong Class', { class_wanted: 'Primary 3' }), app('a3', 'Admitted Kid', { status: 'admitted' }), app('a4', 'Already In'), app('a5', 'Wait Lister', { status: 'waitlist', class_wanted: 'jss 1' })], entrance_candidates: [{ id: 'c9', exam_id: 'x1', exam_no: 'AL/ENT/2027/009', application_id: 'a4', applications: { child_name: 'Already In', parent_phone: '2348030000001' } }] });
  h.handlers.entrance_add_candidates = () => ({ data: { added: [{ id: 'c1', exam_no: 'AL/ENT/2027/010', name: 'Amaka Eze', parent_phone: '2348030000001', pin: '048213' }], skipped: [] } });
  await openExam(); fireEvent.click(screen.getByRole('tab', { name: 'Candidates' })); await waitFor(() => screen.getByRole('button', { name: /Pick from applications \(2 waiting for JSS 1\)/ })); fireEvent.click(screen.getByRole('button', { name: /Pick from applications/ }));
  expect(screen.getByText('Amaka Eze')).toBeTruthy(); expect(screen.getByText('Wait Lister')).toBeTruthy(); expect(screen.queryByText('Wrong Class')).toBeNull(); expect(screen.queryByText('Admitted Kid')).toBeNull();
  fireEvent.click(screen.getByLabelText('Add Amaka Eze')); fireEvent.click(screen.getByRole('button', { name: 'Add 1 as candidates' })); await waitFor(() => screen.getByText('PINs: shown once'));
  expect(sent('entrance_add_candidates')[0].a).toEqual({ p_exam: 'x1', p_rows: [{ application_id: 'a1' }] }); const slips = screen.getByLabelText('Entrance exam slips'); expect(slips.textContent).toMatch(/Amaka Eze.*AL\/ENT\/2027\/010.*048213/);
  fireEvent.click(screen.getByRole('button', { name: /Hide the PINs/ })); expect(screen.queryByText('PINs: shown once')).toBeNull();
});
it('uploading a sheet sends the good rows with 234 phone numbers, lists the bad rows, and shows what the server skipped in plain words', async () => {
  h.handlers.entrance_add_candidates = () => ({ data: { added: [{ id: 'c1', exam_no: 'AL/ENT/2027/001', name: 'Amaka Eze', parent_phone: '2348030000001', pin: '111111' }], skipped: [{ name: 'Bayo Ade', reason: 'already a candidate' }] } });
  await openExam('registrar', 'Candidates'); await waitFor(() => screen.getByLabelText('Upload candidates')); upload('Name,Parent name,Parent phone\nAmaka Eze,Mrs Eze,08030000001\nBayo Ade,Mr Ade,08030000002\n,Mum,08030000003\nBad Phone,Mum,123'); await waitFor(() => screen.getByText('PINs: shown once'));
  expect(sent('entrance_add_candidates')[0].a).toEqual({ p_exam: 'x1', p_rows: [{ name: 'Amaka Eze', parent_name: 'Mrs Eze', parent_phone: '2348030000001' }, { name: 'Bayo Ade', parent_name: 'Mr Ade', parent_phone: '2348030000002' }] });
  const alerts = screen.getByRole('alert').textContent!; expect(alerts).toMatch(/Row 4: the name is missing/); expect(alerts).toMatch(/Row 5: the parent phone number is not valid/); expect(alerts).toMatch(/Bayo Ade is already a candidate/); expect(screen.getByRole('status').textContent).toMatch(/1 candidate added.*PINs are shown below once/);
});
it('a sheet with no readable candidate sends nothing', async () => {
  await openExam('registrar', 'Candidates'); await waitFor(() => screen.getByLabelText('Upload candidates')); upload('Name,Class\nAda,P3'); await waitFor(() => expect(screen.getAllByRole('alert').length).toBeGreaterThan(0));
  expect(screen.getAllByRole('alert').map((x) => x.textContent).join(' ')).toMatch(/needs these columns/); expect(sent('entrance_add_candidates')).toHaveLength(0);
});
it('adding one candidate is checked on the screen first, then sent', async () => {
  h.handlers.entrance_add_candidates = () => ({ data: { added: [{ id: 'c1', exam_no: 'AL/ENT/2027/001', name: 'Chidi Obi', parent_phone: '2348030000005', pin: '222222' }], skipped: [] } });
  await openExam('registrar', 'Candidates'); fireEvent.click(await screen.findByRole('button', { name: 'Add one candidate' })); fireEvent.click(screen.getByRole('button', { name: 'Add candidate' })); expect(screen.getByRole('alert').textContent).toBe('Fill in the details.');
  fireEvent.change(screen.getByLabelText("Parent's phone"), { target: { value: '123' } }); fireEvent.click(screen.getByRole('button', { name: 'Add candidate' })); expect(screen.getByRole('alert').textContent).toBe('The name is missing.');
  fireEvent.change(screen.getByLabelText("Candidate's name"), { target: { value: 'Chidi Obi' } }); fireEvent.change(screen.getByLabelText("Parent's name"), { target: { value: 'Mr Obi' } }); fireEvent.change(screen.getByLabelText("Parent's phone"), { target: { value: '0803 000 0005' } }); fireEvent.change(screen.getByLabelText('Date of birth (optional, day/month/year)'), { target: { value: '04/03/2015' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add candidate' })); await waitFor(() => screen.getByText('PINs: shown once')); expect(sent('entrance_add_candidates')[0].a).toEqual({ p_exam: 'x1', p_rows: [{ name: 'Chidi Obi', parent_name: 'Mr Obi', parent_phone: '2348030000005', date_of_birth: '2015-03-04' }] });
});
it('each candidate shows their state; New PIN shows the new PIN once; Remove is only offered before they sign in, and the server can still refuse', async () => {
  setup({ entrance_candidates: [{ id: 'c1', exam_id: 'x1', exam_no: 'AL/ENT/2027/001', application_id: 'a1', applications: { child_name: 'Amaka Eze', parent_phone: '2348030000001' } }, { id: 'c2', exam_id: 'x1', exam_no: 'AL/ENT/2027/002', application_id: 'a2', applications: { child_name: 'Bayo Ade', parent_phone: '2348030000002' } }] });
  h.handlers.entrance_monitor = () => ({ data: { pupils: [{ id: 'c1', state: 'not_signed_in', answered: 0 }, { id: 'c2', state: 'disconnected', answered: 5 }] } }); h.handlers.entrance_reset_pin = () => ({ data: { exam_no: 'AL/ENT/2027/001', pin: '999000' } }); h.handlers.entrance_remove_candidate = () => ({ error: { message: 'this candidate has already started the exam' } });
  await openExam('registrar', 'Candidates'); await waitFor(() => screen.getByText('Bayo Ade')); expect(screen.getByText('Bayo Ade').closest('tr')!.textContent).toMatch(/Connection lost, answers kept \(5\)/); expect(screen.queryByRole('button', { name: 'Remove Bayo Ade' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'New PIN for Amaka Eze' })); await waitFor(() => screen.getByText('PINs: shown once')); expect(sent('entrance_reset_pin')[0].a).toEqual({ p_candidate: 'c1' }); expect(screen.getByLabelText('Entrance exam slips').textContent).toMatch(/999000/); expect(screen.getByRole('status').textContent).toMatch(/old PIN no longer works/);
  fireEvent.click(screen.getByRole('button', { name: 'Remove Amaka Eze' })); await waitFor(() => expect(screen.getAllByRole('alert').map((x) => x.textContent).join(' ')).toMatch(/already started the exam/));
});
it('once the exam is finished, candidates cannot be added, reset or removed', async () => {
  setup({ cbt_exams: [ex({ state: 'finished' })], entrance_candidates: [{ id: 'c1', exam_id: 'x1', exam_no: 'AL/ENT/2027/001', application_id: 'a1', applications: { child_name: 'Amaka Eze', parent_phone: '2348030000001' } }] });
  await openExam('registrar', 'Candidates'); await waitFor(() => screen.getByText('Amaka Eze')); expect(screen.queryByLabelText('Upload candidates')).toBeNull(); expect(screen.queryByRole('button', { name: 'New PIN for Amaka Eze' })).toBeNull(); expect(screen.queryByRole('button', { name: 'Add one candidate' })).toBeNull();
});

const R = (n: string, pct: number | null, over: Record<string, unknown> = {}) => ({ candidate_id: 'c-' + n, application_id: 'app-' + n, name: n, exam_no: 'AL/ENT/2027/' + n.length, parent_name: 'Parent ' + n, parent_phone: '2348030000001', app_status: 'new', student_id: null, score: pct, max: pct === null ? null : 100, pct, late: false, auto: false, sat: pct !== null, ...over });
const finished = (rows: unknown[]) => { setup({ cbt_exams: [ex({ state: 'finished' })] }); h.handlers.entrance_results = () => ({ data: { pass_mark: 50, class_label: 'JSS 1', title: 'JSS 1 Entrance 2027', rows, questions: [] } }); };
it('results: not shown before the exam is finished', async () => { await openExam('registrar', 'Results'); expect(screen.getByText(/Results appear when the exam is finished/)).toBeTruthy(); });
it('results: summary, positions with a tie, words for each result, and who sat late or was handed in', async () => {
  finished([R('Chidi', 91), R('Amaka', 74, { late: true }), R('Bayo', 74, { auto: true }), R('Zainab', 40), R('Dayo', null)]); await openExam('registrar', 'Results'); await waitFor(() => screen.getByText('Ranked results'));
  expect(screen.getByText('Sat the exam').parentElement!.textContent).toMatch(/4/); expect(screen.getByText('Average').parentElement!.textContent).toMatch(/70%/); expect(screen.getByText(/Passed \(pass mark 50%\)/).parentElement!.textContent).toMatch(/3/); expect(screen.getByText('Highest').parentElement!.textContent).toMatch(/91%/);
  const row = (n: string) => screen.getAllByText(n)[0].closest('tr')!.textContent!; expect(row('Chidi')).toMatch(/^1Chidi.*91%Passed/); expect(row('Amaka')).toMatch(/^2Amaka.*74%Passed/); expect(row('Bayo')).toMatch(/^2Bayo.*74%Passed/); expect(row('Zainab')).toMatch(/^4Zainab.*40%Below the pass mark/); expect(row('Dayo')).toMatch(/^-Dayo.*-Did not sit/);
  expect(row('Amaka')).toMatch(/Sent late/); expect(row('Bayo')).toMatch(/Handed in when the exam was finished/);
});
it('results: the principal can see everything but not decide; the registrar can', async () => {
  finished([R('Chidi', 91)]); await openExam('principal', 'Results'); await waitFor(() => screen.getByText('Ranked results')); expect(screen.queryByLabelText('Decision for Chidi')).toBeNull(); expect(screen.getByText(/proprietor and the registrar decide/)).toBeTruthy(); cleanup();
  finished([R('Chidi', 91)]); await openExam('registrar', 'Results'); await waitFor(() => screen.getByLabelText('Decision for Chidi'));
});
it('results: Waitlist and Decline are saved at once; Admit only marks; Mark everyone who passed skips those already decided', async () => {
  finished([R('Chidi', 91), R('Amaka', 74, { app_status: 'declined' }), R('Zainab', 40), R('Ebuka', 60, { app_status: 'waitlist' })]); await openExam('registrar', 'Results'); await waitFor(() => screen.getByLabelText('Decision for Chidi'));
  fireEvent.change(screen.getByLabelText('Decision for Zainab'), { target: { value: 'waitlist' } }); await waitFor(() => expect(sent('decide_application')).toHaveLength(1)); expect(sent('decide_application')[0].a).toEqual({ p_id: 'app-Zainab', p_status: 'waitlist', p_note: null });
  fireEvent.change(screen.getByLabelText('Decision for Chidi'), { target: { value: 'admit' } }); expect(sent('decide_application')).toHaveLength(1); expect(screen.getByRole('heading', { name: 'Admit 1 candidate' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Mark everyone who passed to admit' })); expect(screen.getByRole('heading', { name: 'Admit 2 candidates' })).toBeTruthy(); // Chidi and Ebuka (waitlist can still be admitted); Amaka was declined
});
it('results: admitting needs a class and a first number, shows the numbers first, sends nothing until confirmed, then admits in order and reports a number already used', async () => {
  finished([R('Chidi', 91), R('Amaka', 74)]); h.handlers.admit_application = (a) => (a.p_admission_no === 'GF/2027/102' ? { error: { message: 'that admission number is already used' } } : { data: 'stu-1' }); h.logins.mockResolvedValue({ creds: [], error: null });
  await openExam('registrar', 'Results'); await waitFor(() => screen.getByLabelText('Decision for Chidi')); fireEvent.click(screen.getByRole('button', { name: 'Mark everyone who passed to admit' })); fireEvent.click(screen.getByLabelText(/Create the parents' logins/));
  fireEvent.click(screen.getByRole('button', { name: 'Review and admit' })); expect(screen.getByRole('alert').textContent).toBe('Choose the class.'); fireEvent.change(screen.getByLabelText('Into class'), { target: { value: 'c1' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review and admit' })); expect(screen.getByRole('alert').textContent).toMatch(/must end with a number/); fireEvent.change(screen.getByLabelText('First admission number'), { target: { value: 'GF/2027/101' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review and admit' })); expect(screen.getByText('GF/2027/101')).toBeTruthy(); expect(screen.getByText('GF/2027/102')).toBeTruthy(); expect(sent('admit_application')).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Confirm and admit 2' })); await waitFor(() => screen.getByRole('status'));
  expect(sent('admit_application').map((c) => c.a)).toEqual([{ p_id: 'app-Chidi', p_class: 'c1', p_admission_no: 'GF/2027/101' }, { p_id: 'app-Amaka', p_class: 'c1', p_admission_no: 'GF/2027/102' }]); expect(screen.getByRole('status').textContent).toMatch(/1 admitted into JSS 1.*Not admitted: Amaka \(GF\/2027\/102 is already used\)/);
});
it('results: with "Create the parents\' logins" ticked, parents with no login get one and the credentials are shown; parents who already have one are told so', async () => {
  finished([R('Chidi', 91), R('Amaka', 74)]); h.handlers.admit_application = (a) => ({ data: a.p_id === 'app-Chidi' ? 'stu-c' : 'stu-a' });
  setup({ cbt_exams: [ex({ state: 'finished' })], student_parents: [{ student_id: 'stu-c', parent_id: 'par-1', parents: { id: 'par-1', user_id: null } }, { student_id: 'stu-a', parent_id: 'par-2', parents: { id: 'par-2', user_id: 'u-9' } }] });
  h.logins.mockResolvedValue({ creds: [{ name: 'Mr Chidi Parent', login: '2348030000001', password: 'K7M2QX9P' }], error: null });
  await openExam('registrar', 'Results'); await waitFor(() => screen.getByLabelText('Decision for Chidi')); fireEvent.click(screen.getByRole('button', { name: 'Mark everyone who passed to admit' })); fireEvent.change(screen.getByLabelText('Into class'), { target: { value: 'c1' } }); fireEvent.change(screen.getByLabelText('First admission number'), { target: { value: 'GF/2027/101' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review and admit' })); fireEvent.click(screen.getByRole('button', { name: 'Confirm and admit 2' })); await waitFor(() => screen.getByRole('status'));
  expect(h.logins).toHaveBeenCalledWith('create', 'parent', 's1', ['par-1']); expect(screen.getByRole('status').textContent).toMatch(/2 admitted.*1 parent already has a login.*cannot be shown again/); expect(screen.getByText('Parent logins, shown once')).toBeTruthy();
});
it('results: parent messages are filled in per candidate, WhatsApp links carry the number and text, edited wording is kept, and letters print', async () => {
  finished([R('Chidi', 91), R('Zainab', 40), R('Dayo', null)]); const print = vi.spyOn(window, 'print').mockImplementation(() => {});
  await openExam('registrar', 'Results'); await waitFor(() => screen.getByLabelText('For those who passed'));
  const href = (n: string) => decodeURIComponent((screen.getByLabelText(`WhatsApp ${n}'s parent`) as HTMLAnchorElement).href); expect(href('Chidi')).toMatch(/wa\.me\/2348030000001\?text=Dear parent, Chidi sat the JSS 1 Entrance 2027 at Alpha School and scored 91%\. Congratulations/); expect(href('Zainab')).toMatch(/scored 40%\. Unfortunately this is below our pass mark/); expect(href('Dayo')).toMatch(/Dayo did not sit/);
  fireEvent.change(screen.getByLabelText('For those who passed'), { target: { value: 'Well done {child}! {score}%' } }); expect(href('Chidi')).toMatch(/text=Well done Chidi! 91%$/); expect(JSON.parse(localStorage.getItem('gradeva-entrance-msg:s1')!).pass).toBe('Well done {child}! {score}%');
  fireEvent.click(screen.getByRole('button', { name: 'Print result letters' })); await waitFor(() => expect(print).toHaveBeenCalledTimes(1)); await waitFor(() => expect(screen.queryByLabelText('Result letters')).toBeNull());
});
