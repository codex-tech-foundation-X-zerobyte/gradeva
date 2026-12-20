// Sample data for the local mock backend: "Greenfield Nursery and Primary School", Enugu.
// Deterministic (seeded random) so screenshots are repeatable. Not used by tests or production.
let seed = 20261209;
const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const pick = (a) => a[Math.floor(rnd() * a.length)];
const uid = (p, n) => `${p}-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const SCHOOL_ID = uid('5c00', 1);
export const USERS = {
  owner: uid('a000', 1), principal: uid('a000', 2), bursar: uid('a000', 3), registrar: uid('a000', 4),
  teacher: uid('a000', 5), parent: uid('a000', 6), student: uid('a000', 7), super: uid('a000', 9),
};
const FIRST = ['Chinedu', 'Adaeze', 'Tunde', 'Ngozi', 'Emeka', 'Folake', 'Ibrahim', 'Aisha', 'Obinna', 'Chiamaka', 'Segun', 'Zainab', 'Kelechi', 'Amara', 'Uche', 'Bisi', 'Danjuma', 'Hauwa', 'Somto', 'Ifeoma', 'Tobi', 'Halima', 'Ikenna', 'Yetunde', 'Musa', 'Nneka', 'Damilola', 'Chidera', 'Jide', 'Fatima', 'Kosi', 'Oluwaseun', 'Ebube', 'Ayomide', 'Chisom', 'Mariam'];
const LAST = ['Okafor', 'Adeyemi', 'Bello', 'Nwosu', 'Eze', 'Balogun', 'Abubakar', 'Okonkwo', 'Ogunleye', 'Udeh', 'Ibrahim', 'Olawale', 'Nnamdi', 'Danladi', 'Agu', 'Mohammed', 'Onuoha', 'Adebayo', 'Chukwu', 'Ugwu'];

const classDefs = [['Nursery 1', 'Nursery'], ['Nursery 2', 'Nursery'], ['Primary 1', 'Primary'], ['Primary 2', 'Primary'], ['Primary 3', 'Primary'], ['Primary 4', 'Primary'], ['Primary 5', 'Primary'], ['Primary 6', 'Primary']];
const classes = classDefs.map(([name, section], i) => ({ id: uid('c1a5', i + 1), school_id: SCHOOL_ID, name, section }));

const students = []; const parents = []; const student_parents = [];
const sizes = [7, 8, 10, 10, 9, 10, 9, 9];
let n = 0;
classes.forEach((c, ci) => {
  for (let k = 0; k < sizes[ci]; k++) {
    n++;
    const last = pick(LAST); const first = pick(FIRST);
    const sid = uid('57d0', n); const pid = uid('9a2e', n);
    const status = n === 31 ? 'graduated' : n === 44 ? 'withdrawn' : 'active';
    students.push({ id: sid, school_id: SCHOOL_ID, admission_no: `GFN/2026/${String(n).padStart(3, '0')}`, full_name: `${first} ${last}`, class_id: c.id, user_id: n === 1 ? USERS.student : null, status, date_of_birth: `20${String(14 - ci % 7).padStart(2, '0')}-0${1 + (n % 9)}-1${n % 9}` });
    parents.push({ id: pid, school_id: SCHOOL_ID, user_id: n === 1 ? USERS.parent : null, full_name: `${pick(['Mr', 'Mrs', 'Mrs', 'Dr', 'Mr'])} ${pick(FIRST)} ${last}`, phone: `080${3 + (n % 5)}${String(1000000 + Math.floor(rnd() * 8999999))}` });
    student_parents.push({ school_id: SCHOOL_ID, student_id: sid, parent_id: pid });
  }
});

// the demo parent also has a second child in another class
student_parents.push({ school_id: SCHOOL_ID, student_id: students[11].id, parent_id: parents[0].id });
const SESSION = '2026/2027'; const TERM = 1;
const fee_items = [];
for (const section of ['Nursery', 'Primary']) {
  const base = section === 'Nursery' ? 1 : 1.35;
  [['Tuition', 58000], ['Books and stationery', 14500], ['Uniform', 12000], ['Lesson and extra care', 9000], ['PTA and development levy', 5000]].forEach(([name, amt], i) => {
    fee_items.push({ id: uid('fee0', fee_items.length + 1), school_id: SCHOOL_ID, name, section, amount: Math.round((amt * base) / 500) * 500, session: SESSION, term: TERM, required: i !== 2 });
  });
}
const dueFor = (s) => { const sec = classes.find((c) => c.id === s.class_id).section; return fee_items.filter((f) => f.section === sec).reduce((a, f) => a + f.amount, 0); };
const payments = []; const methods = ['transfer', 'cash', 'pos', 'transfer', 'paystack'];
students.forEach((s, i) => {
  const due = dueFor(s); const share = [1, 1, 0.8, 0.55, 0.4, 0.25, 0, 0.7, 1, 0.5][i % 10];
  if (share === 0) return;
  const parts = share === 1 ? 1 : 2; let left = Math.round((due * share) / 500) * 500;
  for (let p = 0; p < parts; p++) {
    const amount = p === parts - 1 ? left : Math.round(left / 2 / 500) * 500; left -= amount; if (amount <= 0) continue;
    const awaiting = i % 13 === 0 && p === parts - 1;
    payments.push({ id: uid('9a70', payments.length + 1), school_id: SCHOOL_ID, student_id: s.id, amount, method: pick(methods), status: awaiting ? 'awaiting' : 'confirmed', proof_path: awaiting ? 'proof.jpg' : null, confirmed_by: awaiting ? null : USERS.bursar, created_by: USERS.bursar, created_at: new Date(Date.UTC(2026, 8, 14 + ((i + p * 5) % 40), 9 + (i % 7))).toISOString(), session: SESSION, term: TERM, reference: `RC-${1000 + payments.length}`, refunded_at: null, refunded_amount: 0 });
  }
});

const today = new Date().toISOString().slice(0, 10);
const attendance = students.filter((s) => s.status === 'active').map((s, i) => ({ id: uid('a77e', i + 1), school_id: SCHOOL_ID, student_id: s.id, class_id: s.class_id, day: today, status: i % 17 === 0 ? 'absent' : i % 11 === 0 ? 'late' : 'present' }));

const members = [
  ['owner', 'Mrs Ngozi Okafor'], ['principal', 'Mr Emeka Nwosu'], ['bursar', 'Mrs Folake Balogun'], ['registrar', 'Miss Amara Eze'],
  ['teacher', 'Mr Tunde Adeyemi'], ['teacher', 'Mrs Chiamaka Agu'], ['teacher', 'Miss Kelechi Udeh'],
].map(([role, full_name], i) => ({ id: uid('3e3b', i + 1), school_id: SCHOOL_ID, user_id: USERS[role] && i < 5 ? USERS[role] : uid('a000', 20 + i), role, active: true, full_name }));

const audit = ['Payment confirmed', 'Scores approved: Primary 4 Mathematics', 'Student added', 'Results released: Primary 6', 'Fee structure changed', 'Staff invited: teacher', 'Invoices issued'];
const audit_log = audit.map((action, i) => ({ id: i + 1, school_id: SCHOOL_ID, actor: USERS.owner, action, detail: {}, created_at: new Date(Date.now() - (i * 5 + 1) * 3600 * 1000 * (i + 1)).toISOString() }));

const subjectsList = ['Mathematics', 'English Language', 'Basic Science', 'Social Studies', 'Civic Education', 'Computer Studies', 'Agricultural Science', 'Christian Religious Studies'];
const scores = [];
students.filter((s) => s.status === 'active' && classes.find((c) => c.id === s.class_id).name === 'Primary 4').forEach((s) => subjectsList.slice(0, 5).forEach((subject) => scores.push({ id: uid('5c0e', scores.length + 1), school_id: SCHOOL_ID, student_id: s.id, class_id: s.class_id, subject, session: SESSION, term: TERM, ca: 20 + Math.floor(rnd() * 19), exam: 25 + Math.floor(rnd() * 34), status: 'approved', released: false, change_reason: null, review_note: null })));

// ---- Scenarios (development only): MOCK_SCENARIO=stress | empty ------------------------------------------------------------------
// stress: a class of 320, very long real-world names and an unbroken long email, to see what breaks. empty: a school set up but with nothing entered yet.
const SCENARIO = process.env.MOCK_SCENARIO || '';
const LONG_PUPILS = ['Chukwuemeka Oluwaseun Adebayo-Nwachukwu Okonkwo-Ibrahim', 'Oluwadamilare Ifeanyichukwu Muhammad-Abdulsalam', 'Maryam Ngozichukwu Anyanwu-Obiora-Eze Junior', 'Ik'];
const LONG_PARENTS = ['Barrister Dr (Mrs) Ifeoma Chinwendu Nwachukwu-Okeke-Obiora', 'Alhaji Engr. Muhammadu Bashir Abdulrahman-Tanko Jnr', 'Chief (Mrs) Oluwafunmilayo Adebisi Ogunbanjo-Williams'];
if (SCENARIO === 'stress') {
  const p4 = classes.find((c) => c.name === 'Primary 4'); const sec = 'Primary';
  students[0].full_name = LONG_PUPILS[0]; parents[0].full_name = LONG_PARENTS[0];  // the child and parent the parent and pupil logins see
  const startN = students.length;
  for (let k = 0; k < 320; k++) {
    const i = startN + k + 1; const sid = uid('57d0', i); const pid = uid('9a2e', i);
    const long = k < LONG_PUPILS.length; const first = pick(FIRST); const last = pick(LAST);
    students.push({ id: sid, school_id: SCHOOL_ID, admission_no: long ? `GFN/2026/ANNEX/EXTENDED/${String(i).padStart(5, '0')}` : `GFN/2026/${String(i).padStart(3, '0')}`, full_name: long ? LONG_PUPILS[k] : `${first} ${last}`, class_id: p4.id, user_id: null, status: 'active', date_of_birth: '2017-05-1' + (k % 9) });
    parents.push({ id: pid, school_id: SCHOOL_ID, user_id: null, full_name: k < LONG_PARENTS.length ? LONG_PARENTS[k] : `Mrs ${pick(FIRST)} ${last}`, phone: `0803${String(1000000 + k * 37).slice(0, 7)}`, email: k === 0 ? 'chukwuemekaoluwaseunadebayonwachukwuokonkwoibrahim.parentaccount@extremelylongdomainnameforthepurposeoftesting.example.com' : null });
    student_parents.push({ school_id: SCHOOL_ID, student_id: sid, parent_id: pid });
  }
  fee_items.push({ id: uid('fee0', fee_items.length + 1), school_id: SCHOOL_ID, name: 'Computer and ICT laboratory practical and examination levy (per term, compulsory for Primary 4 to 6)', section: sec, amount: 7500, session: SESSION, term: TERM, required: true });
  students.slice(startN).forEach((s, i) => {
    const due = dueFor(s); const share = [1, 1, 0.8, 0.55, 0.4, 0.25, 0, 0.7, 1, 0.5][i % 10]; if (share === 0) return;
    payments.push({ id: uid('9a70', payments.length + 1), school_id: SCHOOL_ID, student_id: s.id, amount: Math.round((due * share) / 500) * 500, method: pick(methods), status: 'confirmed', proof_path: null, confirmed_at: new Date().toISOString(), created_at: new Date(Date.now() - (i % 40) * 86400000).toISOString(), session: SESSION, term: TERM, reference: `R${i}`, note: null });
    attendance.push({ id: uid('a77e', attendance.length + 1), school_id: SCHOOL_ID, student_id: s.id, class_id: s.class_id, day: today, status: i % 17 === 0 ? 'absent' : 'present' });
    subjectsList.slice(0, 5).forEach((subject) => scores.push({ id: uid('5c0e', scores.length + 1), school_id: SCHOOL_ID, student_id: s.id, class_id: s.class_id, subject, session: SESSION, term: TERM, ca: Math.floor(rnd() * 31), exam: Math.floor(rnd() * 71), status: 'approved', released: false }));
  });
}

const PM = { transfer: { enabled: true, accounts: [{ bank: 'GTBank', name: 'Greenfield Nursery and Primary School', number: '0123456789' }] }, cash: { enabled: true }, pos: { enabled: true }, online: { enabled: false } };
const school = { id: SCHOOL_ID, slug: 'greenfield', name: 'Greenfield Nursery and Primary School', type: 'primary', state: 'Enugu', owner_id: USERS.owner, plan_id: uid('91a0', 2), status: 'active', approved_at: '2026-08-01T10:00:00Z', setup_completed_at: '2026-08-03T10:00:00Z', trial_ends_at: null, brand_primary: '#1B3FA6', brand_accent: '#F2B705', logo_url: null, created_at: '2026-07-30T10:00:00Z', setup_step: 3, hold_results_for_fees: false, report_template: 'classic', is_demo: false, admissions_open: true, current_session: SESSION, current_term: TERM, motto: 'Knowledge and character', payment_methods: PM,
  grading: { ca: 40, exam: 60, pass: 40, bands: [{ grade: 'A', min: 70, remark: 'Excellent' }, { grade: 'B', min: 60, remark: 'Very good' }, { grade: 'C', min: 50, remark: 'Good' }, { grade: 'D', min: 45, remark: 'Fair' }, { grade: 'E', min: 40, remark: 'Pass' }, { grade: 'F', min: 0, remark: 'Fail' }] } };  // same as the schools.grading column default
if (SCENARIO === 'stress') school.name = "Saint Bartholomew's Catholic Nursery and Primary School, Abakaliki Road Annex (Enugu)";

const plans = [['Starter', 100, 45000, 120000], ['Growing', 300, 95000, 260000], ['Established', 700, 180000, 480000]].map(([name, student_limit, price_term, price_year], i) => ({ id: uid('91a0', i + 1), name, student_limit, price_term, price_year, active: true, sort: i + 1 }));

const adminSchools = [
  ['Greenfield Nursery and Primary School', 'active', 72, 'Enugu'], ['Royal Seed Academy', 'trial', 41, 'Awka'], ['Hillcrest Kiddies College', 'trial', 118, 'Nsukka'],
  ['Mount Zion Comprehensive', 'waiting', 0, 'Onitsha'], ['Bright Stars Montessori', 'active', 156, 'Abuja'], ['Faith Haven Schools', 'ended', 23, 'Lagos'], ['St Anne\'s Model School', 'active', 204, 'Enugu'],
].map(([name, status, student_count, state], i) => ({ id: uid('5c00', 10 + i), slug: name.toLowerCase().replace(/[^a-z]+/g, '').slice(0, 14), name, status, state, student_count, plan_name: 'Growing', plan_id: uid('91a0', 2), created_at: new Date(Date.UTC(2026, 6 + (i % 5), 3 + i * 3)).toISOString(), trial_ends_at: status === 'trial' ? new Date(Date.now() + (i === 1 ? 5 : 19) * 86400000).toISOString() : null, owner_name: pick(FIRST) + ' ' + pick(LAST), owner_email: 'owner@school.ng', owner_phone: '08031234567', approved_at: status === 'waiting' ? null : '2026-08-01T10:00:00Z' }));

export const DB = {
  schools: [school], classes, students, parents, student_parents, fee_items, payments, attendance, members, audit_log, scores, plans,
  subjects: subjectsList.map((name, i) => ({ id: uid('5b7e', i + 1), school_id: SCHOOL_ID, section: 'Primary', name, compulsory: i < 4 })),
  teacher_assignments: [['Primary 4', 'Mathematics'], ['Primary 4', 'English Language'], ['Primary 5', 'Basic Science']].map(([cn, subject], i) => ({ id: uid('7e4c', i + 1), school_id: SCHOOL_ID, user_id: USERS.teacher, class_id: classes.find((c) => c.name === cn).id, subject })),
  platform_admins: [{ user_id: USERS.super, role: 'super' }],
  school_modules: [], notifications: [], notices: [
    { id: uid('7071', 1), school_id: SCHOOL_ID, title: 'Mid-term break', body: 'School closes on Thursday 30 October and resumes on Monday 3 November.', created_by: USERS.registrar, created_at: new Date(Date.now() - 2 * 86400000).toISOString(), class_id: null },
    { id: uid('7071', 2), school_id: SCHOOL_ID, title: 'Inter-house sports', body: 'Please send your child in house colours on Friday.', created_by: USERS.principal, created_at: new Date(Date.now() - 6 * 86400000).toISOString(), class_id: null },
  ],
  platform_settings: [{ key: 'trial_days', value: '30' }, { key: 'paystack_commission_percent', value: '1.5' }, { key: 'ai_enabled', value: 'false' }, { key: 'ai_price_per_1k_tokens', value: '' }],
  applications: [['Somto Okonkwo', 'Primary 1', 'new'], ['Zainab Bello', 'Nursery 2', 'new'], ['Ikenna Agu', 'Primary 3', 'waitlist']].map(([child_name, class_wanted, status], i) => ({ id: uid('a991', i + 1), school_id: SCHOOL_ID, child_name, date_of_birth: '2019-05-12', class_wanted, parent_name: 'Mrs ' + pick(LAST), parent_phone: '08033445566', note: '', status, decision_note: null, decided_by: null, decided_at: null, student_id: null, created_at: new Date(Date.now() - (i + 1) * 86400000).toISOString() })),
  timetable_periods: [[1, 'Period 1', '08:00', '08:45', false], [2, 'Period 2', '08:45', '09:30', false], [3, 'Period 3', '09:30', '10:15', false], [4, 'Break', '10:15', '10:45', true], [5, 'Period 4', '10:45', '11:30', false], [6, 'Period 5', '11:30', '12:15', false]]
    .map(([period, label, starts, ends, is_break]) => ({ school_id: SCHOOL_ID, period, label, starts, ends, is_break })),
  timetable_slots: [1, 2, 3, 4, 5].flatMap((day, d) => [1, 2, 3, 5, 6].map((period, k) => ({ id: uid('7757', d * 10 + k + 1), school_id: SCHOOL_ID, class_id: classes[5].id, day, period, subject: subjectsList[(d + k) % 5], teacher_id: USERS.teacher }))), homework: [], homework_done: [], tickets: [], ticket_messages: [], packs: [], pack_requests: [], announcements: [], billing_payments: [], payout_accounts: [], message_log: [],
  fee_adjustments: [], instalments: [], invoice_snapshots: [], report_comments: [], report_ratings: [], staff_leave: [], lesson_plans: [], staff_attendance: [], cbt_exams: [], cbt_questions: [], pupil_documents: [], entrance_candidates: [],
};

if (SCENARIO === 'empty') {
  for (const k of ['students', 'parents', 'student_parents', 'payments', 'attendance', 'scores', 'fee_items', 'notices', 'applications', 'audit_log', 'timetable_slots', 'homework', 'instalments', 'invoice_snapshots', 'fee_adjustments', 'teacher_assignments']) if (Array.isArray(DB[k])) DB[k].length = 0;
}

export const RPC = {
  get_school_public: (a) => (a.p_slug === 'greenfield' ? [{ id: school.id, name: school.name, slug: school.slug, logo_url: null, brand_primary: school.brand_primary, brand_accent: school.brand_accent, status: school.status, is_demo: false, admissions_open: true }] : []),
  get_payment_info: () => ({ name: school.name, current_session: SESSION, current_term: TERM, payment_methods: PM }),
  admin_schools: () => adminSchools,
  search_schools: () => [{ name: school.name, slug: school.slug, state: 'Enugu' }],
  slug_available: () => true,
  get_apply_info: (a) => (a.p_slug === 'greenfield' ? [{ name: school.name, admissions_open: true, classes: classes.map((c) => c.name) }] : []),  // the public admission form
  // the same answer as the database function: counts per class and the pupils absent 3 or more days, over the last p_days
  attendance_overview: (a) => {
    const since = new Date(Date.now() - (a.p_days ?? 30) * 86400000).toISOString().slice(0, 10);
    const marks = attendance.filter((m) => m.school_id === a.p_school && m.day >= since);
    const per = new Map(); marks.forEach((m) => { const c = per.get(m.class_id) ?? { class_id: m.class_id, present: 0, late: 0, absent: 0 }; c[m.status]++; per.set(m.class_id, c); });
    const days = new Map(); marks.filter((m) => m.status === 'absent').forEach((m) => days.set(m.student_id, (days.get(m.student_id) ?? 0) + 1));
    const often = [...days].map(([id, n]) => ({ s: students.find((x) => x.id === id), n })).filter((x) => x.s && x.s.status === 'active' && x.n >= 3)
      .map((x) => ({ student_id: x.s.id, full_name: x.s.full_name, class_id: x.s.class_id, days: x.n })).sort((p, q) => q.days - p.days || p.full_name.localeCompare(q.full_name));
    return { classes: [...per.values()], often };
  },
  storage_status: () => [{ used: 318767104, allowance: 2147483648, proofs: 90000000, documents: 150000000, photos: 78767104 }],  // the column names of the real storage_status()
  platform_team: () => [{ user_id: USERS.super, email: 'samuel@gradeva.app', role: 'super' }],
  released_terms: () => [{ session: SESSION, term: TERM }],
  subaccounts_open: () => false,
  ai_status: () => ({ enabled: false }),
};
export { adminSchools };
