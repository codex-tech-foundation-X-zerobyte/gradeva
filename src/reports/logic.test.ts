import { describe, expect, it } from 'vitest';
import { applicationsReport, attendanceByClass, balancesByClass, collectionReport, debtors, leftPupils, promotionList, pupilList, scoresMissing, staffList } from './logic';
import type { StudentRowData } from '../people/logic';

const s = (id: string, name: string, cls: string | null, status: StudentRowData['status'] = 'active'): StudentRowData => ({ id, admission_no: `A-${id}`, full_name: name, class_id: cls, user_id: null, status, classes: cls ? { name: cls } : null, student_parents: [{ parents: { id: 'p' + id, full_name: 'P', phone: '2348030000001', user_id: null } }] });
const kids = [s('1', 'Zara', 'Primary 3'), s('2', 'Amaka', 'Primary 3'), s('3', 'Bayo', 'Primary 4'), s('4', 'Old Pupil', null, 'graduated'), s('5', 'Gone Kid', null, 'withdrawn')];

describe('pupil lists', () => {
  it('lists only pupils in school, by class then name, and counts them', () => {
    const r = pupilList(kids);
    expect(r.rows.map((x) => x[3])).toEqual(['Amaka', 'Zara', 'Bayo']); expect(r.foot?.[3]).toBe(3);
  });
  it('filters to one class', () => { expect(pupilList(kids, 'Primary 4').rows).toHaveLength(1); });
  it('lists pupils who left with their status, never in the main list', () => {
    const r = leftPupils(kids); expect(r.rows.map((x) => [x[2], x[3]])).toEqual([['Gone Kid', 'Withdrawn'], ['Old Pupil', 'Graduated']]);
    expect(pupilList(kids).rows.some((x) => x[3] === 'Old Pupil')).toBe(false);
  });
});

describe('money reports', () => {
  const k = [{ id: '1', full_name: 'Zara', class_name: 'Primary 3', parents: [{ phone: '2348030000001' }] }, { id: '3', full_name: 'Bayo', class_name: 'Primary 4', parents: [] }, { id: '4', full_name: 'Left', class_name: null, parents: [] }];
  const rows = [{ id: '1', due: 50000, paid: 20000, balance: 30000 }, { id: '3', due: 50000, paid: 50000, balance: 0 }, { id: '4', due: 50000, paid: 0, balance: 50000 }];
  it('debtors: biggest first, includes pupils who left, formats naira, totals', () => {
    const r = debtors(k, rows); expect(r.rows.map((x) => x[1])).toEqual(['Left', 'Zara']); expect(r.foot?.[3]).toBe('₦80,000'); expect(r.rows[0][4]).toBe('No phone');
  });
  it('debtors can be limited to a class', () => { expect(debtors(k, rows, 'Primary 3').rows.map((x) => x[1])).toEqual(['Zara']); });
  it('balances by class add up to the whole school', () => {
    const r = balancesByClass(k, rows); expect(r.rows.find((x) => x[0] === 'Primary 3')?.slice(2)).toEqual(['₦50,000', '₦20,000', '₦30,000']);
    expect(r.foot).toEqual(['Whole school', 3, '₦150,000', '₦70,000', '₦80,000']);
  });
  it('daily collection counts only confirmed payments of that Lagos day', () => {
    const pays = [{ amount: 1000, status: 'confirmed', method: 'cash', created_at: '2026-12-03T10:00:00Z', receipt_no: 7, student_id: '1' }, { amount: 5000, status: 'awaiting', method: 'cash', created_at: '2026-12-03T10:00:00Z', receipt_no: null, student_id: '1' }, { amount: 9000, status: 'confirmed', method: 'cash', created_at: '2026-12-02T10:00:00Z', receipt_no: 6, student_id: '1' }];
    const r = collectionReport(pays, '2026-12-03', () => 'Zara', (m) => m); expect(r.rows).toHaveLength(1); expect(r.foot?.[3]).toBe('₦1,000'); expect(r.rows[0][0]).toBe('R-0007');
  });
});

describe('other reports', () => {
  it('staff list keeps disabled staff and shows them as disabled', () => {
    const r = staffList([{ full_name: 'Zed', role: 'teacher', active: false }, { full_name: null, role: 'bursar', active: true }], (x) => x.toUpperCase());
    expect(r.rows.map((x) => [x[1], x[3]])).toEqual([['Unnamed', 'Active'], ['Zed', 'Disabled']]);
  });
  it('admissions waiting shows only new and waiting-list applications, oldest first', () => {
    const a = (n: string, status: string, at: string) => ({ child_name: n, class_wanted: 'P1', parent_name: 'X', parent_phone: '2348000000000', status, created_at: at });
    expect(applicationsReport([a('B', 'new', '2026-12-02'), a('A', 'waitlist', '2026-12-01'), a('C', 'admitted', '2026-11-01')]).rows.map((x) => x[1])).toEqual(['A', 'B']);
  });
  it('attendance: late counts as attended, per class and whole school', () => {
    const m = [{ class_id: 'c1', status: 'present' as const }, { class_id: 'c1', status: 'late' as const }, { class_id: 'c1', status: 'absent' as const }, { class_id: 'c1', status: 'absent' as const }, { class_id: 'c2', status: 'present' as const }];
    const r = attendanceByClass(m, (id) => (id === 'c1' ? 'Primary 1' : 'Primary 2'), '2026-12-01', '2026-12-03');
    expect(r.rows[0]).toEqual(['Primary 1', 1, 1, 2, '50%']); expect(r.foot?.[4]).toBe('60%');
  });
  it('attendance with no marks has no whole-school line', () => { expect(attendanceByClass([], () => '', 'a', 'b').foot).toBeUndefined(); });
});

