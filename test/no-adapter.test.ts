import { afterEach, expect, test } from 'bun:test';
import { Model } from '../src/model';
import { MemoryBackend } from '../src/store/backend';
import { FIRST_CAR } from '../src/track/cars';
import { SIM_GOLF, SIM_JAZZ, SimCar, SimTransport, type SimSpec } from './sim';

(globalThis as { document?: unknown }).document ??= { addEventListener() {}, visibilityState: 'visible' };

const MINUTES = 60_000;
let model: Model;
let tries = 0;
/** What is plugged in: a car, or nothing. */
let car: SimCar | null = null;
let transport: SimTransport | null = null;

afterEach(() => model.disconnect());

async function until(check: () => boolean, ms = 4000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');
    await Bun.sleep(5);
  }
}

async function open(spec: SimSpec | null) {
  model = new Model(new MemoryBackend());
  await model.init();
  tries = 0;
  car = spec && new SimCar(spec);
  await look();
}

const look = () =>
  model['open'](() => {
    tries++;
    transport = new SimTransport({ car: car ?? new SimCar(), replyMs: 1, startupMs: 4 });
    if (!car) transport.connect = () => Promise.reject(new Error('Android-Vlink is out of reach.'));
    return transport;
  });

test('a missing adapter blocks nothing: cars can be switched and deleted meanwhile', async () => {
  await open(SIM_JAZZ);
  await until(() => model.session?.state === 'live');
  car = new SimCar(SIM_GOLF);
  await look();
  await until(() => model.session?.state === 'live');
  expect(model.isLinked).toBe(true);

  car = null;
  await look();
  await until(() => model.session?.state === 'retrying');
  expect(model.isLinked).toBe(false);
  expect(model.session?.problem).toBe('Android-Vlink is out of reach.');
  await model.selectCar(FIRST_CAR);
  expect(model.car.name).toBe('2006 Honda Jazz');
  await model.deleteCar();
  expect(model.cars).toHaveLength(1);
  expect(model.car.name).not.toContain('Jazz');
  // Otherwise the car just deleted could come back halfway.
  expect(model.session).toBeNull();
});

test('coming back to the app tries again at once', async () => {
  await open(null);
  await until(() => model.session?.state === 'retrying');
  expect(tries).toBe(1);
  car = new SimCar(SIM_JAZZ);
  model.session!.hurry();
  // The usual wait is two seconds.
  await until(() => model.session?.state === 'live', 1500);
  expect(tries).toBe(2);
});

test('the screen may sleep three minutes after the car last answered', async () => {
  await open(null);
  const now = Date.now();
  expect(model['isAwake']).toBe(true);
  model['tick'](now + 2 * MINUTES);
  expect(model['isAwake']).toBe(true);
  model['tick'](now + 4 * MINUTES);
  expect(model['isAwake']).toBe(false);

  car = new SimCar(SIM_JAZZ);
  model.session!.hurry();
  await until(() => model.session?.state === 'live');
  model['tick'](Date.now());
  expect(model['isAwake']).toBe(true);
  await model.disconnect();
  expect(model['isAwake']).toBe(false);
});

test('a short gap keeps the driving screen, a long one returns to the start', async () => {
  await open(SIM_JAZZ);
  await until(() => model.session?.state === 'live');
  model['tick'](Date.now());
  car = null;
  transport!.drop();
  await until(() => model.session?.state === 'retrying');
  expect(model.isLinked).toBe(true);
  model['awakeUntil'] = Date.now() - 1;
  expect(model.isLinked).toBe(false);
});
