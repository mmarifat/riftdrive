import { afterEach, describe, expect, test } from 'bun:test';
import { Model } from '../src/model';
import { MemoryBackend } from '../src/store/backend';
import { FIRST_CAR } from '../src/track/cars';
import { SIM_GOLF, SIM_JAZZ, SIM_NAMELESS, SimCar, SimTransport, type SimSpec } from './sim';

(globalThis as { document?: unknown }).document ??= { addEventListener() {}, visibilityState: 'visible' };

const models: Model[] = [];
afterEach(async () => {
  for (const model of models.splice(0)) await model.disconnect();
});

async function start(backend = new MemoryBackend()) {
  const model = new Model(backend);
  models.push(model);
  await model.init();
  return { model, backend };
}

async function plugInto(model: Model, spec: SimSpec) {
  await model['open'](() => new SimTransport({ car: new SimCar(spec), replyMs: 1, startupMs: 4 }));
  const deadline = Date.now() + 4000;
  while (model.session?.state !== 'live') {
    if (Date.now() > deadline) throw new Error('Timed out');
    await Bun.sleep(5);
  }
}

test('moving the adapter between cars switches records, and back again', async () => {
  const { model, backend } = await start();
  await plugInto(model, SIM_JAZZ);
  expect(model.car.name).toBe('2006 Honda Jazz');
  model.setOdometer(148_000);
  await model.readCodes();

  await plugInto(model, SIM_GOLF);
  expect(model.car.name).toBe('2007 Volkswagen');
  expect(model.odometer).toBeNull();
  expect(model.records.scans).toHaveLength(0);
  model.setOdometer(90_000);
  model.changeCar({ name: 'Golf', named: true });

  await plugInto(model, SIM_JAZZ);
  expect(model.cars).toHaveLength(2);
  expect(model.odometer).toBe(148_000);
  expect(model.records.scans[0]!.stored).toEqual(['P0135']);
  await model.disconnect();
  await model['store']['queue'];

  const { model: reopened } = await start(backend);
  expect(reopened.car.name).toBe('2006 Honda Jazz');
  await reopened.selectCar(reopened.cars.find((c) => c.name === 'Golf')!.id);
  expect(reopened.odometer).toBe(90_000);
});

test('an open trip ends in the car that drove it', async () => {
  const { model } = await start();
  await plugInto(model, SIM_JAZZ);
  const jazz = model.car.id;
  const now = Date.now();
  for (let s = 0; s <= 300; s++) model.recorder.tick(now + s * 1000, { speed: 60, rpm: 1800 });
  await plugInto(model, SIM_GOLF);
  expect(model.records.trips).toHaveLength(0);
  await model.disconnect();
  await model.selectCar(jazz);
  expect(model.records.trips).toHaveLength(1);
  expect(await model.loadSamples(model.records.trips[0]!.id)).not.toBeNull();
});

test('a car without a VIN is named once and recognised after', async () => {
  const { model } = await start();
  await plugInto(model, SIM_NAMELESS);
  expect(model.message).toContain('Name it under Setup');
  expect(model.needsEngineSize).toBe(true);
  model.changeCar({ name: 'Honda Jazz', named: true, engineLitres: 1.4 });
  expect(model.needsEngineSize).toBe(false);
  await plugInto(model, SIM_GOLF);
  await plugInto(model, SIM_NAMELESS);
  expect(model.car.name).toBe('Honda Jazz');
  expect(model.cars).toHaveLength(2);
});

test('records from version 1.0 become the first car’s', async () => {
  const backend = new MemoryBackend();
  await backend.write('odometer', JSON.stringify({ km: 120_000, at: 1 }));
  await backend.write('settings', JSON.stringify({ engine: 'l15a', fuelFactor: 1.1, distance: 'km' }));
  const { model } = await start(backend);
  expect(model.car).toMatchObject({ id: FIRST_CAR, engineLitres: 1.497, fuelFactor: 1.1 });
  await plugInto(model, SIM_JAZZ);
  expect(model.odometer).toBe(120_000);
  expect(model.car).toMatchObject({ name: '2006 Honda Jazz', engineLitres: 1.497 });
});

