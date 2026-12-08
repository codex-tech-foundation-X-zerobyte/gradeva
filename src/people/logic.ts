import { normalizePhone } from '../lib/identity';

export interface ParentLite { id: string; full_name: string; phone: string; user_id: string | null }
export interface StudentRowData {
  id: string; admission_no: string; full_name: string; class_id: string | null; user_id: string | null;
  status?: 'active' | 'graduated' | 'withdrawn' | 'transferred';
  date_of_birth?: string | null;
  classes: { name: string } | null;
  student_parents: { parents: ParentLite | null }[];
}

export const parentsOf = (s: StudentRowData): ParentLite[] => s.student_parents.map((x) => x.parents).filter((p): p is ParentLite => Boolean(p));

/** Matches a typed search against name, admission number, class and parent phone. Empty search matches everyone. */
export const STATUS_LABEL: Record<string, string> = { active: 'In school', graduated: 'Graduated', withdrawn: 'Withdrawn', transferred: 'Transferred' };

/** status 'all' shows everyone. The default shows only pupils who are still in school. */
export function filterStudents(list: StudentRowData[], query: string, classId: string, status = 'active'): StudentRowData[] {
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  return list.filter((s) => {
    if (status !== 'all' && (s.status ?? 'active') !== status) return false;
    if (classId && s.class_id !== classId) return false;
    if (!q) return true;
    return (
      s.full_name.toLowerCase().includes(q) ||
      s.admission_no.toLowerCase().includes(q) ||
      (s.classes?.name ?? '').toLowerCase().includes(q) ||
      (digits.length >= 4 && parentsOf(s).some((p) => p.phone.includes(normalizePhone(digits))))
    );
  });
}

export function accessLabel(s: StudentRowData): string {
  const ps = parentsOf(s);
  if (ps.length === 0) return 'No parent added';
  return ps.some((p) => p.user_id) ? 'Parent has access' : 'Parent not invited';
}

/** Next ADM/<year>/NNN number, never reusing one that exists. */
export function nextAdmissionNo(existing: string[], year: number): string {
  const re = new RegExp(`^ADM/${year}/(\\d+)$`);
  const max = existing.reduce((m, a) => Math.max(m, Number(re.exec(a)?.[1] ?? 0)), 0);
  return `ADM/${year}/${String(max + 1).padStart(3, '0')}`;
}

export function validateNewStudent(f: { name: string; classId: string; parentName: string; parentPhone: string }): string | null {
  if (!f.name.trim()) return 'Enter the pupil\'s full name.';
  if (!f.classId) return 'Choose a class.';
  if (!f.parentName.trim()) return 'Enter the parent\'s name.';
  if (!/^234\d{10}$/.test(normalizePhone(f.parentPhone))) return 'Enter a valid parent phone number.';
  return null;
}

/** Admission numbers repeated in the file or already used by another pupil. */
export function duplicateAdmissions(rows: { admissionNo: string }[], existing: string[]): string[] {
  const taken = new Set(existing.map((a) => a.toLowerCase()));
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const r of rows) {
    const a = r.admissionNo.trim().toLowerCase();
    if (!a) continue;
    if (taken.has(a) || seen.has(a)) dup.add(r.admissionNo.trim());
    seen.add(a);
  }
  return [...dup];
}
