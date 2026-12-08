// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseStudentCsv } from '../setup/logic';
import { fileToCsv } from './spreadsheet';

const CLASSES = ['Primary 4', 'Primary 5', 'JSS 1'];
async function load(name: string) {
  const buf = readFileSync(join(process.cwd(), 'src/lib/fixtures', name));
  const file = new File([new Uint8Array(buf)], name);
  Object.defineProperty(file, 'arrayBuffer', { value: async () => new Uint8Array(buf).buffer });
  return parseStudentCsv(await fileToCsv(file), CLASSES);
}

describe('real Excel files', () => {
  it('reads the template layout: text and numeric phones, +234 with spaces, dashes, blank rows, numeric admission numbers', async () => {
    const r = await load('standard.xlsx');
    expect(r.problems).toEqual([]);
    expect(r.rows.map((x) => [x.name, x.parentPhone, x.admissionNo])).toEqual([
      ['Chidi Okafor', '2348031234567', 'ADM/2026/001'], ['Amaka Eze', '2348031234568', ''], ['Ngozi Obi', '2348031234569', ''], ['Tobe Nwosu', '2348031234570', '1001'],
    ]);
  });
  it('reads columns in any order, with the names schools actually use', async () => {
    const r = await load('reordered.xlsx');
    expect(r.problems).toEqual([]);
    expect(r.rows.map((x) => [x.name, x.className, x.parentName, x.parentPhone, x.admissionNo])).toEqual([
      ['Chidi Okafor', 'Primary 4', 'Mrs Okafor', '2348031234567', ''], ['Amaka Eze', 'Primary 4', 'Mr Eze', '2348031234568', 'A-77'],
    ]);
  });
  it('skips a notes sheet and reads the sheet that holds the pupils', async () => {
    const r = await load('multisheet.xlsx');
    expect(r.problems).toEqual([]); expect(r.rows).toHaveLength(1); expect(r.rows[0].name).toBe('Chidi Okafor');
  });
  it('copes with class spelling, commas, line breaks and empty rows, and explains the rows it cannot use', async () => {
    const r = await load('messy.xlsx');
    expect(r.rows.map((x) => [x.name, x.className, x.parentName])).toEqual([['Okafor, Chidi', 'Primary 4', 'Mrs Okafor'], ['Line Break Child', 'JSS 1', 'Mr Eze'], ['Good Child', 'Primary 4', 'Mrs G']]);
    expect(r.problems.map((p) => p.message)).toEqual(['Parent phone number is missing or not valid.', 'Parent name is missing.']); // a date in the phone column; a formula Excel never calculated
  });
});
