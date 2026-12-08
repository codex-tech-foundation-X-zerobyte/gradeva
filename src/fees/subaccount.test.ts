import { expect, it } from 'vitest';
import { commissionKobo, namesLookAlike, SUB_PREFIX, settlesWithPlatform, validAccountNumber } from '../../supabase/functions/_shared/subaccount';

it('account numbers are exactly 10 digits', () => { expect(validAccountNumber('0123456789')).toBe(true); expect(validAccountNumber(' 0123456789 ')).toBe(true); ['', '12345', '01234567890', '01234abcde', '0123 456 789'].forEach((x) => expect(validAccountNumber(x)).toBe(false)); });
it('our share is whole kobo rounded down, never negative, never more than the payment, and zero when no percentage is set', () => {
  expect(commissionKobo(10000, 2.5)).toBe(25000); expect(commissionKobo(333, 2.5)).toBe(832); // 33,300 kobo x 2.5% = 832.5 kobo, rounded down
  expect(commissionKobo(100, 0)).toBe(0); expect(commissionKobo(0, 5)).toBe(0); expect(commissionKobo(-5, 5)).toBe(0); expect(commissionKobo(100, 150)).toBe(10000); expect(commissionKobo(1000, 100)).toBe(100000);
});
it('bank account names: the school, the owner or a close spelling pass; a different name does not', () => {
  expect(namesLookAlike('GREENFIELD NURSERY AND PRIMARY SCHOOL', 'Greenfield Nursery & Primary School')).toBe(true);
  expect(namesLookAlike('OKPALA CHIMAOBI SAMUEL', 'Samuel Okpala')).toBe(true); expect(namesLookAlike('Greenfield Schools Ltd', 'Greenfield')).toBe(true);
  expect(namesLookAlike('ADAEZE NWOSU', 'Greenfield Nursery School')).toBe(false); expect(namesLookAlike('', 'Greenfield')).toBe(false); expect(namesLookAlike('School', 'School')).toBe(false); // only filler words: a person decides
});
it('billing and subaccount references settle with the platform key; a school\'s own Paystack references do not', () => {
  expect(settlesWithPlatform('GB-abc')).toBe(true); expect(settlesWithPlatform(`${SUB_PREFIX}-abc`)).toBe(true); expect(settlesWithPlatform('GF-abc')).toBe(false); expect(settlesWithPlatform('GSabc')).toBe(false);
});
