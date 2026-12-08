import { describe, expect, it } from 'vitest';
import { rowsToCsv } from './spreadsheet';

describe('rowsToCsv', () => {
  it('joins cells, quotes commas and quotes, and drops empty rows', () => {
    const csv = rowsToCsv([['name', 'class'], ['Okafor, Chidi', 'Primary 4'], [null, ''], ['He said "hi"', 5]]);
    expect(csv).toBe('name,class\n"Okafor, Chidi",Primary 4\n"He said ""hi""",5');
  });
  it('writes dates as yyyy-mm-dd and empty cells as nothing', () => {
    expect(rowsToCsv([[new Date('2026-11-18T00:00:00Z'), null, 'x']])).toBe('2026-11-18,,x');
  });
});
