import { parentsOf, type StudentRowData } from '../people/logic';

export interface IdCard { id: string; name: string; className: string; admissionNo: string; initials: string; parentPhone: string }

/** The QR holds only the school and admission number, no name or phone, so a lost card gives nothing away. */
export const qrPayload = (slug: string, admissionNo: string) => `gradeva:${slug}:${admissionNo}`;

export const initialsOf = (name: string): string => name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

/** Cards for pupils who are still in school, one class or everyone, by class then name. */
export function cardsFor(students: StudentRowData[], classId = ''): IdCard[] {
  return students
    .filter((s) => (s.status ?? 'active') === 'active' && (!classId || s.class_id === classId))
    .sort((a, b) => (a.classes?.name ?? '~').localeCompare(b.classes?.name ?? '~') || a.full_name.localeCompare(b.full_name))
    .map((s) => ({ id: s.id, name: s.full_name, className: s.classes?.name ?? '', admissionNo: s.admission_no, initials: initialsOf(s.full_name), parentPhone: parentsOf(s)[0]?.phone ?? '' }));
}

/** Pupils per printed A4 page: each pupil takes a front and a back card side by side, five rows a page. */
export const PER_PAGE = 5;
export function pages<T>(list: T[], size = PER_PAGE): T[][] {
  const out: T[][] = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out;
}