test('a backup goes to its own car on the other device', async () => {
  const { model: phone } = await start();
  await plugInto(phone, SIM_JAZZ);
  phone.setOdometer(148_000);
  const backup = phone.backup();

  const { model: headUnit } = await start();
  await plugInto(headUnit, SIM_GOLF);
  headUnit.setOdometer(90_000);
  await expect(headUnit.restore(backup)).rejects.toThrow('This backup is for 2006 Honda Jazz');
  await headUnit.disconnect();
  await headUnit.restore(backup);
  expect(headUnit.car.name).toBe('2006 Honda Jazz');
  expect(headUnit.odometer).toBe(148_000);
  await headUnit.selectCar(FIRST_CAR);
  expect(headUnit.odometer).toBe(90_000);
  await expect(headUnit.restore('{}')).rejects.toThrow('not a RiftDrive backup');
  // Backups made by version 1.0 do not say which car they belong to.
  await headUnit.restore(JSON.stringify({ app: 'jazz-dash', version: 1, records: JSON.parse(backup).records }));
  expect(headUnit.cars).toHaveLength(2);
});

test('deleting a car removes only its records', async () => {
  const { model } = await start();
  await plugInto(model, SIM_JAZZ);
  model.setOdometer(148_000);
  await plugInto(model, SIM_GOLF);
  model.setOdometer(90_000);
  await model.disconnect();
  await model.deleteCar();
  expect(model.car.name).toBe('2006 Honda Jazz');
  expect(model.odometer).toBe(148_000);
  await model.deleteCar();
  expect(model.car.name).toBe('My car');
  expect(model.odometer).toBeNull();
});

test('one code can be dealt with, undone, kept through a restart and noticed when it returns', async () => {
  const { model, backend } = await start();
  await plugInto(model, { ...SIM_JAZZ, stored: ['P0135', 'P0420'], pending: [] });
  await model.readCodes();
  expect(model.openCodes).toEqual(['P0135', 'P0420']);
  model.setHandled('P0135', true);
  expect(model.openCodes).toEqual(['P0420']);
  model.setHandled('P0135', false);
  expect(model.openCodes).toEqual(['P0135', 'P0420']);
  model.setHandled('P0135', true);
  await Bun.sleep(2);
  await model.readCodes();
  expect(model.records.scans[0]!.stored).toEqual(['P0135', 'P0420']);
  expect(model.openCodes).toEqual(['P0420']);
  const backup = model.backup();

  await model.disconnect();
  await model['store']['queue'];
  const { model: reopened } = await start(backend);
  expect(reopened.openCodes).toEqual(['P0420']);

  const { model: other } = await start();
  await other.restore(backup);
  expect(other.openCodes).toEqual(['P0420']);

  // This fault was never repaired, so the car reports it again right after clearing.
  const car = new SimCar({ ...SIM_JAZZ, stored: ['P0135'], pending: [] });
  car.engineRunning = false;
  await reopened['open'](() => new SimTransport({ car, replyMs: 1, startupMs: 4 }));
  while (reopened.session?.state !== 'live') await Bun.sleep(5);
  await reopened.clearCodes();
  expect(reopened.records.scans[0]).toMatchObject({ kind: 'cleared', stored: [], pending: ['P0135'] });
  expect(reopened.markOn('P0135')).toMatchObject({ returned: true });
});

test('a backup from before codes could be marked still loads', async () => {
  const { model } = await start();
  await plugInto(model, SIM_JAZZ);
  await model.readCodes();
  const { handled, ...records } = JSON.parse(model.backup()).records;
  expect(handled).toEqual([]);
  model.setHandled('P0135', true);
  await model.restore(JSON.stringify({ app: 'car-dash', version: 2, records }));
  expect(model.openCodes).toEqual([]);
});

test('warns above the chosen speed, judged by the number on the screen', async () => {
  const { model, backend } = await start();
  const car = new SimCar(SIM_JAZZ);
  let speed = 50;
  const live = car.live.bind(car);
  car.live = (pid) => (pid === 0x0d ? [speed] : live(pid));
  await model['open'](() => new SimTransport({ car, replyMs: 1, startupMs: 4 }));
  const settle = async (at: number) => {
    speed = at;
    const deadline = Date.now() + 4000;
    while (model.live('speed') !== at) {
      if (Date.now() > deadline) throw new Error('Timed out');
      await Bun.sleep(5);
    }
    return model.isSpeeding;
  };
  model.change({ distance: 'km' });
  expect(await settle(120)).toBe(false);
  model.setSpeedLimit(50);
  expect(await settle(50)).toBe(false);
  expect(await settle(51)).toBe(true);
  expect(await settle(49)).toBe(false);
  // 30 mph is 48.28 km/h. The car only sends whole km/h, and 49 still shows as 30.
  model.change({ distance: 'mi' });
  model.setSpeedLimit(30 * 1.609344);
  expect(await settle(48)).toBe(false);
  expect(await settle(49)).toBe(false);
  expect(await settle(50)).toBe(true);
  model.setSpeedLimit(null);
  expect(model.isSpeeding).toBe(false);
  expect(await settle(90)).toBe(false);
  model.setSpeedLimit(80);
  await model['store']['queue'];
  expect((await start(backend)).model.settings.speedLimit).toBe(80);
}, 15000);

