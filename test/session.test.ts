import { afterEach, describe, expect, test } from 'bun:test';
import { Session } from '../src/obd/session';
import { describeDtc } from '../src/obd/dtc';
import { SIM_CIVIC, SIM_GOLF, SIM_NAMELESS, SimCar, SimTransport, type SimSpec } from './sim';

let session: Session | null = null;
afterEach(async () => {
  await session?.stop();
  session = null;
});

function begin(car = new SimCar(), tweak: (t: SimTransport) => void = () => {}) {
  const transports: SimTransport[] = [];
  session = new Session(() => {
    const transport = new SimTransport({ car, replyMs: 1, startupMs: 4 });
    tweak(transport);
    transports.push(transport);
    return transport;
  }, 0.01);
  session.start();
  return { session, transports, car };
}

async function until(check: () => boolean, ms = 3000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');
    await Bun.sleep(5);
  }
}

describe('a drive', () => {
  test('goes live on ISO 9141-2 and reads only what the car supports', async () => {
    const { session, transports } = begin();
    await until(() => session.state === 'live' && !!session.values.coolant && !!session.values.volts);
    expect(session.protocol).toBe('ISO 9141-2');
    expect(session.adapter).toBe('ELM327 V2.3');
    expect(session.values.maf).toBeUndefined();
    expect(transports[0]!.seen.some((c) => c.startsWith('0110'))).toBe(false);
  });

  test('works with an adapter that rejects the one-reply shortcut', async () => {
    const { session, transports } = begin(undefined, (t) => (t.rejectCountHint = true));
    await until(() => !!session.values.rpm && !!session.values.speed);
    expect(transports[0]!.seen.filter((c) => /^01..1$/.test(c))).toHaveLength(1);
  });

  test('ignition off, then on again', async () => {
    const { session, car } = begin();
    await until(() => session.state === 'live' && !!session.values.rpm);
    car.ignition = false;
    await until(() => session.state === 'waiting');
    expect(session.values.rpm).toBeUndefined();
    await until(() => !!session.values.volts);
    car.ignition = true;
    await until(() => session.state === 'live');
  });

  test('restarting the engine opens a fresh session, without asking who the car is again', async () => {
    const { session, car, transports } = begin(new SimCar(SIM_NAMELESS));
    await until(() => session.state === 'live');
    const { seen } = transports[0]!;
    const asked = seen.filter((c) => c === '0902').length;
    for (let i = 0; i < 3; i++) {
      car.ignition = false;
      await until(() => session.state === 'waiting');
      car.ignition = true;
      await until(() => session.state === 'live' && !!session.values.rpm);
    }
    expect(seen).toContain('ATPC');
    expect(seen).toContain('ATTP3');
    expect(seen.filter((c) => c === '0902')).toHaveLength(asked);
    expect(transports).toHaveLength(1);
  });

  test('reconnects by itself when Bluetooth drops', async () => {
    const { session, transports } = begin();
    await until(() => session.state === 'live');
    transports[0]!.drop();
    await until(() => session.state === 'retrying');
    await until(() => session.state === 'live');
    expect(transports).toHaveLength(2);
  });
});

