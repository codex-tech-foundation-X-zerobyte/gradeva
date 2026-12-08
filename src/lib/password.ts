const COMMON = ['password', 'password1', '12345678', '123456789', 'qwerty123', 'iloveyou', 'admin123', 'welcome1'];

/** A reason a new owner password is too weak, or null if it is fine. Pupil PINs and generated passwords do not use this. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 8) return 'Use at least 8 characters.';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'Use both letters and numbers.';
  if (COMMON.includes(pw.toLowerCase())) return 'That password is too easy to guess. Choose another.';
  return null;
}
