import { describe, expect, it } from 'vitest';
import { monthlyCounts } from './Dashboard';
import type { AdminSchool } from './logic';

const school = (created_at: string) => ({ created_at }) as AdminSchool;

describe('monthlyCounts', () => {
  it('gives the last 6 months, oldest first, and counts schools in the right month', () => {
    const now = new Date(2026, 10, 18);
    const out = monthlyCounts([school('2026-11-02T10:00:00Z'), school('2026-11-10T10:00:00Z'), school('2026-09-15T10:00:00Z'), school('2025-01-01T10:00:00Z')], now);
    expect(out).toHaveLength(6);
    expect(out[0].label).toBe('Jun');
    expect(out[5]).toEqual({ label: 'Nov', n: 2 });
    expect(out[3].n).toBe(1);
  });
});

import { planEnded, statusLabel, summarise } from './logic';

describe('plan end', () => {
  const now = new Date('2026-11-19T00:00:00Z');
  const s = (over: Partial<AdminSchool>) => ({ status: 'active', paid_until: null, student_count: 0, trial_ends_at: null, approved_at: null, ...over }) as AdminSchool;
  it('treats a paid school past its end date as ended, and one with no date as active', () => {
    expect(planEnded(s({ paid_until: '2026-11-01T00:00:00Z' }), now)).toBe(true);
    expect(planEnded(s({ paid_until: '2027-01-01T00:00:00Z' }), now)).toBe(false);
    expect(planEnded(s({}), now)).toBe(false);
    expect(statusLabel(s({ paid_until: '2026-11-01T00:00:00Z' }), now)).toBe('Plan ended (read-only)');
  });
  it('counts it under ended, not active', () => {
    const r = summarise([s({ paid_until: '2026-11-01T00:00:00Z' }), s({})], now);
    expect(r.active).toBe(1); expect(r.ended).toBe(1);
  });
});
