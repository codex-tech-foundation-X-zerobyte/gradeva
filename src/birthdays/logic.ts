import type { StudentRowData } from '../people/logic';

export interface Birthday { id: string; name: string; className: string; date: string; turns: number }
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** The day a birthday is kept in a given year. 29 February is kept on 28 February in years that have no 29th (the database does the same). */
export function keptOn(dob: string, year: number): string {
  const [, m, d] = dob.split('-').map(Number);
  return m === 2 && d === 29 && !leap(year) ? iso(year, 2, 28) : iso(year, m, d);
}

/** Birthdays today and in the next `days` days, for pupils still in school, plus how many pupils have no date of birth yet. `today` is a yyyy-mm-dd Lagos date. */
export function birthdays(students: StudentRowData[], today: string, days = 7): { today: Birthday[]; soon: Birthday[]; missing: number } {
  const active = students.filter((s) => (s.status ?? 'active') === 'active');
  const out = { today: [] as Birthday[], soon: [] as Birthday[], missing: active.filter((s) => !s.date_of_birth).length };
  const last = addDays(today, days); const years = [Number(today.slice(0, 4)), Number(last.slice(0, 4))];
  for (const s of active) {
    if (!s.date_of_birth) continue;
    for (const y of new Set(years)) {
      const date = keptOn(s.date_of_birth, y);
      if (date < today || date > last) continue;
      const b = { id: s.id, name: s.full_name, className: s.classes?.name ?? '', date, turns: y - Number(s.date_of_birth.slice(0, 4)) };
      (date === today ? out.today : out.soon).push(b);
    }
  }
  const by = (a: Birthday, b: Birthday) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name);
  out.today.sort(by); out.soon.sort(by); return out;
}
