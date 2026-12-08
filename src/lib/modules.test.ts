import { expect, it } from 'vitest';
import { MODULES, offFrom, visibleItems } from './modules';
import { NAV } from './roles';

it('a switched-off module takes its menu items out, and nothing else', () => {
  const all = NAV.teacher;
  expect(visibleItems(all, ['homework'])).toEqual(all.filter((i) => i !== 'Homework'));
  expect(visibleItems(NAV.owner, ['staff_attendance', 'admissions'])).not.toContain('Admissions');
  expect(visibleItems(NAV.owner, ['staff_attendance', 'admissions'])).not.toContain('Staff attendance');
  expect(visibleItems(NAV.owner, [])).toEqual(NAV.owner);
});
it('families lose Homework and Timetable too when the school turns them off', () => {
  expect(visibleItems(NAV.parent, ['homework', 'timetable'])).toEqual(NAV.parent.filter((i) => !['Homework', 'Timetable'].includes(i)));
  expect(visibleItems(NAV.student, ['homework'])).not.toContain('Homework');
});
it('only rows that say off count, and unknown module names are ignored', () => {
  expect(offFrom([{ module: 'homework', enabled: false }, { module: 'timetable', enabled: true }, { module: 'boarding', enabled: false }])).toEqual(['homework']);
  expect(offFrom([])).toEqual([]);
});
it('every module hides at least one real menu item, so a switch is never a dead switch', () => {
  const every = Object.values(NAV).flat();
  const BUTTONS_ONLY = ['ai']; // gates a button inside other screens (the AI helper), so it has no menu item of its own
  for (const m of MODULES.filter((x) => !BUTTONS_ONLY.includes(x.key))) expect(m.sections.some((s) => every.includes(s))).toBe(true);
  for (const k of BUTTONS_ONLY) expect(MODULES.find((x) => x.key === k)!.sections).toEqual([]);
});
it('switching a module off never hides Modules itself or any other module the school needs', () => {
  const off = MODULES.map((m) => m.key);
  expect(visibleItems(NAV.owner, off)).toContain('Modules');
  expect(visibleItems(NAV.owner, off)).toContain('Students');
});
