import { Capacitor } from '@capacitor/core';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { Launcher } from '../src/launcher';
import { Model } from '../src/model';
import { MemoryBackend } from '../src/store/backend';
import { fakeAndroid } from './fake-android';
import { SIM_JAZZ, SimCar, SimTransport } from './sim';

const page = { visibilityState: 'visible', handlers: [] as (() => void)[], addEventListener: (_: string, handler: () => void) => void page.handlers.push(handler) };
const before = (globalThis as { document?: unknown }).document;
const models: Model[] = [];
afterEach(async () => {
  for (const model of models.splice(0)) await model.disconnect();
  page.handlers = [];
  (globalThis as { document?: unknown }).document = before ?? { addEventListener() {}, visibilityState: 'visible' };
});

async function ready() {
  (globalThis as { document?: unknown }).document = page;
  const model = new Model(new MemoryBackend());
  models.push(model);
  await model.init();
  const car = new SimCar(SIM_JAZZ);
  const transports: SimTransport[] = [];
  await model['open'](() => {
    const transport = new SimTransport({ car, replyMs: 1, startupMs: 4 });
    transports.push(transport);
    return transport;
  });
  const until = async (check: () => boolean) => {
    const deadline = Date.now() + 5000;
    while (!check()) {
      if (Date.now() > deadline) throw new Error('Timed out');
      await Bun.sleep(5);
    }
  };
  const isLive = () => model.session?.state === 'live';
  await until(isLive);
  const turnOff = async () => {
    car.ignition = false;
    car.engineRunning = false;
    await until(() => model.session?.state === 'waiting');
  };
  /** Lets this many minutes pass without waiting for them. */
  const pass = (minutes: number) => {
    for (let i = 0; i < minutes; i++) model['tick'](model['lastTick'] + 60_000);
  };
  const commands = () => transports.flatMap((t) => t.seen).length;
  const show = (state: 'visible' | 'hidden') => {
    page.visibilityState = state;
    for (const handler of page.handlers) handler();
  };
  return { model, car, transports, until, isLive, turnOff, pass, commands, show };
}

describe('letting the adapter sleep', () => {
  test('ten minutes after the ignition goes off nothing is sent any more, until someone is back', async () => {
    const { model, car, transports, until, isLive, turnOff, pass, commands } = await ready();
    await turnOff();
    pass(9);
    expect(model.isResting).toBe(false);
    pass(2);
    expect(model.isResting).toBe(true);
    expect(model.session).toBeNull();
    await model['stopping'];
    await Bun.sleep(20);
    const sent = commands();
    await Bun.sleep(1300); // it asked every second before
    expect(commands()).toBe(sent);
    await expect(transports.at(-1)!.write('ATI\r')).rejects.toThrow();

    car.ignition = true;
    car.engineRunning = true;
    model.wake();
    model.wake();
    await until(isLive);
    expect(model.isResting).toBe(false);
    expect(transports).toHaveLength(2);
  }, 15000);

  test('a running engine, and using the app, both keep the connection', async () => {
    const { model, isLive, turnOff, pass } = await ready();
    pass(30);
    expect(isLive()).toBe(true);
    await turnOff();
    for (let i = 0; i < 4; i++) {
      pass(8);
      model.wake();
    }
    expect(model.isResting).toBe(false);
  }, 15000);

  test('a night on standby or a corrected clock does not use up the ten minutes at once', async () => {
    const { model, turnOff } = await ready();
    await turnOff();
    model['tick'](model['lastTick'] + 9 * 3600_000);
    expect(model.isResting).toBe(false);
    model['tick'](model['lastTick'] - 24 * 3600_000);
    expect(model['idleMs']).toBeLessThan(120_000);
  }, 15000);

  test('waiting for the key to clear codes is never cut short', async () => {
    const { model, turnOff } = await ready();
    await model.clearCodes();
    expect(model.clearing).not.toBeNull();
    await turnOff();
    model['idleMs'] = 3600_000;
    model['tick'](Date.now());
    expect(model.isResting).toBe(false);
  }, 15000);

  test('stopping by hand, or a new connection, is not undone by a tap', async () => {
    const { model, turnOff, pass } = await ready();
    await turnOff();
    pass(11);
    expect(model.isResting).toBe(true);
    await model.disconnect();
    model.wake();
    await Bun.sleep(20);
    expect(model.session).toBeNull();
    expect(model.isResting).toBe(false);
  }, 15000);

  test('an iPhone lets go when the app is left and carries on with the same trip when it is back', async () => {
    const platform = spyOn(Capacitor, 'getPlatform').mockReturnValue('ios');
    try {
      const { model, until, isLive, transports, show } = await ready();
      const now = Date.now();
      for (let s = 0; s <= 120; s++) model.recorder.tick(now - 120_000 + s * 1000, { speed: 60, rpm: 1800 });
      const trip = model.recorder.open!.trip.id;
      show('hidden');
      expect(model.isResting).toBe(true);
      await model['stopping'];
      show('visible');
      await until(() => model.session !== null);
      expect(model.isLinked).toBe(true); // the dashboard stays, instead of the start screen
      await until(isLive);
      expect(model.recorder.open?.trip.id).toBe(trip);
      expect(transports).toHaveLength(2);
    } finally {
      platform.mockRestore();
    }
  }, 15000);

  test('a head unit keeps recording behind a map', async () => {
    const platform = spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    try {
      const { model, isLive, show } = await ready();
      show('hidden');
      expect(model.isResting).toBe(false);
      expect(isLive()).toBe(true);
    } finally {
      platform.mockRestore();
    }
  }, 15000);

  test('the head unit waking up reaches the app', async () => {
    const { plugin, send } = fakeAndroid();
    const launcher = new Launcher(plugin);
    let woken = 0;
    launcher.onResumed = () => void woken++;
    await launcher.start();
    send('resumed');
    expect(woken).toBe(1);
  });
});
