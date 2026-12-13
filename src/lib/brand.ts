/** Picks black or white text for a background colour, so a school's own brand colour never makes a button unreadable. */
export function onColor(hex: string): '#FFFFFF' | '#0A1128' {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#FFFFFF';
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Contrast against white is 1.05 / (lum + 0.05); against near-black it is (lum + 0.05) / 0.05.
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.056 ? '#FFFFFF' : '#0A1128';
}

/** First letters of a school or person's name, for avatars and tiles. */
export function initials(name: string, max = 2): string {
  return name.split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w)).map((w) => w[0]).slice(0, max).join('').toUpperCase() || '?';
}
