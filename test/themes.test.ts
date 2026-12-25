import { describe, expect, test } from 'bun:test';
import { THEMES, themeFor } from '../src/ui/themes';
import type { Settings } from '../src/model';

const channel = (hex: string, i: number): number => {
  const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const light = (hex: string): number => 0.2126 * channel(hex, 0) + 0.7152 * channel(hex, 1) + 0.0722 * channel(hex, 2);
const contrast = (a: string, b: string): number => {
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

const mix = (over: string, under: string, part: number): string =>
  `#${[1, 3, 5].map((i) => Math.round(parseInt(over.slice(i, i + 2), 16) * part + parseInt(under.slice(i, i + 2), 16) * (1 - part)).toString(16).padStart(2, '0')).join('')}`;

describe.each(THEMES)('$name', ({ scheme, colours: c }) => {
  test('text can be read on every surface', () => {
    const weak: string[] = [];
    const need = (name: string, ratio: number, floor: number) => {
      if (ratio < floor) weak.push(`${name} ${ratio.toFixed(2)} < ${floor}`);
    };
    for (const surface of ['ground', 'panel', 'raised'] as const) {
      need(`ink on ${surface}`, contrast(c.ink, c[surface]), 7);
      need(`soft on ${surface}`, contrast(c.soft, c[surface]), 4.5);
    }
    for (const surface of ['ground', 'panel'] as const) {
      for (const state of ['good', 'warn', 'bad'] as const) need(`${state} on ${surface}`, contrast(c[state], c[surface]), 4.5);
      for (const mark of ['trace', 'zone'] as const) need(`${mark} on ${surface}`, contrast(c[mark], c[surface]), 3);
    }
    for (const surface of ['field', 'over'] as const) need(`ink on ${surface}`, contrast(c.ink, c[surface]), 4.5);
    // Panels are glass: white over the light on the paint at its brightest is the worst a text can meet.
    const glass = (hex: string) => mix('#ffffff', hex, scheme === 'day' ? 0.55 : 0.09);
    for (const light of ['sheen', 'reflection'] as const) {
      for (const [where, surface] of [[light, c[light]], [`glass over ${light}`, glass(c[light])]] as const) {
        need(`ink on ${where}`, contrast(c.ink, surface), 5.5);
        need(`soft on ${where}`, contrast(c.soft, surface), 4.5);
        need(`trace on ${where}`, contrast(c.trace, surface), 3);
      }
    }
    need('ground on trace', contrast(c.ground, c.trace), 4.5);
    need('trace on field', contrast(c.trace, c.field), 3);
    need('red strip text', contrast('#ffffff', '#b3261e'), 4.5);
    expect(weak).toEqual([]);
  });

  test('light themes are light and dark ones dark', () => {
    expect(light(c.ground) > 0.5).toBe(scheme === 'day');
  });
});

test('a theme this version does not know falls back to the first', () => {
  const s = { dayTheme: 'glacier', nightTheme: 'gone' } as Settings;
  expect(themeFor('day', s).id).toBe('glacier');
  expect(themeFor('night', s).scheme).toBe('night');
  expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
});

test('colours picked in an earlier version become the closest of the new ones', () => {
  const s = { dayTheme: 'emerald', nightTheme: 'emerald-night' } as Settings;
  expect([themeFor('day', s).id, themeFor('night', s).id]).toEqual(['sand', 'racing-green']);
});
