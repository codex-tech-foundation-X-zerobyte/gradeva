type Rgb = [number, number, number];

function parseHex(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

const toHex = (c: Rgb) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb;
const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** WCAG contrast ratio between two colours (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const [x, y] = [parseHex(a), parseHex(b)];
  if (!x || !y) return 1;
  const [hi, lo] = [Math.max(luminance(x), luminance(y)), Math.min(luminance(x), luminance(y))];
  return (hi + 0.05) / (lo + 0.05);
}

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
/** What the dark theme paints behind panels and what its action button carries as text (see tokens.css). */
const DARK_ON_ACTION = '#071033';

/**
 * A school can pick any colour for its brand, including a pale yellow or a near-black. The brand colour is used as the
 * button colour, so this moves it just far enough to stay usable and leaves a sensible colour alone:
 * light = the colour a button is filled with on a white page, with white text on it (at least 4.5 to 1 against white);
 * dark = the colour on the dark page, with dark text on it (at least 4.5 to 1 against that text).
 * Returns null when the colour cannot be read, so the built-in colours stay.
 */
export function actionColours(brand: string): { light: string; dark: string } | null {
  const parsed = parseHex(brand);
  if (!parsed) return null;
  // Inside must match the outside: a navy/near-black brand is pulled halfway to Gradeva blue, so it can
  // no longer turn the whole app navy-dead. A normal school colour keeps its hue. Tile/logo keep the raw brand.
  const base = contrastRatio(toHex(parsed), '#FFFFFF') > 7 ? mix(parsed, [0x15, 0x53, 0xE8], 0.5) : parsed;
  let light = base;
  for (let t = 0; t <= 1 && contrastRatio(toHex(light), '#FFFFFF') < 4.5; t += 0.02) light = mix(base, BLACK, t);
  let dark = mix(base, WHITE, 0.28);
  for (let t = 0.28; t <= 1 && contrastRatio(toHex(dark), DARK_ON_ACTION) < 4.5; t += 0.02) dark = mix(base, WHITE, t);
  return { light: toHex(light), dark: toHex(dark) };
}

/** First letters of a school or person's name, for avatars and tiles. */
export function initials(name: string, max = 2): string {
  return name.split(/\s+/).filter((w) => /^[\p{L}\p{N}]/u.test(w)).map((w) => w[0]).slice(0, max).join('').toUpperCase() || '?';
}
