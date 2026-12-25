import { describe, expect, test } from 'bun:test';
import { decodeDtc, decodeDtcLines, decodeStatus, describeDtc, OWN_MEMORY } from '../src/obd/dtc';
import { DTC } from '../src/obd/dtc-data';
import { answersTo, ElmLink, ObdError, parseReply, type Transport } from '../src/obd/elm';
import { PID_BY_KEY, readVolts, supportedPids } from '../src/obd/pids';
import { Scheduler } from '../src/obd/scheduler';
import { isReadOnly } from '../src/obd/session';

const codeOf = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return (error as ObdError).code;
  }
  return 'no error';
};

describe('reading replies', () => {
  test('bus start-up text before and beside the data', () => {
    expect(parseReply('BUS INIT: ...OK\r4100BE3EB810\r\r', '0100')).toEqual([[0x41, 0, 0xbe, 0x3e, 0xb8, 0x10]]);
    expect(parseReply('SEARCHING...4100BE3EB810\r', '0100')).toHaveLength(1);
  });
  test('echo and spaces', () => {
    expect(parseReply('01 0C\r41 0C 1A F8\r', '010C')).toEqual([[0x41, 0x0c, 0x1a, 0xf8]]);
  });
  test('two computers answering', () => {
    expect(parseReply('410040000000\r410080000000', '0100')).toHaveLength(2);
  });
  test('two computers sending long replies', () => {
    const [first, second] = [[0x43, 4, 1, 1, 1, 2, 1, 3, 1, 4], [0x43, 3, 2, 1, 2, 2, 2, 3]];
    expect(parseReply('00A\r0:430401010102\r1:01030104000000\r008\r0:430302010202\r1:02030000000000', '03')).toEqual([first!, second!]);
    // Mixed together, nothing says which piece is whose, so it must not guess.
    expect(codeOf(() => parseReply('00A\r0:430401010102\r008\r0:430302010202\r1:02030000000000\r1:01030104000000', '03'))).toBe('bus');
    expect(codeOf(() => parseReply('00A\r0:430401010102', '03'))).toBe('bus');
    // A lost byte in the middle must not be made up for by the filler at the end.
    expect(codeOf(() => parseReply('010\r0:430701010102\r1:010301040105\r2:01060107000000', '03'))).toBe('bus');
  });
  test('failures are told apart', () => {
    expect(codeOf(() => parseReply('NO DATA', '03'))).toBe('no-data');
    expect(codeOf(() => parseReply('SEARCHING...\rUNABLE TO CONNECT', '0100'))).toBe('no-ecu');
    expect(codeOf(() => parseReply('BUS INIT: ...ERROR', '0100'))).toBe('no-ecu');
    expect(codeOf(() => parseReply('410C1AF8 <DATA ERROR', '010C'))).toBe('bus');
    expect(codeOf(() => parseReply('?', '010C1'))).toBe('unknown-command');
    expect(codeOf(() => parseReply('7F0412', '04'))).toBe('refused');
    expect(codeOf(() => parseReply('', '010C'))).toBe('bus');
  });
  test('a reply to a different request is rejected, not misread', () => {
    expect(codeOf(() => answersTo(parseReply('410D32', '010C'), 1, 0x0c))).toBe('bus');
  });
});

describe('values', () => {
  const decode = (key: Parameters<typeof PID_BY_KEY.get>[0], ...b: number[]) => PID_BY_KEY.get(key)!.decode(b);
  test('match the standard formulas', () => {
    expect(decode('rpm', 0x1a, 0xf8)).toBe(1726);
    expect(decode('coolant', 0x7b)).toBe(83);
    expect(decode('ltft', 0x80)).toBe(0);
    expect(decode('stft', 0x00)).toBe(-100);
    expect(decode('timing', 0x80)).toBe(0);
    expect(decode('throttle', 0xff)).toBe(100);
  });
  test('supported list', () => {
    const found = supportedPids(0, [[0xbe, 0x3e, 0xb8, 0x10]]);
    expect(found.has(0x0c)).toBe(true);
    expect(found.has(0x02)).toBe(false);
    expect(found.has(0x20)).toBe(false);
  });
  test('battery voltage', () => {
    expect(readVolts('13.9V\r\r')).toBe(13.9);
    expect(readVolts('?')).toBeNull();
  });
});

