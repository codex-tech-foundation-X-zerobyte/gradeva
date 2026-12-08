import { describe, expect, it } from 'vitest';
import { normalizePhone, toAuthEmail } from './identity';

describe('normalizePhone', () => {
  it('makes every Nigerian format the same', () => {
    expect(normalizePhone('0801 234 5678')).toBe('2348012345678');
    expect(normalizePhone('+234 801 234 5678')).toBe('2348012345678');
    expect(normalizePhone('8012345678')).toBe('2348012345678');
  });
});

describe('toAuthEmail', () => {
  const d = 'login.test';
  it('keeps real staff emails', () => {
    expect(toAuthEmail('staff', 'sample', ' Teacher@Mail.com ', d)).toBe('teacher@mail.com');
  });
  it('builds parent and student addresses', () => {
    expect(toAuthEmail('parent', 'sample', '0801 234 5678', d)).toBe('2348012345678.parent.sample@login.test');
    expect(toAuthEmail('student', 'sample', 'ADM/2026/014', d)).toBe('adm2026014.student.sample@login.test');
  });
  it('separates schools so two schools can reuse an admission number', () => {
    expect(toAuthEmail('student', 'a', '001', d)).not.toBe(toAuthEmail('student', 'b', '001', d));
  });
});
