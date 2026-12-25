import { describe, expect, test } from 'bun:test';
import { fitting } from '../src/ui/parts';
import { arcFor } from '../src/ui/ribbon';

const numbers = (path: string): number[] => path.match(/-?[\d.]+(?:e-?\d+)?|NaN|Infinity/g)!.map(Number);

describe('the rev ribbon', () => {
  // A head unit, an iPhone upright and on its side, a very low room and a tall one.
  for (const [width, height] of [[490, 303], [365, 215], [420, 150], [600, 60], [240, 500]] as const) {
    test(`stays inside ${width} by ${height}`, () => {
      const arc = arcFor(width, height);
      const all = numbers(arc.band(0, 1) + arc.across(1, 4) + arc.outside(0, 1, 10));
      expect(all.every(Number.isFinite)).toBe(true);
      const [xs, ys] = [all.filter((_, i) => i % 2 === 0), all.filter((_, i) => i % 2 === 1)];
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...xs)).toBeLessThanOrEqual(width);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...ys)).toBeLessThanOrEqual(height);
    });
  }

  test('widens from the start to the red', () => {
    const { thickness } = arcFor(490, 303);
    const steps = Array.from({ length: 11 }, (_, i) => thickness(i / 10));
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(steps[0]).toBeGreaterThan(5);
  });

  test('draws every engine speed, also the smallest', () => {
    const arc = arcFor(490, 303);
    for (let rpm = 0; rpm <= 8000; rpm += 7) expect(arc.band(0, rpm / 8000)).not.toContain('NaN');
  });
});

describe('the speed beside other things', () => {
  test('gives every digit the room of a 0 at any text size, never a fixed one', async () => {
    const css = await Bun.file(new URL('../src/ui/styles.css', import.meta.url)).text();
    const rules = css.match(/\.figures-row[^{]*\{[^}]*\}/g)!;
    expect(rules.filter((rule) => /[^-]width:/.test(rule))).toEqual([]);
    expect(rules.some((rule) => rule.includes("::after { content: '0'"))).toBe(true);
  });
  test('keeps its size where it fits and shrinks where a device enlarges the text', () => {
    expect(fitting(408, 0, 371)).toBe(1);
    const wide = 371 * 1.3;
    expect(wide * fitting(408, 0, wide)).toBeLessThanOrEqual(400);
    // The unit beside it does not shrink along.
    expect(60 + wide * fitting(480, 60, wide)).toBeLessThanOrEqual(480);
  });
  test('never disappears before the screen is laid out', () => {
    expect(fitting(0, 0, 300)).toBe(0.3);
    expect(fitting(400, 0, 0)).toBe(1);
  });
});
