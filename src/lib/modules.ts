import { useCallback, useEffect, useState } from 'react';
import { useSchool } from '../auth/SchoolContext';
import { supabase } from './supabase';

export type ModuleKey = 'admissions' | 'timetable' | 'homework' | 'staff_attendance' | 'birthdays' | 'staff_leave' | 'lesson_plans' | 'cbt' | 'entrance' | 'ai';

/** Features a school can switch off. `sections` are the menu items that disappear. Missing rows mean "on". */
export const MODULES: { key: ModuleKey; label: string; note: string; sections: string[] }[] = [
  { key: 'admissions', label: 'Admissions', note: 'Public apply form and registrar page', sections: ['Admissions'] },
  { key: 'timetable', label: 'Timetable', note: 'Periods, lessons, teacher and family views', sections: ['Timetable'] },
  { key: 'homework', label: 'Homework', note: 'Teachers set it, parents see it and tick it', sections: ['Homework'] },
  { key: 'staff_attendance', label: 'Staff attendance', note: 'Daily staff register', sections: ['Staff attendance'] },
  { key: 'birthdays', label: 'Birthdays', note: 'Birthday list and greetings to parents', sections: ['Birthdays'] },
  { key: 'staff_leave', label: 'Staff leave', note: 'Leave requests and approval', sections: ['Staff leave'] },
  { key: 'lesson_plans', label: 'Lesson plans', note: 'Weekly plans sent to the principal', sections: ['Lesson plans'] },
  { key: 'cbt', label: 'Computer exams (CBT)', note: 'Tests that pupils sit on lab computers', sections: ['CBT exams', 'Exam'] },
  { key: 'entrance', label: 'Entrance exam', note: 'Computer entrance exams for applicants, with exam numbers and PINs', sections: ['Entrance exam'] },
  { key: 'ai', label: 'AI helper', note: 'Suggested report card comments and lesson plan drafts, when AI is switched on', sections: [] },
];

/** Extras that are planned but not built. Shown on the Modules page as "Coming soon", never stored. */
export const COMING_SOON = [
  { label: 'Boarding', note: 'Hostels, beds, boarding fees' },
  { label: 'Transport', note: 'Routes, buses, transport fees' },
  { label: 'Library', note: 'Books and lending' },
  { label: 'Uniform shop', note: 'Stock and sales' },
];

export const MODULES_CHANGED = 'gradeva-modules';

/** Menu items left after the switched-off modules are taken out. */
export function visibleItems(items: string[], off: ModuleKey[]): string[] {
  const hidden = new Set(MODULES.filter((m) => off.includes(m.key)).flatMap((m) => m.sections));
  return items.filter((i) => !hidden.has(i));
}

/** Which modules are off, from the rows in the database (a missing row is "on"). */
export const offFrom = (rows: { module: string; enabled: boolean }[]): ModuleKey[] =>
  rows.filter((r) => !r.enabled && MODULES.some((m) => m.key === r.module)).map((r) => r.module as ModuleKey);

export function useModules(): { off: ModuleKey[]; ready: boolean } {
  const { school } = useSchool();
  const [off, setOff] = useState<ModuleKey[]>([]);
  const [ready, setReady] = useState(false);
  const load = useCallback(async () => {
    if (!school) { setReady(true); return; }
    try {
      const { data } = await supabase.from('school_modules').select('module,enabled').eq('school_id', school.id);
      setOff(offFrom((data ?? []) as { module: string; enabled: boolean }[]));
    } catch { /* if this cannot be read, show everything */ }
    setReady(true);
  }, [school]);
  useEffect(() => { load(); window.addEventListener(MODULES_CHANGED, load); return () => window.removeEventListener(MODULES_CHANGED, load); }, [load]);
  return { off, ready };
}
