import { afterEach, describe, expect, test } from 'bun:test';
import { describeDtc } from '../src/obd/dtc';
import { hideVin, Session, type Identity } from '../src/obd/session';
import { describeVin, isVin, readVin } from '../src/obd/vin';
import { MAKES } from '../src/obd/vin-data';
import { limitsFor } from '../src/track/alerts';
import { FIRST_CAR, hasName, learn, makeOf, newCar, recognise } from '../src/track/cars';
import { SIM_CIVIC, SIM_GOLF, SIM_JAZZ, SIM_NAMELESS, SimCar, SimTransport, type SimSpec } from './sim';

const JAZZ = 'JHMGD17506S000000';

describe('reading the VIN', () => {
  test('older cars send five short lines, padded at the front', () => {
    expect(readVin('4902010000004A\r490202484D4744\r49020331373530\r49020436533030\r49020530303030\r\r')).toBe(JAZZ);
  });
  test('lines out of order, or a second computer repeating them, do not matter', () => {
    expect(readVin('490202484D4744\r4902010000004A\r4902010000004A\r49020331373530\r490202484D4744\r49020530303030\r49020436533030')).toBe(JAZZ);
  });
  test('CAN cars send numbered pieces, padded at the end', () => {
    expect(readVin('SEARCHING...\r014\r0:4902014A484D\r1:47443137353036\r2:53303030303030\r\r')).toBe(JAZZ);
    expect(readVin('014\r014\r0:4902014A484D\r0:4902014A484D\r1:47443137353036\r1:47443137353036\r2:53303030303030\r2:53303030303030')).toBe(JAZZ);
  });
  test('a missing or damaged reply is no VIN rather than a wrong one', () => {
    expect(readVin('NO DATA')).toBeNull();
    expect(readVin('?')).toBeNull();
    expect(readVin('4902010000004A\r490202484D4744\r49020331373530 <DATA ERROR\r49020436533030\r49020530303030')).toBeNull();
    expect(readVin('490201000000FF\r490202FFFFFFFF\r490203FFFFFFFF\r490204FFFFFFFF\r490205FFFFFFFF')).toBeNull();
  });
  test('North American check digit', () => {
    expect(isVin('1M8GDM9AXKP042788')).toBe(true); // the worked example in the US rule
    expect(isVin('1M8GDM9AXKP042789')).toBe(false);
  });
});