describe('fault codes', () => {
  test('decode every system letter', () => {
    expect(decodeDtc(0x03, 0x01)).toBe('P0301');
    expect(decodeDtc(0x18, 0x91)).toBe('P1891');
    expect(decodeDtc(0x41, 0x23)).toBe('C0123');
    expect(decodeDtc(0xc1, 0x55)).toBe('U0155');
  });
  test('three per line with zero padding on the Jazz', () => {
    expect(decodeDtcLines([[0x01, 0x35, 0x03, 0x01, 0, 0]], false)).toEqual(['P0135', 'P0301']);
    expect(decodeDtcLines([[0, 0, 0, 0, 0, 0]], false)).toEqual([]);
  });
  test('CAN cars send a count first', () => {
    expect(decodeDtcLines([[0x01, 0x04, 0x20]], true)).toEqual(['P0420']);
  });
  test('status byte', () => {
    const status = decodeStatus([[0x82, 0x07, 0x65, 0x01]], false);
    expect(status.lampOn).toBe(true);
    expect(status.count).toBe(2);
    expect(status.monitors.find((m) => m.name === 'Catalytic converter')).toEqual({ name: 'Catalytic converter', ready: false });
  });
  test('any unit can report a fault, whichever answers first', () => {
    const status = decodeStatus([[0, 0, 0, 0], [0x81, 0x07, 0x65, 0x00]], true);
    expect(status).toMatchObject({ lampOn: true, count: 1 });
  });
  test('diesels name their own self-tests', () => {
    // As a 2013 diesel Civic reports them.
    const status = decodeStatus([[0x00, 0x0e, 0xe8, 0x40]], true);
    expect(status.monitors.filter((m) => !m.ready).map((m) => m.name)).toEqual(['Particulate filter']);
    expect(status.monitors.map((m) => m.name)).toEqual(['Fuel system', 'Components', 'Boost pressure', 'Exhaust gas sensors', 'Particulate filter', 'Exhaust gas recirculation']);
    // Before CAN the bit was unused, so it must not rename a petrol car's tests.
    expect(decodeStatus([[0x00, 0x0f, 0xe5, 0x00]], false).monitors.map((m) => m.name)).toContain('Oxygen sensor heaters');
  });
  test("a unit's own memory, in both forms", () => {
    const [uds, older] = OWN_MEMORY;
    expect(uds!.command).toBe('1902AD');
    // Confirmed, seen once, and never tested since the last clear.
    expect(uds!.decode([0x02, 0xff, 0x21, 0x99, 0, 0x09, 0x06, 0x71, 0, 0x24, 0x04, 0x01, 0, 0x50])).toEqual([
      { code: 'P2199', isSet: true },
      { code: 'P0671', isSet: false },
    ]);
    expect(uds!.decode([0x02, 0xff])).toEqual([]);
    expect(uds!.decode([0x02, 0xff, 0xaa, 0xaa, 0xaa, 0xaa])).toEqual([]);
    expect(older!.decode([3, 0x21, 0x99, 0x60, 0x06, 0x71, 0x40, 0x04, 0x01, 0x10, 0xaa])).toEqual([
      { code: 'P2199', isSet: true },
      { code: 'P0671', isSet: false },
    ]);
    // Cut short, it is no answer at all.
    expect(codeOf(() => uds!.decode([0x02, 0xff, 0x21, 0x99, 0]))).toBe('bus');
    expect(codeOf(() => uds!.decode([0x01, 0xff, 0x01, 0, 1]))).toBe('bus');
    expect(codeOf(() => older!.decode([2, 0x21, 0x99, 0x60]))).toBe('bus');
  });
  test('unknown codes are admitted, never invented', () => {
    expect(describeDtc('P1999', 'Honda').known).toBe(false);
    expect(describeDtc('P0399', 'Honda').title).toContain("not in this app's list");
    for (const code of Object.keys(DTC)) expect(code).toMatch(/^[PCBU][0-3][0-9A-F]{3}$/);
  });
});

test('scheduler favours engine speed without starving slow values', () => {
  const scheduler = new Scheduler([
    { key: 'rpm', every: 400 },
    { key: 'speed', every: 600 },
    { key: 'coolant', every: 5000 },
  ]);
  const counts: Record<string, number> = { rpm: 0, speed: 0, coolant: 0 };
  for (let t = 0; t < 60_000; t += 200) counts[scheduler.next(t)!]!++;
  expect(counts.rpm!).toBeGreaterThan(counts.speed!);
  expect(counts.speed!).toBeGreaterThan(counts.coolant! * 3);
  expect(counts.coolant!).toBeGreaterThanOrEqual(10);
});

test('the console refuses anything that could change the car', () => {
  for (const ok of ['ATRV', 'ATDPN', 'ATI', '010C', '03', '07', '0902']) expect(isReadOnly(ok)).toBe(true);
  for (const bad of ['04', '0801', '2701', '3E', '10C0', 'ATPP0CSV23', 'ATSH8110F1', 'ATCAF0', 'ATH1', 'ATST00', 'ATZ', 'ATSP0', '1104']) expect(isReadOnly(bad)).toBe(false);
});

class FakeTransport implements Transport {
  label = 'fake';
  onData: (t: string) => void = () => {};
  onClose = () => {};
  sent: string[] = [];
  connect = async () => {};
  disconnect = async () => {};
  write = async (t: string) => {
    this.sent.push(t);
  };
}

test('a late reply after a timeout is not mistaken for the next answer', async () => {
  const transport = new FakeTransport();
  const link = new ElmLink(transport);
  await expect(link.send('010C', 20)).rejects.toMatchObject({ code: 'timeout' });
  const next = link.send('010D', 1000);
  await Bun.sleep(50);
  expect(transport.sent.at(-1)).toBe(' ');
  transport.onData('410C1AF8\r\r>'); // the late one
  await Bun.sleep(400);
  expect(transport.sent.at(-1)).toBe('010D\r');
  transport.onData('410D');
  transport.onData('32\r\r>');
  expect(parseReply(await next, '010D')).toEqual([[0x41, 0x0d, 0x32]]);
});

test('a dropped connection fails the request in flight', async () => {
  const transport = new FakeTransport();
  const link = new ElmLink(transport);
  const pending = link.send('010C', 5000);
  await Bun.sleep(5);
  transport.onClose();
  await expect(pending).rejects.toMatchObject({ code: 'disconnected' });
});