describe('clearing codes while turning the key', () => {
  async function ready(tweak: (car: SimCar) => void = () => {}) {
    const { model } = await start();
    const car = new SimCar(SIM_NAMELESS);
    tweak(car);
    const transports: SimTransport[] = [];
    await model['open'](() => {
      const transport = new SimTransport({ car, replyMs: 1, startupMs: 4 });
      transports.push(transport);
      return transport;
    });
    const until = async (check: () => boolean, ms = 9000) => {
      const deadline = Date.now() + ms;
      while (!check()) {
        if (Date.now() > deadline) throw new Error('Timed out');
        await Bun.sleep(5);
      }
    };
    await until(() => model.session?.state === 'live');
    const sent = () => transports.flatMap((t) => t.seen).filter((c) => c === '04').length;
    return { model, car, transports, until, sent };
  }

  test('waits through engine off and ignition on, then clears once', async () => {
    const { model, car, until, sent } = await ready();
    await model.clearCodes();
    expect(model.clearing).toMatchObject({ busy: false, failed: false, problem: '' });
    expect(model.records.scans).toHaveLength(1);
    car.ignition = false;
    car.engineRunning = false;
    await until(() => model.session?.state === 'waiting');
    expect(model.clearing).not.toBeNull();
    car.ignition = true;
    await until(() => model.clearing === null);
    expect(model.records.scans[0]).toMatchObject({ kind: 'cleared', stored: [] });
    expect(sent()).toBe(1);
  }, 15000);

  test('a connection lost in the middle of clearing waits for the owner, and never clears again by itself', async () => {
    const { model, transports, until, sent } = await ready((car) => (car.engineRunning = false));
    transports[0]!.patch = (command, reply) => {
      if (command === '04') transports[0]!.drop();
      return reply;
    };
    await model.clearCodes();
    expect(model.clearing).toMatchObject({ busy: false, failed: true, sent: 'unsure' });
    await until(() => transports.length === 2 && model.session?.state === 'live' && model.live('rpm') === 0);
    await Bun.sleep(1500);
    model.clearing!.until = 0;
    await model.tryClearing();
    expect(sent()).toBe(1);
    // Looking at the codes settles it.
    await model.readCodes();
    expect(model.clearing).toBeNull();
    expect(model.records.scans[0]).toMatchObject({ kind: 'read', stored: [] });
  }, 15000);

  test('a reply lost with the engine running does not lead to a second clear once it is off', async () => {
    const { model, car, transports, until, sent } = await ready((c) => (c.clearsWhileRunning = true));
    const live = car.live.bind(car);
    car.live = (pid) => (pid === 0x0d ? [0] : live(pid)); // the pretend driver would set off at random
    await model.clearCodes();
    let isSent = false;
    transports[0]!.patch = (command, reply) => {
      isSent ||= command === '04';
      return command === '04' || (isSent && /^0(101.?|3|7)$/.test(command)) ? 'NO DATA' : reply;
    };
    await model.tryClearing(true);
    expect(model.clearing).toMatchObject({ failed: true, sent: 'unsure' });
    car.engineRunning = false;
    await until(() => model.live('rpm') === 0);
    await Bun.sleep(1500);
    expect(sent()).toBe(1);
  }, 15000);

  test('a confirmed clear that could not be read back is completed by the next scan', async () => {
    const { model, transports } = await ready((car) => (car.engineRunning = false));
    let isSent = false;
    transports[0]!.patch = (command, reply) => {
      isSent ||= command === '04';
      return isSent && /^0(101.?|3|7)$/.test(command) ? 'NO DATA' : reply;
    };
    await model.clearCodes();
    expect(model.clearing).toMatchObject({ failed: true, sent: 'confirmed' });
    transports[0]!.patch = (_, reply) => reply;
    await model.readCodes();
    expect(model.clearing).toBeNull();
    expect(model.records.scans[0]!.kind).toBe('cleared');
  }, 15000);

  test('also survives losing the adapter while the key turns', async () => {
    const { model, car, transports, until, sent } = await ready();
    await model.clearCodes();
    car.engineRunning = false;
    transports[0]!.drop();
    await until(() => model.clearing === null);
    expect(transports.length).toBeGreaterThan(1);
    expect(model.records.scans[0]!.kind).toBe('cleared');
    expect(sent()).toBe(1);
  }, 15000);

  test('clears straight away when the engine is already off', async () => {
    const { model } = await ready((car) => (car.engineRunning = false));
    await model.clearCodes();
    expect(model.clearing).toBeNull();
    expect(model.records.scans[0]!.kind).toBe('cleared');
  });

  test('keeps waiting for the key when the car refuses with the engine running', async () => {
    const { model, car, sent } = await ready();
    const live = car.live.bind(car);
    car.live = (pid) => (pid === 0x0d ? [0] : live(pid));
    await model.clearCodes();
    await model.tryClearing(true);
    expect(model.clearing).toMatchObject({ failed: false });
    expect(model.clearing!.problem).toContain('Use the key instead');
    expect(sent()).toBe(1);
    car.clearsWhileRunning = true;
    await model.tryClearing(true);
    expect(model.clearing).toBeNull();
    expect(model.records.scans[0]!.kind).toBe('cleared');
  });

  test('does not ask over and over when the car refuses with the engine off', async () => {
    const { model, car, sent } = await ready();
    await model.clearCodes();
    const clear = car.clear;
    car.clear = () => {
      throw new Error('not reached');
    };
    car.engineRunning = true; // makes the simulated car refuse
    const live = car.live.bind(car);
    car.live = (pid) => (pid === 0x0c ? [0, 0] : live(pid));
    await Bun.sleep(2600);
    expect(model.clearing).toMatchObject({ failed: true });
    expect(sent()).toBe(1);
    car.clear = clear;
    car.clearsWhileRunning = true;
    await model.tryClearing();
    expect(model.clearing).toBeNull();
  }, 10000);

  test('a forgotten or stopped request never clears later', async () => {
    const { model, car, sent } = await ready();
    await model.clearCodes();
    model.clearing!.until = Date.now() - 1;
    car.engineRunning = false;
    await Bun.sleep(1200);
    expect(model.clearing).toBeNull();
    car.engineRunning = true;
    await Bun.sleep(200);
    await model.clearCodes();
    model.stopClearing();
    car.engineRunning = false;
    await Bun.sleep(1200);
    expect(sent()).toBe(0);
    expect(car.stored).toEqual(['P0135']);
  }, 10000);
});