describe('what the VIN says', () => {
  test('make, model, year and engine for a Jazz', () => {
    expect(describeVin(JAZZ, 2026)).toEqual({ make: 'Honda', model: 'Jazz', year: 2006, litres: 1.339 });
  });
  test('other makes: only what is certain', () => {
    expect(describeVin('WVWZZZ1KZ7W000000', 2026)).toEqual({ make: 'Volkswagen', model: null, year: 2007, litres: null });
    expect(describeVin('SB1KZ28E70E000000', 2026)).toEqual({ make: 'Toyota', model: null, year: null, litres: null });
    expect(describeVin('QQQGD17506S000000', 2026).make).toBeNull();
  });
  test('each maker code belongs to one make', () => {
    const codes = Object.values(MAKES).flatMap((list) => list.split(' '));
    expect(codes.every((c) => /^[A-HJ-NPR-Z0-9]{3}$/.test(c))).toBe(true);
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe('telling cars apart', () => {
  const said = (vin: string | null, signature: string): Identity => ({ vin, signature, protocol: '3', fuel: null });
  const first = newCar(FIRST_CAR, 0);
  const jazz = { ...learn(first, said(JAZZ, '3:a')), lastUsed: 1 };
  const old = { ...learn(newCar('old', 2), said(null, '3:b')) };

  test('the first car connected takes over the empty profile', () => {
    expect(recognise([first], said(JAZZ, '3:a'))?.id).toBe(FIRST_CAR);
    expect(jazz).toMatchObject({ name: '2006 Honda Jazz', engineLitres: 1.339 });
  });
  test('a different VIN is a different car, even of the same model', () => {
    expect(recognise([jazz], said('JHMGD17506S000001', '3:a'))).toBeNull();
    expect(recognise([jazz, old], said(JAZZ, 'other'))?.id).toBe(FIRST_CAR);
  });
  test('without a VIN, the readings it offers identify it', () => {
    expect(recognise([jazz, old], said(null, '3:b'))?.id).toBe('old');
    expect(recognise([jazz, old], said(null, '6:c'))).toBeNull();
    expect(recognise([jazz, old], said(null, '3:a'))?.id).toBe(FIRST_CAR); // VIN failed to read this once
  });
  test('the owner’s own name and engine size are never replaced', () => {
    const mine = learn({ ...first, name: 'Blue one', named: true, engineLitres: 1.5 }, said(JAZZ, '3:a'));
    expect(mine).toMatchObject({ name: 'Blue one', engineLitres: 1.5, make: 'Honda' });
    expect(hasName(old)).toBe(false);
    expect(makeOf({ ...old, name: 'my honda jazz' })).toBe('Honda');
  });
});

test('the two faults a 2013 diesel Civic reported are named, with advice', () => {
  expect(describeDtc('P16D3', 'Honda')).toMatchObject({ known: true, makerSpecific: true, urgency: 'plan', title: 'Glow plug 4: no electrical connection' });
  expect(describeDtc('P16D3', 'Honda').checks![0]).toContain('Glow plug 4');
  expect(describeDtc('P16D3', 'Ford').known).toBe(false);
  expect(describeDtc('P0835', 'Honda')).toMatchObject({ known: true, title: 'Clutch pedal switch B signal high' });
  // Each cylinder has a pair: no connection, then short circuit.
  const pairs = ['P16CD', 'P16CE', 'P16CF', 'P16D0', 'P16D1', 'P16D2', 'P16D3', 'P16D4'].map((code) => describeDtc(code, 'Honda').title);
  expect(pairs).toEqual([1, 2, 3, 4].flatMap((n) => [`Glow plug ${n}: no electrical connection`, `Glow plug ${n}: short circuit`]));
});

test('maker-specific codes and limits follow the make', () => {
  expect(describeDtc('P1259', 'Honda').title).toBe('VTEC system fault');
  expect(describeDtc('P1259', 'Toyota')).toMatchObject({ known: false, title: "Toyota-specific fault, not in this app's list" });
  expect(describeDtc('P1259', null).known).toBe(false);
  expect(describeDtc('P0135', null).known).toBe(true);
  expect(limitsFor('Honda').hot).toBeLessThan(limitsFor('BMW').hot);
});

describe('meeting a simulated car', () => {
  let session: Session | null = null;
  afterEach(async () => session?.stop());

  async function meet(spec: SimSpec) {
    const met: Identity[] = [];
    let valuesSeen = false;
    session = new Session(() => new SimTransport({ car: new SimCar(spec), replyMs: 1, startupMs: 4 }), 0.01);
    session.onReading = () => (valuesSeen = true);
    session.onIdentity = async (identity) => {
      met.push(identity);
      await Bun.sleep(30);
      expect(valuesSeen).toBe(false); // nothing is recorded until the car is known
    };
    session.start();
    const deadline = Date.now() + 3000;
    while (!session.values.rpm) {
      if (Date.now() > deadline) throw new Error('Timed out');
      await Bun.sleep(5);
    }
    return { identity: met[0]!, session };
  }

  test('an older car with a VIN', async () => {
    const { identity, session } = await meet(SIM_JAZZ);
    expect(identity).toMatchObject({ vin: JAZZ, protocol: '3', fuel: null });
    const log = session.log.map((l) => l.text).join('\n');
    expect(log).not.toContain('484D4744');
    expect(log).toContain('490202xxxxxxxx');
  });
  test('a CAN car, with its fuel and air flow', async () => {
    const { identity, session } = await meet(SIM_GOLF);
    expect(identity).toMatchObject({ vin: SIM_GOLF.vin, protocol: '6', fuel: 'petrol' });
    const scan = await session.scanCodes();
    expect(scan.stored).toEqual(['P0420']);
    expect(scan.pending).toEqual([]);
    expect(session.log.map((l) => l.text).join('\n')).not.toContain('57565A5A5A');
  });
  test('a diesel that does not name its fuel', async () => {
    const { identity } = await meet(SIM_CIVIC);
    expect(identity).toMatchObject({ vin: SIM_CIVIC.vin, protocol: '7', fuel: 'diesel' });
  });
  test('a car that does not answer', async () => {
    const { identity } = await meet(SIM_NAMELESS);
    expect(identity.vin).toBeNull();
    expect(identity.signature).toStartWith('3:');
  });
});

test('the saved log never holds a VIN, even with spaces left on', () => {
  expect(hideVin('49 02 01 00 00 00 4A | 49 02 02 48 4D 47 44')).toBe('490201xxxxxxxx | 490202xxxxxxxx');
  expect(hideVin('014 | 0:4902014A484D | 1:47443137353036')).toBe('014 | 0:490201xxxxxx | 1:xxxxxxxxxxxxxx');
  expect(hideVin('NO DATA')).toBe('NODATA');
});
