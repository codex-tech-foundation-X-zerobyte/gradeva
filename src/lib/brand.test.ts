import { describe, expect, it } from 'vitest';
import { actionColours, contrastRatio, initials } from './brand';

describe('actionColours', () => {
  it('keeps Gradeva blue exact and pulls a navy school brand toward it, so inside matches outside', () => {
    expect(actionColours('#1553E8')!.light).toBe('#1553E8');
    const navy = actionColours('#1E3A8A')!.light;
    expect(navy).not.toBe('#1E3A8A');
    expect(contrastRatio(navy, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
  });

  it('darkens a pale brand colour until white text on it is readable', () => {
    for (const pale of ['#FFF3B0', '#F5F5F5', '#FFFFFF', '#F2B705', '#A8E6CF']) {
      const { light } = actionColours(pale)!;
      expect(contrastRatio(light, '#FFFFFF'), pale).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps the hue of a pale colour rather than turning it grey', () => {
    const { light } = actionColours('#FFF3B0')!;
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(light.slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(b); expect(g).toBeGreaterThan(b); // still a yellow-brown, not a grey
  });

  it('lightens a very dark brand colour on the dark theme so the dark button text can be read', () => {
    for (const dark of ['#0A0A30', '#000000', '#1E3A8A', '#1553E8', '#FFF3B0']) {
      const { dark: onDark } = actionColours(dark)!;
      expect(contrastRatio(onDark, '#071033'), dark).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(onDark, '#111832'), dark).toBeGreaterThanOrEqual(3); // and the button itself stands out from the dark panel (3 to 1 is the bar for a shape)
    }
  });

  it('accepts three-digit colours and ignores case and spaces', () => {
    expect(actionColours(' #fff ')!.light).toBe(actionColours('#FFFFFF')!.light);
  });

  it('returns null for something that is not a colour, so the built-in colours stay', () => {
    expect(actionColours('blue')).toBeNull();
    expect(actionColours('')).toBeNull();
    expect(actionColours('#12345')).toBeNull();
  });
});

describe('contrastRatio', () => {
  it('is 21 for black on white, 1 for the same colour, and ignores order', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 0);
    expect(contrastRatio('#336699', '#336699')).toBeCloseTo(1, 5);
    expect(contrastRatio('#336699', '#FFFFFF')).toBeCloseTo(contrastRatio('#FFFFFF', '#336699'), 5);
  });
});

describe('initials', () => {
  it('takes the first letters of the first two words and skips symbols', () => {
    expect(initials('Greenfield Nursery and Primary School')).toBe('GN');
    expect(initials('St. Mary & Sons', 3)).toBe('SMS');
    expect(initials('   ')).toBe('?');
  });
});
