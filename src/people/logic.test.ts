import { describe, expect, it } from 'vitest';
import { accessLabel, duplicateAdmissions, filterStudents, nextAdmissionNo, validateNewStudent, type StudentRowData } from './logic';

const mk = (id: string, name: string, adm: string, cls: string, parents: { id: string; phone: string; user_id: string | null }[]): StudentRowData => ({
  id, admission_no: adm, full_name: name, class_id: cls, user_id: null, classes: { name: `Class ${cls}` },
  student_parents: parents.map((p) => ({ parents: { ...p, full_name: 'Parent' } })),
});
const list = [
  mk('1', 'Sample Pupil One', 'ADM/2026/001', 'a', [{ id: 'p1', phone: '2348012345678', user_id: 'u' }]),
  mk('2', 'Sample Pupil Two', 'ADM/2026/002', 'b', [{ id: 'p2', phone: '2348099999999', user_id: null }]),
  mk('3', 'Sample Pupil Three', 'ADM/2026/003', 'a', []),
];

describe('filterStudents', () => {
  it('searches by name, admission number and parent phone in any format', () => {
    expect(filterStudents(list, 'two', '').map((s) => s.id)).toEqual(['2']);
    expect(filterStudents(list, '003', '').map((s) => s.id)).toEqual(['3']);
    expect(filterStudents(list, '0801 234 5678', '').map((s) => s.id)).toEqual(['1']);
  });
  it('filters by class and returns everyone for an empty search', () => {
    expect(filterStudents(list, '', 'a').map((s) => s.id)).toEqual(['1', '3']);
    expect(filterStudents(list, '', '')).toHaveLength(3);
  });
});

describe('access and admission numbers', () => {
  it('labels parent access', () => {
    expect(accessLabel(list[0])).toBe('Parent has access');
    expect(accessLabel(list[1])).toBe('Parent not invited');
    expect(accessLabel(list[2])).toBe('No parent added');
  });
  it('never reuses an admission number', () => {
    expect(nextAdmissionNo([], 2026)).toBe('ADM/2026/001');
    expect(nextAdmissionNo(['ADM/2026/001', 'ADM/2026/007', 'X/1'], 2026)).toBe('ADM/2026/008');
    expect(nextAdmissionNo(['ADM/2025/050'], 2026)).toBe('ADM/2026/001');
  });
  it('finds repeated admission numbers', () => {
    expect(duplicateAdmissions([{ admissionNo: 'A1' }, { admissionNo: 'a1' }, { admissionNo: '' }, { admissionNo: 'B2' }], ['b2'])).toEqual(['a1', 'B2']);
  });
});

describe('validateNewStudent', () => {
  const ok = { name: 'A B', classId: 'c', parentName: 'P', parentPhone: '08012345678' };
  it('accepts a complete form and explains what is missing', () => {
    expect(validateNewStudent(ok)).toBeNull();
    expect(validateNewStudent({ ...ok, name: ' ' })).toMatch(/name/);
    expect(validateNewStudent({ ...ok, classId: '' })).toMatch(/class/);
    expect(validateNewStudent({ ...ok, parentPhone: '123' })).toMatch(/phone/);
  });
});

import { filterStudents as fs2 } from './logic';
describe('pupils who have left', () => {
  const mk = (id: string, status?: 'active' | 'graduated' | 'withdrawn') => ({ id, admission_no: id, full_name: id, class_id: status && status !== 'active' ? null : 'c', user_id: null, status, classes: null, student_parents: [] });
  const list = [mk('A'), mk('B', 'active'), mk('C', 'graduated'), mk('D', 'withdrawn')];
  it('shows only pupils in school by default', () => expect(fs2(list, '', '').map((s) => s.id)).toEqual(['A', 'B']));
  it('can show one status or everyone', () => { expect(fs2(list, '', '', 'graduated').map((s) => s.id)).toEqual(['C']); expect(fs2(list, '', '', 'all')).toHaveLength(4); });
});
