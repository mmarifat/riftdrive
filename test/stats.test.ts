import { describe, expect, test } from 'bun:test';
import { addToMap, emptyMap, usualRpm } from '../src/track/ratio-map';
import { RecentValues, RECENT_MS } from '../src/track/recent';
import { buckets, byLength, previous, totals, tripCost, weekHours, within } from '../src/track/stats';
import { SPEED_BANDS, TRIP_GAP_MS, TripRecorder, type OpenTrip, type Snapshot, type Trip } from '../src/track/trip';

const T0 = new Date(2026, 10, 18, 8, 50).getTime(); // a Wednesday

/** Feeds the recorder one speed reading and one tick a second. */
function record(speeds: number[], extra: Snapshot = {}): Trip {
  const done: OpenTrip[] = [];
  const recorder = new TripRecorder((t) => done.push(t));
  speeds.forEach((speed, i) => {
    recorder.tick(T0 + i * 1000, { rpm: 1800, speed, fuelRate: 3.6, coolant: 90, ...extra });
    recorder.speedRead(T0 + i * 1000 + 10, speed);
  });
  recorder.tick(T0 + speeds.length * 1000 + TRIP_GAP_MS, { rpm: 0 });
  return done[0]!.trip;
}
const ramp = (from: number, to: number, step: number) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const hold = (speed: number, seconds: number) => new Array<number>(seconds).fill(speed);

describe('what a trip records', () => {
  test('one hard stop is one event, a gentle one is none', () => {
    const hard = record([...hold(60, 60), ...ramp(60, 0, -15), ...hold(0, 5)]);
    expect(hard.events!.map((e) => e.kind)).toEqual(['brake']);
    expect(hard.events![0]!.t).toBeWithin(59, 64);
    expect(hard.stops).toBe(1);
    const gentle = record([...hold(60, 60), ...ramp(60, 0, -5), ...hold(0, 5)]);
    expect(gentle.events ?? []).toHaveLength(0);
    expect(gentle.stops).toBe(1);
  });
  test('two separate hard stops count twice', () => {
    const one = [...ramp(0, 60, 4), ...hold(60, 20), ...ramp(60, 0, -15), ...hold(0, 5)];
    expect(record([...one, ...one]).events!.filter((e) => e.kind === 'brake')).toHaveLength(2);
  });
  test('a lost connection is not mistaken for braking', () => {
    const recorder = new TripRecorder(() => {});
    recorder.tick(T0, { rpm: 1800, speed: 80 });
    recorder.speedRead(T0, 80);
    recorder.tick(T0 + 8000, { rpm: 800, speed: 0 });
    recorder.speedRead(T0 + 8000, 0);
    expect(recorder.open!.trip.events).toBeUndefined();
  });
  test('times a run from standstill, and ignores one that dawdles', () => {
    expect(record([...hold(0, 5), ...ramp(0, 100, 5), ...hold(100, 30)])).toMatchObject({ to60: 12, to100: 20 });
    expect(record([...hold(0, 5), ...ramp(0, 60, 1), ...hold(60, 30)]).to60).toBeUndefined();
  });
  test('splits time by speed, and fuel and time by standing still and cold', () => {
    const trip = record([...hold(0, 60), ...hold(20, 60), ...hold(50, 60), ...hold(80, 60), ...hold(110, 61)], { coolant: 40 });
    expect(trip.bands).toEqual([59, 60, 60, 60, 61]);
    expect(trip.bands!.length).toBe(SPEED_BANDS.length);
    expect(trip.idleLitres).toBeCloseTo((3.6 / 3600) * 59, 6);
    expect(trip.coldSeconds).toBe(300);
  });
});

const make = (changes: Partial<Trip>): Trip => ({
  id: String(changes.startedAt ?? T0), startedAt: T0, endedAt: T0 + 600_000, km: 10, movingSeconds: 540, idleSeconds: 60,
  maxSpeed: 60, maxRpm: 3000, maxCoolant: 90, minVolts: 14, rawLitres: 0.6, ...changes,
});

describe('statistics', () => {
  test('trips without fuel figures do not flatter the average', () => {
    const sum = totals([make({}), make({ rawLitres: 0, km: 100 })], 1.1, null);
    expect(sum).toMatchObject({ trips: 2, km: 110, fuelKm: 10, cost: null });
    expect(sum.litres).toBeCloseTo(0.66, 6);
  });
  test('a trip keeps the price of its own day', () => {
    expect(tripCost(make({ price: 1.5 }), 1, 2)).toBeCloseTo(0.9, 6);
    expect(tripCost(make({}), 1, 2)).toBeCloseTo(1.2, 6);
    expect(tripCost(make({}), 1, null)).toBeNull();
    expect(totals([make({ price: 1.5 }), make({})], 1, 2).cost).toBeCloseTo(2.1, 6);
  });
  test('trips from before version 2 are left out of the driving figures only', () => {
    const sum = totals([make({}), make({ bands: [60, 0, 540, 0, 0], events: [{ t: 3, kind: 'brake' }], coldSeconds: 200 })], 1, null);
    expect(sum).toMatchObject({ km: 20, watchedKm: 10, brakes: 1, accelerations: 0, coldSeconds: 200, watchedSeconds: 600 });
  });
  test('days and months join up without gaps, and the comparison ends where they start', () => {
    for (const [period, count] of [['week', 7], ['month', 30], ['year', 12]] as const) {
      const slots = buckets(period, T0);
      expect(slots).toHaveLength(count);
      slots.slice(1).forEach((slot, i) => expect(slot.from).toBe(slots[i]!.to));
      expect(within([make({})], slots[count - 1]!)).toHaveLength(1);
      expect(previous(period, T0).to).toBe(slots[0]!.from);
    }
  });
  test('a trip over the hour is shared between both hours', () => {
    const week = weekHours([make({ endedAt: T0 + 20 * 60_000 })]);
    expect(week[2]![8]).toBeCloseTo(10, 6);
    expect(week[2]![9]).toBeCloseTo(10, 6);
    expect(week.flat().reduce((a, b) => a + b, 0)).toBeCloseTo(20, 6);
  });
  test('groups by length', () => {
    const groups = byLength([make({ km: 2 }), make({ km: 3 }), make({ km: 40 }), make({ km: 1, rawLitres: 0 })], [3, 10, 30], 1);
    expect(groups.map((g) => g.trips)).toEqual([1, 1, 0, 1]);
  });
});

test('the usual engine speed needs enough driving, then ignores the odd outlier', () => {
  const map = emptyMap();
  for (let i = 0; i < 50; i++) addToMap(map, 62, 2100);
  expect(usualRpm(map, 62)).toBeNull();
  for (let i = 0; i < 50; i++) addToMap(map, 62, 2300);
  addToMap(map, 62, 5200);
  expect(usualRpm(map, 62)).toEqual([2000, 2500]);
  expect(usualRpm(map, 0)).toBeNull();
});

test('small charts keep two minutes, but the range since connecting', () => {
  const recent = new RecentValues();
  recent.add('coolant', T0, 20);
  recent.add('coolant', T0 + 60_000, 60);
  recent.add('coolant', T0 + RECENT_MS + 1, 90);
  expect(recent.get('coolant')!.points.map((p) => p.value)).toEqual([60, 90]);
  expect(recent.get('coolant')).toMatchObject({ low: 20, high: 90 });
});
