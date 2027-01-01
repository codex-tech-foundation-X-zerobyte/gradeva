import { describe, expect, it } from 'vitest';
import { actionLabel, daysLeft, formatNaira, statusLabel, summarise, validatePack, validateCommission, validatePlan, type AdminSchool } from './logic';

const base: AdminSchool = { id: '1', name: 'A', slug: 'a', state: 'Enugu', type: 'all', status: 'pending', plan_id: null, plan_name: null, approved_at: null, setup_completed_at: null, trial_ends_at: null, created_at: '', owner_email: null, student_count: 0 };
const now = new Date('2026-11-15T12:00:00Z');

describe('metering', () => {
  it('checks the commission like the database does', () => {
    for (const v of ['0', '2.5', '10', '100', '99.99']) expect(validateCommission(v)).toBeNull();
    for (const v of ['', 'abc', '101', '-1', '2.555', '100.5']) expect(validateCommission(v)).not.toBeNull();
  });
  it('checks packs', () => {
    const pk = { kind: 'ai' as const, name: 'AI pack 1', amount: 5000, price_naira: 2500, active: true, sort: 1 };
    expect(validatePack(pk)).toBeNull();
    expect(validatePack({ ...pk, name: ' ' })).toMatch(/name/);
    expect(validatePack({ ...pk, amount: 0 })).toMatch(/size/);
    expect(validatePack({ ...pk, price_naira: -5 })).toMatch(/price/);
  });
  it('checks AI credit and storage on a plan', () => {
    const pl = { name: 'S', student_limit: 10, price_term: 1, price_year: 1, ai_credit_naira: 0, storage_gb: 1, active: true, sort: 1 };
    expect(validatePlan({ ...pl, ai_credit_naira: -1 })).toMatch(/AI credit/);
    expect(validatePlan({ ...pl, storage_gb: 1.5 })).toMatch(/Storage/);
  });
});

describe('plans', () => {
  const ok = { name: 'Small', student_limit: 100, price_term: 20000, price_year: 50000, ai_credit_naira: 10000, storage_gb: 10, active: true, sort: 1 };
  it('accepts a good plan', () => expect(validatePlan(ok)).toBeNull());
  it('rejects bad values', () => {
    expect(validatePlan({ ...ok, name: ' ' })).toMatch(/name/);
    expect(validatePlan({ ...ok, student_limit: 0 })).toMatch(/limit/);
    expect(validatePlan({ ...ok, price_term: -1 })).toMatch(/term/);
    expect(validatePlan({ ...ok, price_year: 1.5 })).toMatch(/year/);
  });
  it('formats naira the same everywhere', () => {
    expect(formatNaira(20000)).toBe('₦20,000');
    expect(formatNaira(1750000)).toBe('₦1,750,000');
    expect(formatNaira(0)).toBe('₦0');
  });
});

describe('trial status', () => {
  it('counts days left', () => {
    expect(daysLeft('2026-11-25T12:00:00Z', now)).toBe(10);
    expect(daysLeft(null, now)).toBeNull();
  });
  it('labels each state', () => {
    expect(statusLabel(base, now)).toBe('Waiting for approval');
    expect(statusLabel({ ...base, approved_at: 'x' }, now)).toBe('Approved, setting up');
    expect(statusLabel({ ...base, status: 'trial', trial_ends_at: '2026-11-20T00:00:00Z' }, now)).toBe('Trial');
    expect(statusLabel({ ...base, status: 'trial', trial_ends_at: '2026-11-01T00:00:00Z' }, now)).toBe('Trial ended (read-only)');
  });
  it('summarises the platform', () => {
    const list = [
      { ...base, status: 'active', student_count: 100 },
      { ...base, status: 'trial', trial_ends_at: '2026-11-20T00:00:00Z', student_count: 50 },
      { ...base, status: 'trial', trial_ends_at: '2026-11-01T00:00:00Z' },
      base,
    ];
    expect(summarise(list, now)).toEqual({ active: 1, trials: 1, waiting: 1, ended: 1, students: 150 });
  });
  it('humanises audit action codes', () => {
    expect(actionLabel('school:approved')).toBe('School approved');
    expect(actionLabel('members:INSERT')).toBe('Staff added');
    expect(actionLabel('fee_adjustments:DELETE')).toBe('Fee adjustment removed');
    expect(actionLabel('results:released')).toBe('Results released');
  });
});
