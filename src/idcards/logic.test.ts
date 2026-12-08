import { expect, it } from 'vitest';
import { cardsFor, initialsOf, pages, qrPayload } from './logic';
import type { StudentRowData } from '../people/logic';

const s = (id: string, name: string, cls: string | null, status: StudentRowData['status'] = 'active', phone = '2348030000001'): StudentRowData => ({ id, admission_no: `GRV-${id}`, full_name: name, class_id: cls, user_id: null, status, classes: cls ? { name: cls } : null, student_parents: phone ? [{ parents: { id: 'p', full_name: 'Parent', phone, user_id: null } }] : [] });
const list = [s('1', 'Zara Obi', 'c3'), s('2', 'Amaka Eze', 'c3'), s('3', 'Bayo Ade', 'c4'), s('4', 'Gone Kid', null, 'withdrawn'), s('5', 'Grad Kid', null, 'graduated')];

it('cards are made only for pupils still in school, by class then name', () => {
  expect(cardsFor(list).map((c) => c.name)).toEqual(['Amaka Eze', 'Zara Obi', 'Bayo Ade']);
  expect(cardsFor(list).some((c) => ['Gone Kid', 'Grad Kid'].includes(c.name))).toBe(false);
});
it('one class only', () => { expect(cardsFor(list, 'c4').map((c) => c.name)).toEqual(['Bayo Ade']); });
it('the QR carries the school and admission number only, never a name or a phone', () => {
  const q = qrPayload('greenfield', 'GRV-1'); expect(q).toBe('gradeva:greenfield:GRV-1'); expect(q).not.toMatch(/Zara|234/);
});
it('initials handle one name, extra spaces and empty names', () => { expect(initialsOf('  amaka   eze obi ')).toBe('AE'); expect(initialsOf('Chidi')).toBe('C'); expect(initialsOf('   ')).toBe('?'); });
it('a pupil with no parent phone still gets a card', () => { expect(cardsFor([s('9', 'No Phone', 'c3', 'active', '')])[0].parentPhone).toBe(''); });
it('five pupils fill one A4 page; the sixth starts a new page', () => {
  const six = Array.from({ length: 6 }, (_, i) => i); expect(pages(six).map((p) => p.length)).toEqual([5, 1]); expect(pages([])).toEqual([]);
});
