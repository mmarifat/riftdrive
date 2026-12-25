import { describe, expect, test } from 'bun:test';
import { fuelRate } from '../src/obd/fuel';
import { MemoryBackend } from '../src/store/backend';
import { Store } from '../src/store/store';
import { AlertWatch, limitsFor } from '../src/track/alerts';
import { calibration, DEFAULT_SERVICE, dueState, firstLimit, tankEconomies, type FillUp } from '../src/track/care';
import { TRIP_GAP_MS, TripRecorder, type OpenTrip, type Trip } from '../src/track/trip';
import { serialCandidates } from '../src/transport/ble';

const T0 = 1_800_000_000_000;

function drive(recorder: TripRecorder, from: number, seconds: number, speed: number) {
  for (let s = 0; s <= seconds; s++) recorder.tick(from + s * 1000, { speed, rpm: 1800, coolant: 88, volts: 13.9, fuelRate: 4 });
  return from + seconds * 1000;
}

describe('trips', () => {
  test('distance, time and fuel add up', () => {
    const done: OpenTrip[] = [];
    const recorder = new TripRecorder((t) => done.push(t));
    const end = drive(recorder, T0, 600, 60);
    recorder.tick(end + TRIP_GAP_MS, { rpm: 0 });
    expect(done).toHaveLength(1);
    expect(done[0]!.trip.km).toBeCloseTo(10, 5);
    expect(done[0]!.trip.movingSeconds).toBe(600);
    expect(done[0]!.trip.rawLitres).toBeCloseTo(4 / 6, 5);
    expect(done[0]!.trip.endedAt).toBe(end);
  });
  test('a short fuel stop stays one trip, a long one splits it', () => {
    const done: OpenTrip[] = [];
    const recorder = new TripRecorder((t) => done.push(t));
    let end = drive(recorder, T0, 60, 60);
    recorder.tick(end + 60_000, {});
    end = drive(recorder, end + 120_000, 60, 60);
    expect(done).toHaveLength(0);
    drive(recorder, end + TRIP_GAP_MS + 1000, 60, 60);
    expect(done).toHaveLength(1);
    expect(done[0]!.trip.km).toBeCloseTo(2, 5);
  });
  test('time asleep adds no distance', () => {
    const recorder = new TripRecorder(() => {});
    const end = drive(recorder, T0, 60, 60);
    recorder.tick(end + 120_000, { speed: 60, rpm: 1800 });
    expect(recorder.open!.trip.km).toBeCloseTo(1, 5);
  });
  test('a trip cut off by the ignition is kept at the next start', () => {
    const recorder = new TripRecorder(() => {});
    const end = drive(recorder, T0, 120, 60);
    const saved = JSON.parse(JSON.stringify(recorder.open)) as OpenTrip;
    const done: OpenTrip[] = [];
    const later = new TripRecorder((t) => done.push(t));
    later.restore(saved, end + 8 * 3_600_000);
    expect(done[0]!.trip.km).toBeCloseTo(2, 5);
    expect(later.open).toBeNull();
    later.restore(saved, end + 30_000);
    expect(later.open).not.toBeNull();
  });
});

test('fuel estimate is believable for this engine', () => {
  const idle = fuelRate(1.339, { rpm: 750, mapKpa: 30, intakeC: 30 })!;
  expect(idle).toBeGreaterThan(0.3);
  expect(idle).toBeLessThan(1.2);
  const cruise = fuelRate(1.339, { rpm: 2300, mapKpa: 55, intakeC: 25 })!; // about 90 km/h
  expect((cruise / 90) * 100).toBeGreaterThan(3.5);
  expect((cruise / 90) * 100).toBeLessThan(7);
  expect(fuelRate(1.339, { rpm: 2000 })).toBeNull();
  expect(fuelRate(1.339, { rpm: 0, mapKpa: 101 })).toBe(0);
});