test('a logo saved before a part was added still opens', async () => {
  const backend = new MemoryBackend();
  const { model } = await start(backend);
  const { body, ...older } = model.settings.face;
  model.change({ driver: 'Sam', face: { ...older, hair: 'curly' } as typeof model.settings.face });
  await model['store']['queue'];
  const again = (await start(backend)).model;
  expect(again.settings.face).toMatchObject({ hair: 'curly', body });
  expect(again.settings.driver).toBe('Sam');
});

function drive(model: Model, seconds: number) {
  const now = Date.now();
  for (let s = 0; s <= seconds; s++) model.recorder.tick(now + s * 1000, { speed: 60, rpm: 1800 });
}
const stored = (backend: MemoryBackend) => [...(backend as unknown as { data: Map<string, string> }).data.keys()];

test('deleting everything in the middle of a trip does not bring the trip back', async () => {
  const { model, backend } = await start();
  model.finishWelcome('km');
  await plugInto(model, SIM_JAZZ);
  drive(model, 300);
  await model.deleteEverything();
  expect(model).toMatchObject({ session: null, isNew: true });
  model['tick'](Date.now());
  await model['store'].settled();
  expect(stored(backend)).toEqual([]);
});

test('closing for good saves the trip first', async () => {
  const { model, backend } = await start();
  await plugInto(model, SIM_JAZZ);
  drive(model, 300);
  await model.close();
  const next = (await start(backend)).model;
  expect(next.records.trips).toHaveLength(1);
});

test('another copy of the app takes over the open trip, and the old one writes nothing more', async () => {
  const { model, backend } = await start();
  await plugInto(model, SIM_JAZZ);
  drive(model, 300);
  const km = model.recorder.open!.trip.km;
  await model.handOver();
  expect(model.session).toBeNull();
  await model['store'].settled();
  const before = JSON.stringify([...(backend as unknown as { data: Map<string, string> }).data]);
  model['tick'](Date.now());
  model['saveOpenTrip']();
  await model['store'].settled();
  expect(JSON.stringify([...(backend as unknown as { data: Map<string, string> }).data])).toBe(before);
  const next = (await start(backend)).model;
  const trip = next.recorder.open?.trip ?? next.records.trips[0];
  expect(trip?.km).toBeCloseTo(km, 5);
  expect(next.records.trips.length + (next.recorder.open ? 1 : 0)).toBe(1);
});

test('a start that fails is shown instead of an empty screen', async () => {
  const backend = new MemoryBackend();
  await backend.write('cars', '[null]');
  const model = new Model(backend);
  models.push(model);
  await model.start();
  expect(model.ready).toBe(false);
  expect(model.failure).toBeInstanceOf(Error);
});
