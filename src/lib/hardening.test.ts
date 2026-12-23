import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { RESERVED, BRAND_WORDS, isRegistrableSlug, isSlug } from './tenant';
import { csvCell, toCsv } from '../results/logic';
import { pinCsv } from '../entrance/logic';
import { encryptSecret, decryptSecret, isEncrypted, safeEqual } from '../../supabase/functions/_shared/crypto';
import { safeReturnUrl } from '../../supabase/functions/_shared/urls';

describe('school links', () => {
  const sql = readFileSync('supabase/migrations/20261223100000_security_hardening.sql', 'utf8');
  const listIn = (re: RegExp) => [...(sql.match(re)?.[1] ?? '').matchAll(/'([a-z0-9]+)'/g)].map((m) => m[1]);
  it('the reserved list in the app is the same as the one in the database', () => {
    const inDb = listIn(/p_slug not in \(([^)]*)\)/s);
    expect(inDb.length).toBeGreaterThan(40);
    expect([...RESERVED].sort()).toEqual([...inDb].sort());
  });
  it('the brand rule is the same in both', () => {
    expect(sql).toContain("p_slug !~ '(gradeva|sephry)'");
    expect(BRAND_WORDS.source).toBe('(gradeva|sephry)');
  });
  it('new schools cannot take reserved, brand-like or double-dash links', () => {
    for (const s of ['login', 'staff', 'status', 'gradeva-official', 'my--school', 'ab', 'Green']) expect(isRegistrableSlug(s)).toBe(false);
    for (const s of ['green-valley', 'st-marys-school', 'alpha1']) expect(isRegistrableSlug(s)).toBe(true);
  });
  it('recognising a school from a web address still works for the demo school', () => {
    expect(isSlug('demo')).toBe(true);
    expect(isSlug('www')).toBe(false);
  });
});

describe('exports cannot run formulas in Excel', () => {
  const evil = ['=HYPERLINK("http://evil.example","click")', '+SUM(A1)', '-2+3', '@SUM(A1)', '\tcmd', '\rcmd'];
  it('csvCell neutralises text that starts like a formula, and leaves real numbers and normal names alone', () => {
    for (const e of evil) expect(csvCell(e).replace(/^"/, '')).toMatch(/^'/);
    expect(csvCell(-5)).toBe('-5'); expect(csvCell('2348031234567')).toBe('2348031234567'); expect(csvCell('Ada Obi')).toBe('Ada Obi'); expect(csvCell(null)).toBe('');
  });
  it('the pupil list and credentials go through it (names come from the public application form)', () => {
    const out = toCsv([['admission_no', 'full_name'], ['A1', '=HYPERLINK("http://evil.example")']]);
    expect(out).toContain(`"'=HYPERLINK(""http://evil.example"")"`);
  });
  it('the entrance PIN list does too', () => {
    const out = pinCsv([{ exam_no: 'X/001', name: '=cmd|\' /C calc\'!A0', parent_phone: '2348030000001', pin: '04821399' }]);
    expect(out.split('\n')[1]).toContain("'=cmd");
    expect(out.split('\n')[1].startsWith('X/001,')).toBe(true);
  });
});

describe('stored Paystack keys and redirects', () => {
  const KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));
  it('are encrypted, tied to their school, and readable only with the key', async () => {
    const stored = await encryptSecret('sk_live_secret', KEY, 'school-1');
    expect(isEncrypted(stored)).toBe(true); expect(stored).not.toContain('sk_live');
    expect(await decryptSecret(stored, KEY, 'school-1')).toBe('sk_live_secret');
    await expect(decryptSecret(stored, KEY, 'school-2')).rejects.toThrow();
    const other = btoa(String.fromCharCode(...new Uint8Array(32).fill(1)));
    await expect(decryptSecret(stored, other, 'school-1')).rejects.toThrow();
    expect(await decryptSecret('sk_old_plain', KEY, 'school-1')).toBe('sk_old_plain');
    await expect(encryptSecret('x', btoa('short'), 'school-1')).rejects.toThrow();
  });
  it('safeEqual compares whole strings', () => {
    expect(safeEqual('abc', 'abc')).toBe(true); expect(safeEqual('abc', 'abd')).toBe(false); expect(safeEqual('abc', 'abcd')).toBe(false);
  });
  it('the payer can only be sent back to the page they came from', () => {
    const o = 'https://greenfield.gradeva.ng';
    expect(safeReturnUrl('https://greenfield.gradeva.ng/parent/fees', o)).toBe('https://greenfield.gradeva.ng/parent/fees');
    expect(safeReturnUrl('https://evil.example/parent/fees', o)).toBe('');
    expect(safeReturnUrl('https://greenfield.gradeva.ng.evil.example/x', o)).toBe('');
    expect(safeReturnUrl('javascript:alert(1)', o)).toBe('');
    expect(safeReturnUrl('http://greenfield.gradeva.ng/x', 'http://greenfield.gradeva.ng')).toBe('');   // plain http only on localhost
    expect(safeReturnUrl('http://localhost:5173/x', 'http://localhost:5173')).toBe('http://localhost:5173/x');
    expect(safeReturnUrl('https://greenfield.gradeva.ng/x', null)).toBe('');
    expect(safeReturnUrl('https://greenfield.gradeva.ng/x', o, '.gradeva.ng')).not.toBe('');
    expect(safeReturnUrl('https://shop.other.ng/x', 'https://shop.other.ng', '.gradeva.ng')).toBe('');
  });
});
