import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// The server function keeps its own copy of the login-address rules. They must never drift apart.
it('server and app build login addresses with the same code', () => {
  const a = readFileSync('src/lib/identity.ts', 'utf8');
  const b = readFileSync('supabase/functions/_shared/identity.ts', 'utf8');
  expect(b).toBe(a);
});
