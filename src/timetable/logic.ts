export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] as const;
export interface Period { period: number; label: string; starts: string; ends: string; is_break: boolean }
export interface Slot { id?: string; class_id: string; day: number; period: number; subject: string; teacher_id: string | null }

/** "08:00:00" or "08:00" shown as "8:00". */
export const timeText = (t: string): string => { const [h, m] = t.split(':'); return `${Number(h)}:${m}`; };

/** Periods must run in order without overlapping, and each must start before it ends. */
export function validatePeriods(ps: Period[]): string | null {
  const sorted = [...ps].sort((a, b) => a.period - b.period);
  for (const p of sorted) {
    if (!p.starts || !p.ends) return `Period ${p.period} needs a start and end time.`;
    if (p.starts >= p.ends) return `Period ${p.period} must start before it ends.`;
  }
  for (let i = 1; i < sorted.length; i++) if (sorted[i].starts < sorted[i - 1].ends) return `Period ${sorted[i].period} starts before period ${sorted[i - 1].period} ends.`;
  return null;
}

export const slotKey = (day: number, period: number) => `${day}:${period}`;
export const gridOf = (slots: Slot[]): Map<string, Slot> => new Map(slots.map((s) => [slotKey(s.day, s.period), s]));

/** Our database messages and constraint names turned into plain sentences. */
export function friendlySlotError(message: string | undefined): string {
  const m = message ?? '';
  if (m.includes('timetable_teacher_once')) return 'That teacher is already teaching another class at this time.';
  if (m.includes('timetable_slots_class_id_day_period_key')) return 'This class already has a lesson at this time.';
  if (m.includes('not set up, or it is a break')) return 'That period is not a lesson period. Set it up first, and it must not be a break.';
  if (m.includes('not a teacher here')) return 'That person is not a teacher at this school.';
  if (m.includes('row-level security')) return 'Only the principal or proprietor can change the timetable.';
  return 'Could not save that lesson. Please try again.';
}

export interface HomeworkRow { id: string; class_id: string; subject: string; title: string; details: string | null; due_date: string; created_at: string }
export function validateHomework(f: { classId: string; subject: string; title: string; due: string }, today = new Date().toISOString().slice(0, 10)): string | null {
  if (!f.classId) return 'Choose a class.';
  if (!f.subject.trim()) return 'Enter the subject.';
  if (!f.title.trim()) return 'Enter what the homework is.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.due)) return 'Choose the day it is due.';
  if (f.due < today) return 'The due date cannot be in the past.';
  return null;
}
/** Upcoming first, then the most recently due. */
export const sortHomework = (rows: HomeworkRow[], today: string): HomeworkRow[] =>
  [...rows].sort((a, b) => { const au = a.due_date >= today, bu = b.due_date >= today; return au !== bu ? (au ? -1 : 1) : au ? a.due_date.localeCompare(b.due_date) : b.due_date.localeCompare(a.due_date); });
export const dueWord = (due: string, today: string): string => {
  const days = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  return days < 0 ? 'Past due' : days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : `Due in ${days} days`;
};