describe('care', () => {
  const oil = { ...DEFAULT_SERVICE[0]!, lastKm: 100_000, lastAt: T0 };
  test('whichever limit comes first decides', () => {
    expect(dueState(oil, 104_000, T0 + 86_400_000).level).toBe('ok');
    expect(dueState(oil, 109_500, T0).level).toBe('soon');
    expect(dueState(oil, 110_000, T0).level).toBe('due');
    expect(dueState(oil, 101_000, T0 + 370 * 86_400_000).level).toBe('due');
    expect(dueState(DEFAULT_SERVICE[0]!, 104_000, T0).level).toBe('unknown');
  });

  test('the start screen shows the limit reached first', () => {
    const DAY = 86_400_000;
    const shown = (km: number, days: number) => {
      const due = dueState(oil, km, T0 + days * DAY);
      const first = firstLimit(oil, due);
      expect(first.level).toBe(due.level);
      return first.kmLeft !== null && first.daysLeft !== null ? 'both' : first.kmLeft !== null ? 'distance' : 'time';
    };
    expect(shown(108_000, 60)).toBe('distance');
    expect(shown(102_000, 300)).toBe('time');
    // Over in one way only: that is the one to show.
    expect(shown(111_000, 60)).toBe('distance');
    expect(shown(101_000, 400)).toBe('time');
    const brakes = { ...DEFAULT_SERVICE.find((i) => i.id === 'brake')!, lastKm: 100_000, lastAt: T0 };
    const due = dueState(brakes, 104_000, T0);
    expect(firstLimit(brakes, due)).toEqual(due);
  });
  const fill = (id: string, km: number, litres: number, full = true): FillUp => ({ id, at: T0 + km * 1000, km, litres, cost: null, full });
  test('part fills count towards the next full tank', () => {
    const tanks = tankEconomies([fill('a', 1000, 30), fill('b', 1200, 10, false), fill('c', 1500, 20)]);
    expect(tanks).toHaveLength(1);
    expect(tanks[0]).toMatchObject({ km: 500, litres: 30 });
  });
  test('calibrates only when nearly the whole tank was recorded', () => {
    const fills = [fill('a', 1000, 30), fill('b', 1500, 30)];
    const trip = (km: number, rawLitres: number) =>
      ({ startedAt: T0 + 1_100_000, endedAt: T0 + 1_400_000, km, rawLitres }) as Trip;
    expect(calibration(fills, [trip(490, 25)])).toBeCloseTo(1.2, 5);
    expect(calibration(fills, [trip(300, 15)])).toBeNull();
  });
});

describe('warnings', () => {
  test('need to persist, then clear', () => {
    const watch = new AlertWatch(limitsFor('Honda'));
    expect(watch.check(T0, { rpm: 2000, coolant: 114 })).toHaveLength(0);
    expect(watch.check(T0 + 5000, { rpm: 2000, coolant: 114 })[0]).toMatchObject({ id: 'overheat', level: 'critical' });
    expect(watch.check(T0 + 6000, { rpm: 2000, coolant: 96 })).toHaveLength(0);
  });
  test('light-load charging is not flagged', () => {
    const watch = new AlertWatch(limitsFor('Honda'));
    for (let s = 0; s < 600; s++) expect(watch.check(T0 + s * 1000, { rpm: 800, volts: 12.5, coolant: 90 })).toHaveLength(0);
  });
  test('missing readings raise nothing', () => {
    expect(new AlertWatch(limitsFor('Honda')).check(T0, {})).toHaveLength(0);
  });
});

test('a file damaged by a power cut falls back to the spare', async () => {
  const backend = new MemoryBackend();
  const store = new Store(backend);
  await store.save('trips', [1, 2, 3]);
  await backend.write('trips', '[1,2');
  expect(await store.load<number[]>('trips')).toEqual([1, 2, 3]);
});

test('Bluetooth service choice: Vgate first, housekeeping never', () => {
  const props = { read: false, write: false, writeWithoutResponse: false, notify: false, indicate: false, broadcast: false, authenticatedSignedWrites: false };
  const make = (uuid: string, ...c: object[]) => ({ uuid, characteristics: c.map((p, i) => ({ uuid: `${uuid}-${i}`, descriptors: [], properties: { ...props, ...p } })) });
  const both = { write: true, notify: true };
  const pairs = serialCandidates([
    make('00001800-0000-1000-8000-00805f9b34fb', both),
    make('0000abcd-0000-1000-8000-00805f9b34fb', both),
    make('000018f0-0000-1000-8000-00805f9b34fb', { notify: true }, { writeWithoutResponse: true }),
    make('e7810a71-73ae-499d-8c15-faa9aef0c3f2', both),
  ]);
  expect(pairs.map((p) => p.service.slice(0, 8))).toEqual(['e7810a71', '000018f0', '0000abcd']);
  expect(pairs[1]).toMatchObject({ withResponse: false, write: '000018f0-0000-1000-8000-00805f9b34fb-1' });
});
