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
