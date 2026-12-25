import { afterEach, describe, expect, test } from 'bun:test';
import { decodeTests, judgeConverter, judgeStart, switches } from '../src/obd/checks';
import { Session } from '../src/obd/session';
import { SIM_GOLF, SimCar, SimTransport } from './sim';

let session: Session | null = null;
afterEach(async () => {
  await session?.stop();
  session = null;
});

async function connected(car = new SimCar()) {
  const transports: SimTransport[] = [];
  session = new Session(() => {
    const transport = new SimTransport({ car, replyMs: 1, startupMs: 4 });
    transports.push(transport);
    return transport;
  }, 0.02);
  session.start();
  const deadline = Date.now() + 3000;
  while (session.state !== 'live') {
    if (Date.now() > deadline) throw new Error('Timed out waiting');
    await Bun.sleep(5);
  }
  return { session, car, seen: () => transports.flatMap((t) => t.seen) };
}

const never = new AbortController().signal;

describe('converter', () => {
  test('counts clear switches and ignores ripples', () => {
    expect(switches([0.1, 0.8, 0.1, 0.8], 0.45, 0.1)).toBe(3);
    expect(switches([0.4, 0.5, 0.44, 0.48], 0.45, 0.1)).toBe(0);
    expect(switches([], 0.45, 0.1)).toBe(0);
  });

  test('a calm rear sensor is good, a copying one is worn, a still front one decides nothing', () => {
    const swing = Array.from({ length: 80 }, (_, i) => (Math.floor(i / 2) % 2 ? 0.8 : 0.1));
    const calm = swing.map((_, i) => 0.65 + (i % 3) * 0.02);
    const half = swing.map((v, i) => (i < 32 ? v : 0.7));
    expect(judgeConverter({ front: swing, rear: calm }).verdict).toBe('good');
    expect(judgeConverter({ front: swing, rear: swing }).verdict).toBe('worn');
    expect(judgeConverter({ front: swing, rear: half }).verdict).toBe('unclear');
    expect(judgeConverter({ front: calm, rear: swing }).verdict).toBe('front-still');
  });

  test('tells a worn converter from a good one on a live car', async () => {
    const car = new SimCar();
    car.mixtureMs = 60;
    const { session } = await connected(car);
    expect(session.hasBothSensors).toBe(true);
    let steps = 0;
    const good = await session.watchSensors(900, never, () => steps++);
    expect(steps).toBeGreaterThan(20);
    expect(good.front).toHaveLength(good.rear.length);
    expect(judgeConverter(good).verdict).toBe('good');
    car.converterWorn = true;
    expect(judgeConverter(await session.watchSensors(900, never, () => {})).verdict).toBe('worn');
  }, 10000);

  test('stops as soon as it is told to, and live readings go on', async () => {
    const { session } = await connected();
    const stop = new AbortController();
    const watching = session.watchSensors(60_000, stop.signal, () => stop.abort());
    await watching;
    const before = session.values.rpm!.at;
    await Bun.sleep(200);
    expect(session.values.rpm!.at).toBeGreaterThan(before);
  });
});

describe('battery', () => {
  test('finds the dip and the charging voltage', async () => {
    const car = new SimCar();
    car.engineRunning = false;
    const { session } = await connected(car);
    const result = await session.watchStart(5000, never, () => car.startEngine(9.2, 60));
    expect(result).toMatchObject({ rest: 12.4, lowest: 9.2 });
    expect(result!.charging).toBeGreaterThan(13);
    expect(judgeStart(result!)).toBe('tired');
  });

  test('says so when the engine is never started, and refuses while it runs', async () => {
    const car = new SimCar();
    car.engineRunning = false;
    const { session } = await connected(car);
    expect(await session.watchStart(150, never, () => {})).toBeNull();
    car.engineRunning = true;
    car.rpm = 800;
    await expect(session.watchStart(150, never, () => {})).rejects.toMatchObject({ code: 'engine-running' });
  });

  test('9.6 V is the pass mark', () => {
    const at = (lowest: number) => judgeStart({ rest: 12.5, lowest, charging: 14 });
    expect([at(9.6), at(9.5), at(8.9)]).toEqual(['good', 'tired', 'weak']);
  });
});

describe('the engine’s own tests', () => {
  test('the top bit of the part number says which way the limit works', () => {
    expect(decodeTests(5, [[0x81, 0x16, 0xae, 0x06, 0x86]])).toEqual([{ test: 5, part: 1, value: 5806, limit: 1670, kind: 'min', passed: true }]);
    expect(decodeTests(1, [[0x01, 0, 255, 0, 128]])).toEqual([{ test: 1, part: 1, value: 255, limit: 128, kind: 'max', passed: false }]);
    expect(decodeTests(1, [[0x01, 0]])).toEqual([]);
  });

  test('reads every test the car lists, changing nothing', async () => {
    const { session, seen } = await connected();
    const results = await session.readTests();
    expect(results.map((r) => [r.test, r.part, r.passed])).toEqual([[1, 1, true], [5, 1, true], [6, 1, true], [10, 2, false]]);
    expect(seen()).not.toContain('04');
  });

  test('explains itself when the car has none or reports them another way', async () => {
    const car = new SimCar();
    const look = car.selfTests;
    car.selfTests = [];
    const { session } = await connected(car);
    expect(await session.readTests()).toEqual([]);
    car.selfTests = look;
    await session.stop();
    const golf = await connected(new SimCar(SIM_GOLF));
    await expect(golf.session.readTests()).rejects.toThrow('2008');
  });
});
