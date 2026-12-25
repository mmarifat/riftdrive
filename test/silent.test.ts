/** An adapter or unit that says nothing at all. These wait out real timeouts, so they run at the same time. */
import { expect, test } from 'bun:test';
import { Session } from '../src/obd/session';
import { SIM_CIVIC, SimCar, SimTransport } from './sim';

function begin(swallows: (command: string, t: SimTransport) => boolean, tweak: (t: SimTransport) => void = () => {}) {
  const transports: SimTransport[] = [];
  const session = new Session(() => {
    const transport = new SimTransport({ car: new SimCar(SIM_CIVIC), replyMs: 1, startupMs: 4 });
    tweak(transport);
    const write = transport.write.bind(transport);
    transport.write = (text) => (swallows(text.trim(), transport) ? Promise.resolve() : write(text));
    transports.push(transport);
    return transport;
  }, 0.01);
  session.start();
  return { session, transports };
}

async function until(check: () => boolean, ms: number) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');
    await Bun.sleep(5);
  }
}

test.concurrent('a lost reset does not leave the adapter speaking to one unit only', async () => {
  const { session, transports } = begin((command) => command === 'ATZ', (t) => ([t.headers, t.target] = [true, 'DA10F1']));
  await until(() => session.state === 'live' && !!session.values.rpm, 12000);
  expect(transports[0]!.target).toBeNull();
  expect(transports).toHaveLength(1);
  await session.stop();
}, 20000);

test.concurrent('one silent unit does not cost what the others said', async () => {
  const { session } = begin((command, t) => command === '1902AD' && t.target === 'DA1EF1');
  await until(() => session.state === 'live', 3000);
  const { own, stored } = await session.scanCodes();
  expect(stored).toEqual(['P2199']);
  expect(own).toMatchObject({ answered: true, units: [{ id: '10' }] });
  await session.stop();
}, 25000);
