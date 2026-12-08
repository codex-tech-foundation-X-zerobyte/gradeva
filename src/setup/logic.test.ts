import { describe, expect, it } from 'vitest';
import { admissionNumber, buildClasses, gradeFor, isAccountNumber, parseStudentCsv, validateGrading } from './logic';

const bands = [
  { grade: 'A', min: 70, remark: '' }, { grade: 'B', min: 60, remark: '' }, { grade: 'C', min: 50, remark: '' },
  { grade: 'D', min: 45, remark: '' }, { grade: 'E', min: 40, remark: '' }, { grade: 'F', min: 0, remark: '' },
];

describe('buildClasses', () => {
  it('builds classes for each section and arm', () => {
    expect(buildClasses(['jss'], []).map((c) => c.name)).toEqual(['JSS 1', 'JSS 2', 'JSS 3']);
    const names = buildClasses(['primary'], ['A', ' B ', '']).map((c) => c.name);
    expect(names).toHaveLength(12);
    expect(names).toContain('Primary 4 B');
  });
});

describe('grading', () => {
  it('accepts the default scheme', () => {
    expect(validateGrading({ ca: 40, exam: 60, pass: 40, bands })).toBeNull();
  });
  it('rejects bad splits and bad bands', () => {
    expect(validateGrading({ ca: 30, exam: 60, pass: 40, bands })).toMatch(/100/);
    expect(validateGrading({ ca: 40, exam: 60, pass: 40, bands: [bands[1], bands[0], bands[5]] })).toMatch(/highest/);
    expect(validateGrading({ ca: 40, exam: 60, pass: 40, bands: bands.slice(0, 5) })).toMatch(/0/);
  });
  it('gives the right grade at the edges', () => {
    expect(gradeFor(70, bands).grade).toBe('A');
    expect(gradeFor(69, bands).grade).toBe('B');
    expect(gradeFor(47, bands).grade).toBe('D');
    expect(gradeFor(0, bands).grade).toBe('F');
  });
});

describe('student csv', () => {
  const classes = ['Primary 4 A', 'JSS 1 B'];
  it('reads good rows and flags bad ones', () => {
    const text = [
      'name,class,parent_name,parent_phone,admission_no',
      'Sample Pupil 1,primary 4 a,Parent 1,0801 234 5678,',
      '"Okafor, Sample",JSS 1 B,Parent 2,08012345679,ADM/1',
      'Sample Pupil 3,Primary 9,Parent 3,08012345680,',
      'Sample Pupil 4,Primary 4 A,Parent 4,123,',
      ',Primary 4 A,Parent 5,08012345681,',
    ].join('\n');
    const r = parseStudentCsv(text, classes);
    expect(r.rows.map((x) => x.name)).toEqual(['Sample Pupil 1', 'Okafor, Sample']);
    expect(r.rows[0].parentPhone).toBe('2348012345678');
    expect(r.rows[0].className).toBe('Primary 4 A');
    expect(r.problems.map((p) => p.line)).toEqual([4, 5, 6]);
  });
});

describe('small rules', () => {
  it('checks account numbers and admission numbers', () => {
    expect(isAccountNumber('0123456789')).toBe(true);
    expect(isAccountNumber('12345')).toBe(false);
    expect(admissionNumber(2026, 7)).toBe('ADM/2026/007');
  });
});

import { firstRowCells, mapHeader as mh, parseStudentCsv as pcsv } from './logic';
describe('pupil columns chosen by hand', () => {
  const csv = 'Learner,Form,Guardian,Mobile\nChidi Okafor,Primary 4,Mrs Okafor,08031234567\nAmaka Eze,PRIMARY4,Mr Eze,8031234568';
  const cols = { name: 0, class: 1, parentName: 2, parentPhone: 3, admission: -1 };
  it('does not recognise unusual headings, so the person is asked', () => expect(mh(firstRowCells(csv))).toBeNull());
  it('uses the chosen columns and skips the heading row', () => {
    const r = pcsv(csv, ['Primary 4'], { columns: cols, hasHeader: true });
    expect(r.problems).toEqual([]); expect(r.rows.map((x) => [x.name, x.className, x.parentPhone])).toEqual([['Chidi Okafor', 'Primary 4', '2348031234567'], ['Amaka Eze', 'Primary 4', '2348031234568']]);
  });
  it('reads every row when the file has no headings', () => {
    const r = pcsv(csv.split('\n').slice(1).join('\n'), ['Primary 4'], { columns: cols, hasHeader: false });
    expect(r.rows).toHaveLength(2);
  });
  it('still reports a bad row, with its line number', () => {
    const r = pcsv(csv + '\nTobe,Nowhere,Mr T,08031234569', ['Primary 4'], { columns: cols, hasHeader: true });
    expect(r.rows).toHaveLength(2); expect(r.problems).toEqual([{ line: 4, message: 'Class not found: Nowhere.' }]);
  });
});