describe('promotion list', () => {
  const rule = { passMark: 50, mustPass: ['English', 'Maths'] };
  const sc = (id: string, subject: string, total: number) => ({ student_id: id, subject, ca: Math.floor(total / 3), exam: total - Math.floor(total / 3) });
  const pupils = [s('1', 'Zara', 'Primary 3'), s('2', 'Amaka', 'Primary 3'), s('3', 'Bayo', 'Primary 4'), s('4', 'Closecall', 'Primary 3'), s('5', 'Nosc', 'Primary 3'), s('6', 'Gone', 'Primary 3', 'withdrawn')];
  const scores = [sc('1', 'English', 70), sc('1', 'Mathematics', 60), sc('2', 'English', 40), sc('2', 'Maths', 55), sc('3', 'English', 80), sc('3', 'Maths', 30),
    sc('4', 'English', 48), sc('4', 'Maths', 49), sc('6', 'English', 90), sc('6', 'Maths', 90)];
  it('uses the Promotion page rule: promote, repeat (Bayo passes on average but fails maths), or leave a close call (up to 3 under the pass mark) to the principal', () => {
    const r = promotionList(pupils, scores, rule);
    expect(r.rows.map((x) => [x[2], x[3], x[4]])).toEqual([['Amaka', 47.5, 'Principal decides'], ['Closecall', 48.5, 'Principal decides'], ['Nosc', 0, 'Principal decides'], ['Zara', 65, 'Promote'], ['Bayo', 55, 'Repeat']]);
  });
  it('a pupil who passes on average but fails a must-pass subject repeats (Bayo: maths 30)', () => { expect(promotionList(pupils, scores, rule, 'Primary 4').rows[0][4]).toBe('Repeat'); expect(promotionList(pupils, scores, { passMark: 50, mustPass: [] }, 'Primary 4').rows[0][4]).toBe('Promote'); });
  it('a pupil with no approved scores goes to the principal and is never silently promoted', () => { expect(promotionList(pupils, [], rule).rows.every((x) => x[4] === 'Principal decides')).toBe(true); });
  it('pupils who left are not in the list, and the footer counts each result', () => {
    const r = promotionList(pupils, scores, rule); expect(r.rows.some((x) => x[2] === 'Gone')).toBe(false); expect(r.foot?.[2]).toBe('Promote 1 · Repeat 1 · Principal decides 3');
  });
  it('the title says which rule was used', () => { expect(promotionList(pupils, scores, rule).title).toMatch(/pass mark 50, must also pass English and Maths/); expect(promotionList(pupils, scores, { passMark: 45, mustPass: [] }, 'Primary 3').title).toBe('Promotion list: Primary 3 (pass mark 45)'); });
});

describe('scores not yet entered', () => {
  const classes = [{ id: 'c3', name: 'Primary 3', section: 'primary' }, { id: 'c4', name: 'Primary 4', section: 'primary' }, { id: 'n1', name: 'Nursery 1', section: 'nursery' }];
  const subjects = [{ section: 'primary', name: 'English' }, { section: 'primary', name: 'Mathematics' }, { section: 'nursery', name: 'Rhymes' }];
  const pupils = [s('1', 'Zara', 'c3'), s('2', 'Amaka', 'c3'), s('3', 'Gone', 'c3', 'withdrawn')].map((p) => ({ ...p, class_id: p.class_id }));
  const row = (sid: string, subject: string, status: string, cls = 'c3') => ({ student_id: sid, class_id: cls, subject, status });
  const assigns = [{ class_id: 'c3', subject: null, user_id: 't1' }, { class_id: 'c3', subject: 'Maths', user_id: 't2' }];
  const names = (id: string) => ({ t1: 'Mrs Ada', t2: 'Mr Bola' }[id] ?? 'Unnamed');
  it('lists only class and subject pairs with someone missing, with the count, status and teachers', () => {
    const r = scoresMissing(pupils, [row('1', 'English', 'draft'), row('2', 'English', 'draft'), row('1', 'Maths', 'submitted')], classes, subjects, assigns, names);
    expect(r.rows).toEqual([['Primary 3', 'Mathematics', '1 of 2', 'Partly entered', 'Mrs Ada, Mr Bola']]);
  });
  it('a subject written another way ("Maths" for "Mathematics") counts as entered', () => {
    expect(scoresMissing(pupils, [row('1', 'Maths', 'approved'), row('2', 'Maths', 'approved'), row('1', 'English', 'approved'), row('2', 'English', 'approved')], classes, subjects, assigns, names).rows).toEqual([]);
  });
  it('nothing entered at all is "Not started", and pupils who left are not counted', () => {
    const r = scoresMissing(pupils, [], classes, subjects, [], names); expect(r.rows[0]).toEqual(['Primary 3', 'English', '2 of 2', 'Not started', 'No teacher assigned']);
  });
  it('classes with no pupils and scores of pupils who left are ignored', () => {
    const r = scoresMissing(pupils, [row('3', 'English', 'approved')], classes, subjects, [], names); expect(r.rows.map((x) => x[0])).toEqual(['Primary 3', 'Primary 3']); expect(r.rows[0][2]).toBe('2 of 2');
  });
  it('a subject teacher is only named for their subject', () => { expect(scoresMissing(pupils, [], classes, subjects, [{ class_id: 'c3', subject: 'English', user_id: 't1' }], names).rows.map((x) => [x[1], x[4]])).toEqual([['English', 'Mrs Ada'], ['Mathematics', 'No teacher assigned']]); });
});
