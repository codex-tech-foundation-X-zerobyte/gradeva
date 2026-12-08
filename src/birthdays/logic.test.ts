import { describe, expect, it } from 'vitest';
import { parseDob, parseStudentCsv } from '../setup/logic';
import type { StudentRowData } from '../people/logic';
import { birthdays, keptOn } from './logic';

const s = (id: string, name: string, dob: string | null, status: StudentRowData['status'] = 'active'): StudentRowData => ({ id, admission_no: id, full_name: name, class_id: 'c', user_id: null, status, date_of_birth: dob, classes: { name: 'Primary 3' }, student_parents: [] });

describe('birthdays', () => {
  const kids = [s('1', 'Amaka', '2017-12-04'), s('2', 'Bayo', '2016-12-05'), s('3', 'Chidi', '2018-12-11'), s('7', 'Late', '2018-12-12'), s('4', 'Ada', '2015-12-10'), s('5', 'NoDob', null), s('6', 'Gone', '2017-12-04', 'withdrawn')];
  it('splits today from the next 7 days, with the age they turn', () => {
    const b = birthdays(kids, '2026-12-04');
    expect(b.today.map((x) => [x.name, x.turns])).toEqual([['Amaka', 9]]); expect(b.soon.map((x) => [x.name, x.date, x.turns])).toEqual([['Bayo', '2026-12-05', 10], ['Ada', '2026-12-10', 11], ['Chidi', '2026-12-11', 8]]);
  });
  it('the 7th day is included and the 8th is not, and pupils who left or have no date are not listed; the missing count only counts pupils in school', () => {
    const b = birthdays(kids, '2026-12-04'); expect(b.soon.some((x) => x.name === 'Late')).toBe(false); expect(b.today.concat(b.soon).some((x) => x.name === 'Gone')).toBe(false); expect(b.missing).toBe(1);
  });
  it('a week that crosses New Year finds January birthdays', () => { expect(birthdays([s('1', 'Jan', '2017-01-02')], '2026-12-30').soon.map((x) => [x.date, x.turns])).toEqual([['2027-01-02', 10]]); });
  it('29 February is kept on 28 February in years without one, and on the 29th in leap years', () => {
    expect(keptOn('2016-02-29', 2027)).toBe('2027-02-28'); expect(keptOn('2016-02-29', 2028)).toBe('2028-02-29');
    expect(birthdays([s('1', 'Leap', '2016-02-29')], '2027-02-28').today.map((x) => x.name)).toEqual(['Leap']);
  });
  it('sorted by date then name', () => { expect(birthdays([s('1', 'Zed', '2016-12-05'), s('2', 'Amy', '2016-12-05'), s('3', 'Mid', '2016-12-04')], '2026-12-04').soon.map((x) => x.name)).toEqual(['Amy', 'Zed']); });
});

describe('date of birth in the import', () => {
  const T = new Date('2026-12-04T10:00:00');
  it('understands the ways schools write it', () => {
    for (const [txt, out] of [['2018-03-14', '2018-03-14'], ['14/03/2018', '2018-03-14'], ['14-3-2018', '2018-03-14'], ['14.03.2018', '2018-03-14'], ['14 March 2018', '2018-03-14'], ['14th Mar, 2018', '2018-03-14'], ['43173', '2018-03-14'], ['', '']]) expect(parseDob(txt, T), txt).toBe(out);
  });
  it('refuses what it cannot be sure of: two-digit years, a day that does not exist, the future, before 1990, words', () => {
    for (const bad of ['14/03/18', '31/02/2018', '2027-01-01', '1985-01-01', 'last year', '14/13/2018', '99999']) expect(parseDob(bad, T), bad).toBeNull();
  });
  it('a header with "Date of birth" is picked up in any column order and flows into the row', () => {
    const r = parseStudentCsv('Pupil name,Date of Birth,Class,Parent phone,Parent name\nAmaka Eze,14/03/2018,Primary 3,08030000001,Mrs Eze', ['Primary 3']);
    expect(r.problems).toEqual([]); expect(r.rows[0]).toMatchObject({ name: 'Amaka Eze', dob: '2018-03-14', className: 'Primary 3' });
  });
  it('no date column means no dob key, so older imports are unchanged', () => {
    const r = parseStudentCsv('name,class,parent_name,parent_phone\nAmaka Eze,Primary 3,Mrs Eze,08030000001', ['Primary 3']); expect(r.rows[0]).not.toHaveProperty('dob');
  });
  it('a date that cannot be read blocks that row with a clear line number and message', () => {
    const r = parseStudentCsv('name,class,parent_name,parent_phone,dob\nAmaka,Primary 3,Mrs Eze,08030000001,someday', ['Primary 3']); expect(r.rows).toEqual([]); expect(r.problems[0]).toEqual({ line: 2, message: 'Date of birth not understood. Write it like 14/03/2018.' });
  });
});
