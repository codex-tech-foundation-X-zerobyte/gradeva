import { describe, expect, it } from 'vitest';
import { dueWord, friendlySlotError, gridOf, slotKey, sortHomework, timeText, validateHomework, validatePeriods } from './logic';

const P = (period: number, starts: string, ends: string, is_break = false) => ({ period, label: '', starts, ends, is_break });
describe('periods', () => {
  it('accepts periods in order and shows times plainly', () => { expect(validatePeriods([P(1, '08:00', '08:40'), P(2, '08:40', '09:20'), P(3, '09:20', '09:50', true)])).toBeNull(); expect(timeText('08:05:00')).toBe('8:05'); expect(timeText('13:30')).toBe('13:30'); });
  it('refuses backwards, empty and overlapping times', () => {
    expect(validatePeriods([P(1, '09:00', '08:00')])).toMatch(/before it ends/); expect(validatePeriods([P(1, '', '08:00')])).toMatch(/start and end/);
    expect(validatePeriods([P(1, '08:00', '08:40'), P(2, '08:30', '09:10')])).toMatch(/Period 2 starts before period 1 ends/);
  });
  it('judges by period number, not the order they were typed', () => expect(validatePeriods([P(2, '08:40', '09:20'), P(1, '08:00', '08:40')])).toBeNull());
});
describe('grid and errors', () => {
  it('finds a lesson by day and period', () => { const g = gridOf([{ class_id: 'c', day: 2, period: 3, subject: 'Maths', teacher_id: null }]); expect(g.get(slotKey(2, 3))?.subject).toBe('Maths'); expect(g.get(slotKey(1, 1))).toBeUndefined(); });
  it('explains each database refusal in plain words and hides the rest', () => {
    expect(friendlySlotError('duplicate key value violates unique constraint "timetable_teacher_once"')).toMatch(/already teaching another class/);
    expect(friendlySlotError('duplicate key ... "timetable_slots_class_id_day_period_key"')).toMatch(/already has a lesson/);
    expect(friendlySlotError('that period is not set up, or it is a break')).toMatch(/not a lesson period/); expect(friendlySlotError('that person is not a teacher here')).toMatch(/not a teacher/);
    expect(friendlySlotError('new row violates row-level security policy')).toMatch(/principal or proprietor/); expect(friendlySlotError('boom: stack trace')).toBe('Could not save that lesson. Please try again.');
  });
});
describe('homework', () => {
  const ok = { classId: 'c', subject: 'Maths', title: 'Page 40', due: '2026-12-10' };
  it('checks the form', () => { expect(validateHomework(ok, '2026-12-03')).toBeNull(); expect(validateHomework({ ...ok, classId: '' })).toMatch(/class/); expect(validateHomework({ ...ok, subject: ' ' })).toMatch(/subject/); expect(validateHomework({ ...ok, title: '' })).toMatch(/what/); expect(validateHomework({ ...ok, due: '' })).toMatch(/day/); expect(validateHomework({ ...ok, due: '2026-12-01' }, '2026-12-03')).toMatch(/past/); expect(validateHomework({ ...ok, due: '2026-12-03' }, '2026-12-03')).toBeNull(); });
  it('puts what is due soonest first, then what is past, latest first', () => {
    const r = (id: string, due: string) => ({ id, class_id: 'c', subject: 's', title: id, details: null, due_date: due, created_at: '' });
    expect(sortHomework([r('past1', '2026-11-20'), r('later', '2026-12-20'), r('past2', '2026-11-30'), r('soon', '2026-12-04')], '2026-12-03').map((x) => x.id)).toEqual(['soon', 'later', 'past2', 'past1']);
  });
  it('says when it is due', () => { expect(dueWord('2026-12-03', '2026-12-03')).toBe('Due today'); expect(dueWord('2026-12-04', '2026-12-03')).toBe('Due tomorrow'); expect(dueWord('2026-12-10', '2026-12-03')).toBe('Due in 7 days'); expect(dueWord('2026-12-01', '2026-12-03')).toBe('Past due'); });
});
