// Comparing a webhook signature must not leak, through timing, how many
// leading characters were right. Free of Deno-only code so Vitest tests it.
/** True only when both strings are identical; the loop always runs over the
 *  full expected value, however early the given one differs. */
export function constantTimeEqual(expected: string, given: string): boolean {
  let diff = expected.length ^ given.length;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ (given.charCodeAt(i) || 0);
  }
  return diff === 0;
}
