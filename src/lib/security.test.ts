import { beforeEach, describe, expect, it } from 'vitest';
import { lockedForSeconds, recordFailure, recordSuccess, resetLoginGuard } from './loginGuard';
import { passwordProblem } from './password';

describe('login guard', () => {
  beforeEach(resetLoginGuard);
  it('locks after five wrong tries and doubles the wait the next time', () => {
    const t = 1_000_000;
    for (let i = 0; i < 4; i++) recordFailure('a@b.c', t);
    expect(lockedForSeconds('a@b.c', t)).toBe(0);
    recordFailure('A@b.c ', t);
    expect(lockedForSeconds('a@b.c', t)).toBe(60);
    expect(lockedForSeconds('a@b.c', t + 61_000)).toBe(0);
    for (let i = 0; i < 5; i++) recordFailure('a@b.c', t + 61_000);
    expect(lockedForSeconds('a@b.c', t + 61_000)).toBe(120);
  });
  it('clears on success and does not affect other logins', () => {
    for (let i = 0; i < 5; i++) recordFailure('x', 0);
    recordSuccess('x');
    expect(lockedForSeconds('x', 1)).toBe(0);
    for (let i = 0; i < 5; i++) recordFailure('y', 0);
    expect(lockedForSeconds('z', 1)).toBe(0);
  });
});

describe('passwordProblem', () => {
  it('rejects short, letters-only, numbers-only and common passwords', () => {
    expect(passwordProblem('abc123')).toContain('8');
    expect(passwordProblem('abcdefgh')).toContain('numbers');
    expect(passwordProblem('12345678')).toContain('letters');
    expect(passwordProblem('Password1')).toContain('easy');
  });
  it('accepts a reasonable one', () => { expect(passwordProblem('green-school-42')).toBeNull(); });
});
