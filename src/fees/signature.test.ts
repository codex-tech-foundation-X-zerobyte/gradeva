import { expect, it } from 'vitest';
import { constantTimeEqual } from '../../supabase/functions/_shared/signature';

it('webhook signatures match only when identical', () => {
  const sig = 'a'.repeat(128);
  expect(constantTimeEqual(sig, sig)).toBe(true);
  expect(constantTimeEqual(sig, 'b' + 'a'.repeat(127))).toBe(false);
  expect(constantTimeEqual(sig, 'a'.repeat(127) + 'b')).toBe(false);
  expect(constantTimeEqual(sig, '')).toBe(false);
  expect(constantTimeEqual(sig, 'a'.repeat(64))).toBe(false);
  expect(constantTimeEqual(sig, 'a'.repeat(129))).toBe(false);
  expect(constantTimeEqual('', '')).toBe(true);
});
