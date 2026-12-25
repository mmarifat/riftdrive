import { expect, test } from 'bun:test';
import { fuelSlots, speedLine } from '../src/track/live-stats';
import type { Sample } from '../src/track/trip';

const drive = (seconds: number, speed: number, fuel: number): Sample[] =>
  Array.from({ length: seconds / 2 + 1 }, (_, i) => [i * 2, speed, 2000, 88, 14, fuel]);

test('a long trip is averaged down to a light line that ends at the newest moment', () => {
  const line = speedLine(drive(3600, 50, 4));
  expect(line.length).toBeLessThanOrEqual(100);
  expect(line.at(-1)).toEqual({ t: 3600, speed: 50 });
  expect(speedLine([])).toEqual([]);
});

test('fuel slots add up to the whole trip', () => {
  const slots = fuelSlots(drive(1800, 60, 3));
  expect(slots.length).toBe(14);
  expect(slots.reduce((sum, s) => sum + s.km, 0)).toBeCloseTo(30, 5);
  expect(slots.reduce((sum, s) => sum + s.litres, 0)).toBeCloseTo(1.5, 5);
});

test('nothing is invented for the first minute or for time asleep', () => {
  expect(fuelSlots(drive(40, 60, 3))).toEqual([]);
  const asleep = [...drive(120, 60, 3), [1200, 60, 2000, 88, 14, 3] as Sample];
  expect(fuelSlots(asleep).reduce((sum, s) => sum + s.km, 0)).toBeCloseTo(2, 5);
});
