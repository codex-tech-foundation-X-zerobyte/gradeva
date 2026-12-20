export type Mark = 'present' | 'late' | 'absent';

/** Today's date as YYYY-MM-DD in the device's own time zone (not UTC, which can be the wrong day in the evening). */
export function localDate(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function summarise(marks: Mark[]) {
  const present = marks.filter((m) => m === 'present').length;
  const late = marks.filter((m) => m === 'late').length;
  const absent = marks.filter((m) => m === 'absent').length;
  const total = marks.length;
  // A late pupil still came to school, so late counts as attended.
  return { present, late, absent, total, percent: total ? Math.round(((present + late) / total) * 100) : null };
}

export function daysAgo(n: number, from: Date = new Date()): string {
  const d = new Date(from); d.setDate(d.getDate() - n); return localDate(d);
}

/** The same percentage as summarise, from counts the server already added up. Late counts as attended. null when there is no register yet. */
export function percentFromCounts(c: { present: number; late: number; absent: number }): number | null {
  const total = c.present + c.late + c.absent;
  return total ? Math.round(((c.present + c.late) / total) * 100) : null;
}

/** What attendance_overview returns: counts per class, and the pupils absent 3 or more days. */
export interface OverviewData {
  classes: { class_id: string; present: number; late: number; absent: number }[];
  often: { student_id: string; full_name: string; class_id: string | null; days: number }[];
}