describe('fault codes', () => {
  test('reads stored, pending, snapshot and self-tests', async () => {
    const { session } = begin();
    await until(() => session.state === 'live');
    const scan = await session.scanCodes();
    expect(scan.stored).toEqual(['P0135']);
    expect(scan.pending).toEqual(['P0301']);
    expect(scan.status?.lampOn).toBe(true);
    expect(scan.freeze?.code).toBe('P0135');
    expect(scan.freeze?.values).toContainEqual({ key: 'coolant', value: 18 });
  });

  test('refuses to clear while the engine runs', async () => {
    const { session, car, transports } = begin();
    await until(() => session.state === 'live');
    await expect(session.clearCodes()).rejects.toThrow('Switch the engine off');
    expect(car.stored).toEqual(['P0135']);
    expect(transports[0]!.seen).not.toContain('04');
  });

  test('tries with the engine running only when asked, and only standing still', async () => {
    const { session, car, transports } = begin();
    await until(() => session.state === 'live');
    const speed = (kmh: number) => {
      const live = SimCar.prototype.live.bind(car);
      car.live = (pid) => (pid === 0x0d ? [kmh] : live(pid));
    };
    speed(30);
    await expect(session.clearCodes(true)).rejects.toMatchObject({ code: 'engine-running' });
    expect(transports[0]!.seen).not.toContain('04');
    speed(0);
    await expect(session.clearCodes(true)).rejects.toMatchObject({ code: 'refused' });
    expect(car.stored).toEqual(['P0135']);
    car.clearsWhileRunning = true;
    expect((await session.clearCodes(true)).stored).toEqual([]);
  });

  test('clears with the engine off and shows what came back', async () => {
    const { session, car } = begin();
    car.engineRunning = false;
    await until(() => session.state === 'live');
    const after = await session.clearCodes();
    expect(after.stored).toEqual([]);
    expect(after.pending).toEqual(['P0135']);
    expect(after.status?.monitors.some((m) => !m.ready)).toBe(true);
  });

  test('never reports "no codes" when the car says it has some', async () => {
    const car = new SimCar();
    const { session } = begin(car);
    await until(() => session.state === 'live');
    const live = car.live.bind(car);
    car.live = (pid) => (pid === 1 ? [0x82, 7, 0xe5, 0] : live(pid));
    car.stored = [];
    await expect(session.scanCodes()).rejects.toThrow('reports 2 stored codes');
  });

  describe('faults only the engine computer knows about', () => {
    const readable = /^(AT|0[1237A]|19|18)/;

    test('are read from the replies a real 2013 diesel Civic gave', async () => {
      // Taken from its scans: "still working" first, then one long reply, and after a clear a short one.
      for (const [reply, codes] of [
        ['7F1978\r00B\r0:5902CE16D301\r1:0E083501085555', ['P16D3', 'P0835']],
        ['7F1978\r5902CE16D3010E', ['P16D3']],
        ['7F1978\r5902CE', []],
      ] as const) {
        const { session } = begin(new SimCar({ ...SIM_CIVIC, gearbox: false }), (t) => (t.patch = (c, usual) => (c === '1902AD' && t.target === 'DA10F1' ? reply : usual)));
        await until(() => session.state === 'live');
        const scan = await session.scanCodes();
        expect(scan.stored).toEqual([...codes]);
        expect(scan.pending).toEqual([]);
        expect(scan.own).toMatchObject({ answered: true, only: [...codes] });
        for (const code of codes) expect(describeDtc(code, 'Honda').known).toBe(true);
        await session.stop();
      }
    });

    test('are found, though the light is off and the standard list is empty', async () => {
      const { session, transports } = begin(new SimCar(SIM_CIVIC));
      await until(() => session.state === 'live');
      const scan = await session.scanCodes();
      expect(scan.status).toMatchObject({ lampOn: false, count: 0 });
      expect(scan.stored).toEqual(['P2199']);
      expect(scan.pending).toEqual(['P0671']);
      expect(scan.own).toMatchObject({ answered: true, only: ['P2199', 'P0671'] });
      expect(scan.own!.trace).toContain('> ATSHDA10F1');
      expect(scan.own!.trace.join()).toContain('2199');
      // Nothing sent could change the car.
      expect(transports[0]!.seen.filter((c) => !readable.test(c) && c !== '0902')).toEqual([]);
    });

    test('leaves the adapter as it was, so readings go on', async () => {
      const { session, transports } = begin(new SimCar(SIM_CIVIC));
      await until(() => session.state === 'live');
      await session.scanCodes();
      const { seen } = transports[0]!;
      expect(seen.lastIndexOf('ATSHDB33F1')).toBeGreaterThan(seen.lastIndexOf('ATSHDA1EF1'));
      expect(seen.lastIndexOf('ATH0')).toBeGreaterThan(seen.lastIndexOf('ATH1'));
      expect(seen.lastIndexOf('ATAT1')).toBeGreaterThan(seen.lastIndexOf('ATAT0'));
      expect(seen.lastIndexOf('ATST32')).toBeGreaterThan(seen.lastIndexOf('ATSTFF'));
      const at = session.values.rpm?.at ?? 0;
      await until(() => (session.values.rpm?.at ?? 0) > at);
      expect(transports).toHaveLength(1);
    });

    test('waits when the unit asks for time', async () => {
      const { session } = begin(new SimCar(SIM_CIVIC), (t) => (t.stalls = 2));
      await until(() => session.state === 'live');
      expect((await session.scanCodes()).stored).toEqual(['P2199']);
    });

    test('a car that refuses, or an adapter that cannot ask, still gets its standard codes', async () => {
      for (const unknown of [[], ['ATSH'], ['ATH1']]) {
        const { session, transports } = begin(new SimCar(SIM_GOLF), (t) => (t.unknown = unknown));
        await until(() => session.state === 'live');
        const scan = await session.scanCodes();
        expect(scan.stored).toEqual(['P0420']);
        expect(scan.own).toMatchObject({ answered: false, only: [] });
        await until(() => !!session.values.rpm);
        expect(transports).toHaveLength(1);
        await session.stop();
      }
    });

    test('an adapter that will not go back is restarted', async () => {
      for (const stuck of ['ATSHDB33F1', 'ATST32', 'ATAT1', 'ATH0']) {
        // Only refused after the scan has begun: the same commands also prepare the adapter.
        let isScanning = false;
        const { session, transports } = begin(new SimCar(SIM_CIVIC), (t) => (t.patch = (c, reply) => (isScanning && c === stuck ? '?' : reply)));
        await until(() => session.state === 'live');
        isScanning = true;
        const scan = await session.scanCodes();
        expect(scan.stored).toEqual(stuck === 'ATH0' ? [] : ['P2199']);
        isScanning = false;
        await until(() => transports.length === 2 && session.state === 'live' && !!session.values.rpm);
        await session.stop();
      }
    });

    test('a change the adapter made without confirming is undone too', async () => {
      for (const lost of ['ATH1', 'ATSHDA1EF1', 'ATSTFF']) {
        const { session, transports } = begin(new SimCar(SIM_CIVIC), (t) => (t.patch = (c, reply) => (c === lost ? 'O' : reply)));
        await until(() => session.state === 'live');
        await session.scanCodes();
        const at = Date.now();
        await until(() => (session.values.rpm?.at ?? 0) > at);
        expect(transports[0]!.target).toBeNull();
        expect(transports).toHaveLength(1);
        await session.stop();
      }
    });

    test('a gearbox without faults says nothing about an engine that refuses', async () => {
      const { session } = begin(new SimCar({ ...SIM_CIVIC, own: undefined }), (t) => (t.patch = (c, reply) => (c === '1902AD' && t.target === 'DA1EF1' ? '5902FF' : reply)));
      await until(() => session.state === 'live');
      expect((await session.scanCodes()).own).toMatchObject({ answered: false, only: [] });
    });

    test('an engine missing from the roll call was not read', async () => {
      const { session } = begin(new SimCar(SIM_CIVIC), (t) => (t.patch = (c, reply) => (c === '1902AD' ? '5902FF' : c === '0100' && reply.startsWith('18DAF1') ? reply.split('\r')[0]! : reply)));
      await until(() => session.state === 'live');
      expect((await session.scanCodes()).own).toMatchObject({ answered: false });
    });

    test('names each unit that shared its memory, and keeps one that stays silent apart', async () => {
      const { session } = begin(new SimCar(SIM_CIVIC), (t) => (t.patch = (c, reply) => (c === '1902AD' && t.target === 'DA1EF1' ? '5902FF07000028' : reply)));
      await until(() => session.state === 'live');
      const { own, stored } = await session.scanCodes();
      expect(stored.sort()).toEqual(['P0700', 'P2199']);
      expect(own?.units).toHaveLength(2);
      expect(own?.units).toContainEqual({ id: '10', codes: expect.arrayContaining(['P2199']) });
      expect(own?.units).toContainEqual({ id: '1E', codes: ['P0700'] });
    });

    test('tries both older forms before giving up', async () => {
      const { session } = begin(new SimCar({ ...SIM_CIVIC, own: undefined }), (t) => (t.patch = (c, reply) => (c === '1802FF00' && t.target === 'DA10F1' ? '5801219960' : reply)));
      await until(() => session.state === 'live');
      expect(await session.scanCodes()).toMatchObject({ stored: ['P2199'], own: { answered: true } });
    });

    test('is still asked when the car counts codes but lists none', async () => {
      const { session } = begin(new SimCar(SIM_CIVIC), (t) => (t.patch = (c, reply) => (c === '0101' && !t.target ? reply.replace(/^4101../, '410101') : reply)));
      await until(() => session.state === 'live');
      expect(await session.scanCodes()).toMatchObject({ stored: ['P2199'], missing: 1, own: { answered: true } });
    });

    test('a damaged or busy reply is asked for again', async () => {
      for (const bad of ['00F\r0:5902FF219900', '7F1921']) {
        let times = 2;
        const { session } = begin(new SimCar(SIM_CIVIC), (t) => (t.patch = (c, reply) => (c === '1902AD' && t.target === 'DA10F1' && times-- > 0 ? bad : reply)));
        await until(() => session.state === 'live');
        expect((await session.scanCodes()).stored).toEqual(['P2199']);
        await session.stop();
      }
    });

    test('a confirmed fault counts as stored, even where the standard list calls it pending', async () => {
      const { session } = begin(new SimCar({ ...SIM_CIVIC, pending: ['P2199'] }));
      await until(() => session.state === 'live');
      expect((await session.scanCodes()).stored).toEqual(['P2199']);
    });

    test('older cars are not asked', async () => {
      const { session, transports } = begin();
      await until(() => session.state === 'live');
      expect((await session.scanCodes()).own).toBeUndefined();
      expect(transports[0]!.seen.some((c) => c.startsWith('ATSH'))).toBe(false);
    });
  });

  describe('several units answering', () => {
    const live = async (spec: Partial<SimSpec>, patch: SimTransport['patch'] = (_, reply) => reply) => {
      const begun = begin(new SimCar({ ...SIM_CIVIC, own: undefined, ...spec }), (t) => (t.patch = (c, reply) => (t.target ? reply : patch(c, reply))));
      await until(() => begun.session.state === 'live');
      return begun;
    };

    test('long lists that arrive mixed up are read unit by unit', async () => {
      const mixed = '00A\r0:430404200401\r00A\r0:430401010102\r1:01030104000000\r1:01910299000000';
      const { session } = await live({ stored: ['P0420', 'P0401', 'P0191', 'P0299'] }, (c, reply) => (c === '03' ? mixed : reply));
      expect((await session.scanCodes()).stored).toEqual(['P0420', 'P0401', 'P0191', 'P0299']);
    });

    test('says so when the car counts more codes than it lists', async () => {
      const { session } = await live({ stored: ['P0420', 'P0401'] }, (c, reply) => (c === '03' ? '43010700\r7F0378' : reply));
      expect(await session.scanCodes()).toMatchObject({ stored: ['P0700'], missing: 1 });
    });

    test('keeps the snapshot of the unit that has one', async () => {
      const { session } = await live({ stored: ['P0420'] }, (c, reply) => (c === '020200' ? `4202000000\r${reply}` : reply));
      expect((await session.scanCodes()).freeze?.code).toBe('P0420');
    });

    test('one unit clearing does not hide that another refused', async () => {
      const { session, car } = await live({ stored: ['P0420'] }, (c, reply) => (c === '04' ? '44\r7F0422' : reply));
      car.engineRunning = false;
      await until(() => session.values.rpm?.value === 0);
      await expect(session.clearCodes()).rejects.toMatchObject({ code: 'refused' });
    });

    test('the engine must be off according to every unit, in a complete reply', async () => {
      for (const reply of ['410C0000\r410C1F40', '410C']) {
        const { session, transports } = await live({ stored: ['P0420'] }, (c, real) => (c === '010C' ? reply : real));
        await expect(session.clearCodes()).rejects.toThrow();
        expect(transports[0]!.seen).not.toContain('04');
        await session.stop();
      }
    });
  });

  test('a status cut short is not taken for "light off, no codes"', async () => {
    const { session } = begin(new SimCar(SIM_CIVIC), (t) => (t.patch = (c, reply) => (c === '0101' ? '4101' : reply)));
    await until(() => session.state === 'live');
    expect((await session.scanCodes()).status).toBeNull();
  });

  test('a clear cut off halfway is never sent twice by itself', async () => {
    const { session, car, transports } = begin();
    car.engineRunning = false;
    await until(() => session.state === 'live');
    transports[0]!.patch = (c, reply) => {
      if (c === '04') transports[0]!.drop();
      return reply;
    };
    await expect(session.clearCodes()).rejects.toMatchObject({ code: 'unconfirmed' });
  });

  describe('a clear whose reply went missing', () => {
    const cleared = async (tweak: (car: SimCar, transport: SimTransport) => void) => {
      const { session, car, transports } = begin();
      car.engineRunning = false;
      await until(() => session.state === 'live');
      tweak(car, transports[0]!);
      return { result: session.clearCodes(), sent: () => transports[0]!.seen.filter((c) => c === '04').length };
    };

    test('is settled by reading the codes', async () => {
      for (const lost of ['NO DATA', '7F0478', '44\r7F0478', '4']) {
        const { result } = await cleared((_, t) => (t.patch = (c, reply) => (c === '04' ? lost : reply)));
        expect((await result).stored).toEqual([]);
        await session!.stop();
      }
    });
    test('counts as refused when the codes are still there', async () => {
      const { result, sent } = await cleared((car, t) => {
        t.patch = (c, reply) => (c === '04' ? 'NO DATA' : reply);
        Object.defineProperty(car, 'stored', { get: () => ['P0135'], set: () => {} });
      });
      await expect(result).rejects.toMatchObject({ code: 'refused', message: expect.stringContaining('still there') });
      expect(sent()).toBe(1);
    });
    test('stays open when the codes cannot be read either', async () => {
      for (const [reply, code] of [['NO DATA', 'unconfirmed'], ['7F0478\r44', 'unread']] as const) {
        let isSent = false;
        const { result } = await cleared((_, t) => {
          t.patch = (c, real) => {
            isSent ||= c === '04';
            return c === '04' ? reply : isSent ? 'NO DATA' : real;
          };
        });
        await expect(result).rejects.toMatchObject({ code });
        await session!.stop();
      }
    });
  });

  test('an older car that counts more codes than it lists is asked again, then says so', async () => {
    let times = 1;
    const { session, transports } = begin(new SimCar(), (t) => (t.patch = (c, reply) => (c.startsWith('0101') ? reply.replace(/^4101../, '410182') : c === '03' && times-- > 0 ? '43000000000000' : reply)));
    await until(() => session.state === 'live');
    expect(await session.scanCodes()).toMatchObject({ stored: ['P0135'], missing: 1 });
    expect(transports[0]!.seen.filter((c) => c === '03')).toHaveLength(3);
  });

  test('a lost connection fails the scan instead of hanging', async () => {
    const { session, transports } = begin();
    await until(() => session.state === 'live');
    const scan = session.scanCodes();
    transports[0]!.drop();
    await expect(scan).rejects.toMatchObject({ code: 'disconnected' });
  });
});
