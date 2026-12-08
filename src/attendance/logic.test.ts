import { describe, expect, it } from 'vitest';
import { daysAgo, localDate, summarise } from './logic';

describe('attendance', () => {
  it('counts late as attended', () => {
    expect(summarise(['present', 'present', 'late', 'absent'])).toEqual({ present: 2, late: 1, absent: 1, total: 4, percent: 75 });
    expect(summarise([])).toEqual({ present: 0, late: 0, absent: 0, total: 0, percent: null });
  });
  it('writes local dates with leading zeros', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
    expect(daysAgo(30, new Date(2026, 2, 1))).toBe('2026-01-30');
  });
});
