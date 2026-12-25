import { decodeTests, type SensorTrace, type StartVolts, type TestResult } from './checks';
import { decodeDtc, decodeDtcLines, decodeStatus, isDiesel, OWN_MEMORY, type OwnCode, type Status } from './dtc';
import {
  answersTo,
  cleanLines,
  ElmLink,
  hex2,
  messageOf,
  ObdError,
  parseReply,
  sleep,
  type LogDirection,
  type Transport,
} from './elm';
import { PID_BY_KEY, PIDS, readVolts, supportedPids, VOLTS_EVERY, type ValueKey } from './pids';
import { Scheduler } from './scheduler';
import { readVin } from './vin';

export type LinkState =
  | 'off' // not trying
  | 'connecting' // reaching the adapter
  | 'waiting' // adapter fine, engine computer silent: ignition is off
  | 'live'
  | 'retrying'; // lost it, will try again

export interface Reading {
  value: number;
  at: number;
}

export interface LogLine {
  at: number;
  direction: LogDirection;
  text: string;
}

export interface FreezeFrame {
  code: string;
  values: { key: ValueKey; value: number }[];
}

export interface CodeScan {
  at: number;
  status: Status | null;
  stored: string[];
  pending: string[] | null;
  freeze: FreezeFrame | null;
  /** Codes that outlast a clear until the car has proved the repair. Few cars outside North America report them. */
  permanent?: string[] | null;
  /** Stored codes the car counts but did not list, after several tries. */
  missing?: number;
  own?: OwnMemory;
}

/** What the control units keep for themselves. The standard lists hold only faults that affect emissions. */
export interface OwnMemory {
  /** The engine's unit shared its memory. */
  answered: boolean;
  /** The units that shared theirs, and every code in it. Missing from older scans. */
  units?: { id: string; codes: string[] }[];
  /** Codes above that are listed as they are because of this memory alone. */
  only: string[];
  /** The raw exchange, because makers differ and this shows what a car really said. */
  trace: string[];
}

/** What a car says about itself when it first answers. */
export interface Identity {
  /** Many cars from before about 2008 do not share it. */
  vin: string | null;
  protocol: string;
  signature: string;
  fuel: 'petrol' | 'diesel' | null;
}

const PROTOCOLS: Record<string, string> = {
  '1': 'SAE J1850 PWM',
  '2': 'SAE J1850 VPW',
  '3': 'ISO 9141-2',
  '4': 'ISO 14230-4 (slow start)',
  '5': 'ISO 14230-4 (fast start)',
  '6': 'CAN 500k',
  '7': 'CAN 500k',
  '8': 'CAN 250k',
  '9': 'CAN 250k',
};

const RETRY_DELAYS = [2000, 4000, 8000, 15000];
const LOG_LIMIT = 600;

interface Job {
  run: (link: ElmLink) => Promise<void>;
  cancel: (error: ObdError) => void;
}

export class Session {
  state: LinkState = 'off';
  /** The adapter has answered since the owner connected. Until then it may not even be in the car. */
  found = false;
  problem = '';
  adapter = '';
  protocol = '';
  values: Partial<Record<ValueKey, Reading>> = {};
  supported = new Set<number>();
  repliesPerSecond = 0;
  log: LogLine[] = [];

  onChange: () => void = () => {};
  /** Called for each fresh value, for trip recording. */
  onReading: (key: ValueKey) => void = () => {};
  /** Finishes before any reading is taken, so nothing is recorded against the wrong car. */
  onIdentity: (identity: Identity) => Promise<void> = async () => {};

  private stopped = true;
  private transport: Transport | null = null;
  private isCan = false;
  private ecuCount = 1;
  private useCountHint = true;
  private jobs: Job[] = [];
  private replyTimes: number[] = [];
  private lastSent = '';
  private wake: (() => void) | null = null;
  /** The engine computer has answered since the owner connected, so its protocol is known. */
  private proven = false;
  /** Asked once per connection to the adapter, which loses power when moved to another car. */
  private vin: string | null | undefined;

  constructor(
    private readonly makeTransport: () => Transport,
    /** Shrinks waits in tests. */
    private readonly pace = 1,
    /** Tried first. If it fails, the adapter searches the rest. */
    private protocolId = '3',
  ) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.run();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.wake?.();
    const transport = this.transport;
    this.transport = null;
    this.setState('off', '');
    await transport?.disconnect().catch(() => {});
  }

  /** Tries again now instead of after the usual wait. */
  hurry(): void {
    if (this.state === 'retrying') this.wake?.();
  }

  private async run(): Promise<void> {
    let attempt = 0;
    while (!this.stopped) {
      const transport = this.makeTransport();
      this.transport = transport;
      try {
        this.setState(attempt === 0 ? 'connecting' : 'retrying', attempt === 0 ? '' : this.problem);
        const link = new ElmLink(transport, (direction, text) => this.note(direction, text));
        await transport.connect();
        if (this.stopped) break;
        await this.prepareAdapter(link);
        this.found = true;
        attempt = 0;
        this.vin = undefined;
        for (let again = false; !this.stopped; again = true) {
          await this.findEngine(link, again);
          await this.poll(link);
        }
      } catch (error) {
        if (this.stopped) break;
        this.note('note', messageOf(error));
        this.setState('retrying', messageOf(error));
      } finally {
        this.values = {};
        this.cancelJobs(new ObdError('disconnected', 'The connection was lost.'));
        await transport.disconnect().catch(() => {});
      }
      if (this.stopped) break;
      await this.pause(RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length - 1)]!);
      attempt++;
    }
  }

  private async prepareAdapter(link: ElmLink): Promise<void> {
    let banner: string;
    try {
      banner = await link.send('ATZ', 5000);
    } catch (error) {
      if (link.closed) throw error;
      banner = await link.send('ATI', 3000); // some adapters drop the reply to a full reset
      await link.send('ATD'); // and if the reset itself was lost, old addresses must not linger
    }
    this.adapter = cleanLines(banner, false).find((l) => /ELM|OBD|V\d/.test(l)) ?? 'Unknown adapter';
    // Echo, line feeds, spaces and headers off: fewer characters to move. AT1 lets it learn reply times.
    for (const command of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1']) await link.send(command);
    const reply = await link.send(`ATSP${this.proven ? '' : 'A'}${this.protocolId}`);
    if (!/OK/i.test(reply)) await link.send('ATSP0');
  }

  /** Resolves once the engine computer answers. While the ignition is off, keeps checking quietly. */
  private async findEngine(link: ElmLink, again: boolean): Promise<void> {
    this.setState('waiting', '');
    for (let tries = 0; !this.stopped; tries++) {
      try {
        if (again || tries > 0) await this.restartBus(link, tries);
        // The first request triggers the bus start-up and may search every protocol, so allow for it.
        const lines = answersTo(parseReply(await link.send('0100', 25000), '0100'), 1, 0);
        this.ecuCount = lines.length;
        this.supported = supportedPids(0, lines);
        const basics = [...this.supported].sort((a, b) => a - b).map(hex2).join('');
        for (const base of [0x20, 0x40]) {
          if (!this.supported.has(base)) break;
          const command = `01${hex2(base)}`;
          try {
            const more = answersTo(parseReply(await link.send(command), command), 1, base);
            for (const pid of supportedPids(base, more)) this.supported.add(pid);
          } catch (error) {
            if (link.closed) throw error;
            break;
          }
        }
        const id = cleanLines(await link.send('ATDPN'))[0]?.replace(/^A(?=.)/, '') ?? '';
        this.isCan = /^[6-9A-C]$/.test(id);
        this.protocol = PROTOCOLS[id] ?? (id ? `Protocol ${id}` : 'Unknown protocol');
        if (/^[1-9]$/.test(id)) this.protocolId = id;
        if (this.vin === undefined) this.vin = await this.askVin(link);
        await this.onIdentity({ vin: this.vin, protocol: this.protocolId, signature: `${id}:${basics}`, fuel: await this.askFuel(link) });
        if (this.stopped) return;
        this.proven = true;
        this.setState('live', '');
        return;
      } catch (error) {
        if (link.closed) throw error;
        if (error instanceof ObdError && error.code === 'timeout') throw error;
      }
      await this.readVoltage(link);
      this.onChange();
      // Someone turning the key is waiting for this. Later on there is no hurry.
      await this.pause(this.proven && tries < 60 ? 1000 : 4000);
      if (link.closed) throw new ObdError('disconnected', 'The adapter disconnected.');
    }
  }

  /**
   * On older cars the adapter keeps its session going by itself, and does not notice that a
   * restarted engine computer has forgotten it. Closing it makes the next request start afresh.
   */
  private async restartBus(link: ElmLink, tries: number): Promise<void> {
    await link.send('ATPC');
    if (!this.proven) return;
    // The known protocol answers within seconds, while a search can take half a minute. Search now and then in case.
    await link.send(`ATTP${tries % 6 === 5 ? 'A' : ''}${this.protocolId}`);
  }

  private async askVin(link: ElmLink): Promise<string | null> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const raw = await link.send('0902', 10000);
        const vin = readVin(raw);
        if (vin) return vin;
        if (/NO ?DATA|\?|7F ?09/i.test(raw) && attempt > 0) break;
      } catch (error) {
        if (link.closed) throw error;
        break;
      }
    }
    return null;
  }

  private async askFuel(link: ElmLink): Promise<Identity['fuel']> {
    try {
      if (this.supported.has(0x51)) {
        const [type = 0] = await this.readPid(link, 1, 0x51);
        // Hybrids count as the fuel their engine burns.
        if ([1, 17].includes(type)) return 'petrol';
        if ([4, 19].includes(type)) return 'diesel';
      }
    } catch (error) {
      if (link.closed) throw error;
    }
    try {
      // Newer cars that do not name their fuel still say whether they run diesel or petrol self-tests.
      return this.isCan && (await this.readAll(link, 1, 1)).some(isDiesel) ? 'diesel' : null;
    } catch (error) {
      if (link.closed) throw error;
      return null;
    }
  }

  /** Reads live values until the engine computer goes silent. */
  private async poll(link: ElmLink): Promise<void> {
    const scheduler = new Scheduler<ValueKey>([
      ...PIDS.filter((p) => this.supported.has(p.pid)).map((p) => ({ key: p.key, every: p.every })),
      { key: 'volts' as const, every: VOLTS_EVERY },
    ]);
    const strikes = new Map<ValueKey, number>();
    let suspects: ValueKey[] = [];
    let silence = 0;

    while (!this.stopped) {
      const job = this.jobs.shift();
      if (job) {
        await job.run(link);
        continue;
      }
      const key = scheduler.next(Date.now());
      if (!key) return;
      if (key === 'volts') {
        await this.readVoltage(link);
        this.onChange();
        // With no engine values to read, voltage alone must not spin the loop.
        if (scheduler.keys.length === 1) await this.pause(1000);
        continue;
      }
      try {
        const definition = PID_BY_KEY.get(key)!;
        const bytes = await this.readPid(link, 1, definition.pid);
        if (bytes.length < definition.bytes) throw new ObdError('bus', 'Reply too short.');
        this.values[key] = { value: definition.decode(bytes), at: Date.now() };
        silence = 0;
        // Others failed while this one worked, so the fault lies with them, not with the ignition.
        for (const suspect of suspects) {
          const count = (strikes.get(suspect) ?? 0) + 1;
          strikes.set(suspect, count);
          if (count >= 3) scheduler.drop(suspect);
        }
        suspects = [];
        this.countReply();
        this.onReading(key);
        this.onChange();
      } catch (error) {
        if (link.closed) throw error;
        // An adapter that cannot reach the car, or stalls trying, says more than one unanswered question.
        const code = error instanceof ObdError ? error.code : null;
        silence += code === 'no-ecu' ? 5 : code === 'timeout' ? 3 : 1;
        suspects.push(key);
        if (silence >= 5) {
          this.values = {};
          this.cancelJobs(new ObdError('no-ecu', 'The engine computer stopped answering.'));
          this.note('note', 'Engine computer silent, waiting for ignition');
          return;
        }
      }
    }
  }

  private async readPid(link: ElmLink, mode: number, pid: number): Promise<number[]> {
    return (await this.readAll(link, mode, pid))[0]!;
  }

  /** One line for each control unit that answers. */
  private async readAll(link: ElmLink, mode: number, pid: number): Promise<number[][]> {
    const base = hex2(mode) + hex2(pid);
    // "Expect one reply" lets the adapter answer at once instead of waiting for more to arrive.
    const hint = this.useCountHint && this.ecuCount === 1 && !this.isCan;
    try {
      const command = hint ? `${base}1` : base;
      return answersTo(parseReply(await link.send(command), command), mode, pid);
    } catch (error) {
      if (!hint || !(error instanceof ObdError) || error.code !== 'unknown-command') throw error;
      this.useCountHint = false;
      return answersTo(parseReply(await link.send(base), base), mode, pid);
    }
  }

  private async readVoltage(link: ElmLink): Promise<void> {
    try {
      const value = readVolts(await link.send('ATRV'));
      if (value === null) return;
      this.values.volts = { value, at: Date.now() };
      this.onReading('volts');
    } catch (error) {
      if (link.closed) throw error;
    }
  }

  /** Runs `task` between live readings. */
  private schedule<T>(task: (link: ElmLink) => Promise<T>): Promise<T> {
    if (this.state !== 'live') {
      return Promise.reject(new ObdError('no-ecu', 'Switch the ignition on and connect first.'));
    }
    return new Promise<T>((resolve, reject) => {
      this.jobs.push({
        run: (link) => task(link).then(resolve, reject),
        cancel: reject,
      });
    });
  }

  private cancelJobs(error: ObdError): void {
    for (const job of this.jobs.splice(0)) job.cancel(error);
  }

  scanCodes(): Promise<CodeScan> {
    return this.schedule((link) => this.readCodes(link));
  }

  private async readCodes(link: ElmLink): Promise<CodeScan> {
    const since = Date.now();
    let status: Status | null = null;
    try {
      const lines = (await this.readAll(link, 1, 1)).filter((line) => line.length >= 4);
      if (lines.length) status = decodeStatus(lines, this.isCan);
    } catch (error) {
      if (link.closed) throw error;
    }
    const list = await this.readCodeList(link, 3, status?.count);
    if (list === null && status === null) {
      throw new ObdError('no-data', 'The car did not answer the fault code request. Try again.');
    }
    const stored = list?.codes ?? [];
    // Silence may mean "none", but only if the status report agrees. Newer cars have another memory to ask.
    if (!this.isCan && stored.length === 0 && status && status.count > 0) {
      throw new ObdError(
        'bus',
        `The car reports ${status.count} stored code${status.count === 1 ? '' : 's'} but did not list them. Try again.`,
      );
    }
    const pending = (await this.readCodeList(link, 7))?.codes ?? null;
    const freeze = stored.length ? await this.readFreezeFrame(link) : null;
    const missing = Math.max(0, (status?.count ?? 0) - (list?.listed ?? 0));
    const scan: CodeScan = { at: Date.now(), status, stored, pending, freeze, ...(missing && { missing }) };
    return this.isCan ? this.addOwnMemory(link, scan, since) : scan;
  }

  /** Newer cars keep more faults than the standard lists show. This only reads, and never spoils a scan that worked. */
  private async addOwnMemory(link: ElmLink, scan: CodeScan, since: number): Promise<CodeScan> {
    const attempt = async <T>(task: Promise<T>): Promise<T | null> => {
      try {
        return await task;
      } catch (error) {
        if (link.closed) throw error;
        return null;
      }
    };
    const permanent = (await attempt(this.readCodeList(link, 0x0a)))?.codes ?? null;
    const units = (await attempt(this.askEachUnit(link, () => this.readMemory(link)))) ?? [];
    const found = units.flatMap(({ answer }) => answer ?? []);
    const engines = units.filter((unit) => unit.isEngine);
    const codesOf = (isSet: boolean, known: string[]) => [...new Set(found.filter((c) => c.isSet === isSet).map((c) => c.code))].filter((code) => !known.includes(code));
    const set = codesOf(true, scan.stored);
    const seen = codesOf(false, [...scan.stored, ...set, ...(scan.pending ?? [])]);
    const trace = this.log.filter((l) => l.at >= since && l.direction !== 'note').map((l) => `${l.direction === 'sent' ? '> ' : ''}${l.text}`);
    return {
      ...scan,
      stored: [...scan.stored, ...set],
      pending: seen.length ? [...(scan.pending ?? []), ...seen] : scan.pending,
      permanent,
      own: {
        answered: engines.length > 0 && engines.every(({ answer }) => answer !== null),
        only: [...set, ...seen],
        units: units.flatMap(({ id, answer }) => (answer ? [{ id, codes: [...new Set(answer.map((c) => c.code))] }] : [])),
        trace,
      },
    };
  }

  /** Changes adapter settings for one task, then puts them back and checks that the car still answers. */
  private async withSettings<T>(link: ElmLink, task: (set: (command: string, back: string) => Promise<boolean>) => Promise<T>): Promise<T> {
    const undo = new Set<string>();
    try {
      return await task(async (command, back) => {
        // A lost or garbled reply does not mean the change was lost too, so only a plain "?" needs no undoing.
        const isNew = !undo.has(back);
        undo.add(back);
        const reply = await link.send(command);
        if (isNew && cleanLines(reply).includes('?')) undo.delete(back);
        return /OK/i.test(reply);
      });
    } finally {
      try {
        for (const command of undo) if (!/OK/i.test(await link.send(command))) throw new ObdError('unknown-command', `The adapter refused ${command}.`);
        if (undo.size) answersTo(parseReply(await link.send('0100', 5000), '0100'), 1, 0);
      } catch {
        // Left half changed, the adapter would garble every later reading. Reconnecting resets it.
        link.close();
      }
    }
  }

  /** Speaks to each unit by its own address, one at a time. */
  private async askEachUnit<T>(link: ElmLink, ask: () => Promise<T>): Promise<{ id: string; isEngine: boolean; answer: T }[]> {
    if (!/^[6-9]$/.test(this.protocolId)) return [];
    const isLong = /[79]/.test(this.protocolId);
    const units = await this.withSettings(link, async (set) => {
      if (!(await set('ATH1', 'ATH0'))) return [];
      const senders = cleanLines(await link.send('0100', 5000)).map((line) => (isLong ? /^18DAF1(..)/ : /^7E([89A-F])/).exec(line)?.[1]);
      return [...new Set(senders.filter((unit) => unit !== undefined))];
    });
    if (link.closed || units.length === 0) return [];
    return this.withSettings(link, async (set) => {
      // A unit with a lot to say may ask for more time.
      await set('ATAT0', 'ATAT1');
      await set('ATSTFF', 'ATST32');
      const answers: { id: string; isEngine: boolean; answer: T }[] = [];
      for (const unit of units) {
        const isEngine = isLong ? /^1[0-7]$/.test(unit) : unit === '8';
        const isReached = await set(`ATSH${isLong ? `DA${unit}F1` : `7E${parseInt(unit, 16) - 8}`}`, `ATSH${isLong ? 'DB33F1' : '7DF'}`);
        if (!isReached) return [];
        answers.push({ id: unit, isEngine, answer: await ask() });
      }
      return answers;
    });
  }

  /** The fault memory of the unit being spoken to, or null when it does not share it. */
  private async readMemory(link: ElmLink): Promise<OwnCode[] | null> {
    for (const { command, mode, decode } of OWN_MEMORY) {
      for (let attempt = 0; attempt < 3; attempt++) {
        let raw = '';
        try {
          raw = await link.send(command, 10000);
          return answersTo(parseReply(raw, command), mode).flatMap(decode);
        } catch (error) {
          if (link.closed) throw error;
          const code = error instanceof ObdError ? error.code : null;
          // Silence from one unit must not cost what the others said.
          if (code === 'timeout') return null;
          // "Busy", "still working on it" and a damaged reply are worth another try. A refusal is final.
          const reason = new RegExp(`7F${hex2(mode)}(21|78)`).exec(cleanLines(raw).join(' '))?.[1];
          if (!reason && code !== 'bus') break;
          // Asking again starts the work over, so a unit that is still at it gets the five seconds it may take.
          await this.pause(reason === '78' ? 5000 : 1000);
        }
      }
    }
    return null;
  }

  /**
   * null means the car stayed silent, which is different from an explicit "no codes".
   * `listed` counts them before duplicates go, to compare with the number the car reports.
   */
  private async readCodeList(link: ElmLink, mode: 3 | 7 | 0x0a, expected = 0): Promise<{ codes: string[]; listed: number } | null> {
    const command = hex2(mode);
    const read = async () => {
      const lines = answersTo(parseReply(await link.send(command, 8000), command), mode);
      if (this.isCan && lines.some(([count = 0, ...codes]) => codes.length < count * 2)) throw new ObdError('bus', 'Part of the reply is missing.');
      return { codes: decodeDtcLines(lines, this.isCan), listed: this.isCan ? lines.reduce((sum, [count = 0]) => sum + count, 0) : lines.flatMap((line) => decodeDtcLines([line], false)).length };
    };
    for (let attempt = 0; ; attempt++) {
      try {
        const list = await read();
        if (list.listed >= expected || attempt >= 2) return list;
      } catch (error) {
        if (link.closed || !(error instanceof ObdError)) throw error;
        if (error.code === 'no-data' || error.code === 'refused') return null;
        if (attempt < 2) continue;
        // Units that talk over each other can still be asked one by one.
        const lists = this.isCan ? (await this.askEachUnit(link, () => read().catch(() => null))).map(({ answer }) => answer) : [];
        const answered = lists.filter((list) => list !== null);
        if (link.closed || !answered.length) throw error;
        return { codes: [...new Set(answered.flatMap((list) => list.codes))], listed: answered.reduce((sum, list) => sum + list.listed, 0) };
      }
    }
  }

  private async readFreezeFrame(link: ElmLink): Promise<FreezeFrame | null> {
    let from = 0;
    const readAll = async (pid: number) => {
      const command = `02${hex2(pid)}00`;
      const lines = answersTo(parseReply(await link.send(command), command), 2, pid);
      return lines.map((line) => line.slice(1)); // first byte repeats the frame number
    };
    const read = async (pid: number) => {
      const lines = await readAll(pid);
      return lines[from] ?? lines[0]!;
    };
    try {
      const frames = await readAll(0x02);
      // Units without a snapshot answer with zeros.
      from = frames.findIndex(([high, low]) => high || low);
      if (from < 0) return null;
      const [high = 0, low = 0] = frames[from]!;
      const available = supportedPids(0, [await read(0x00)]);
      const values: FreezeFrame['values'] = [];
      for (const definition of PIDS) {
        if (!available.has(definition.pid)) continue;
        try {
          const bytes = await read(definition.pid);
          if (bytes.length >= definition.bytes) {
            values.push({ key: definition.key, value: definition.decode(bytes) });
          }
        } catch (error) {
          if (link.closed) throw error;
        }
      }
      return { code: decodeDtc(high, low), values };
    } catch (error) {
      if (link.closed) throw error;
      return null; // plenty of cars this age store no snapshot
    }
  }

  /**
   * Clears codes, then reads them again so the result shown is what the car now says.
   * Every car accepts this with the engine off. Some also do with it running, which is only tried standing still.
   */
  clearCodes(evenRunning = false): Promise<CodeScan> {
    return this.schedule(async (link) => {
      const guard = evenRunning ? 'speed' : 'rpm';
      let value: number;
      try {
        const { pid, bytes, decode } = PID_BY_KEY.get(guard)!;
        const answers = await this.readAll(link, 1, pid);
        if (answers.some((answer) => answer.length < bytes)) throw new ObdError('bus', 'Reply too short.');
        value = Math.max(...answers.map(decode));
      } catch (error) {
        if (link.closed) throw error;
        throw new ObdError('no-data', 'Could not check that it is safe to clear, so nothing was erased. Try again.');
      }
      if (value > 0) {
        throw new ObdError('engine-running', evenRunning ? 'Stop the car first.' : 'Switch the engine off, turn the ignition back on, then clear.');
      }
      const lines = cleanLines(await link.send('04', 10000).catch(() => ''));
      // One unit can agree while another says the conditions are not right.
      if (lines.some((line) => /^7F04(?!78)/.test(line))) throw new ObdError('refused', 'The car refused to clear its codes.');
      // From here on it may have worked, so nothing below may lead to a second clear the owner did not ask for.
      if (link.closed) throw new ObdError('unconfirmed', 'The connection dropped while clearing, so the codes may or may not be gone.');
      // "Still working on it" counts for nothing until a yes follows.
      const isConfirmed = /^44/.test(lines.filter((line) => /^(44|7F0478)/.test(line)).at(-1) ?? '');
      this.note('note', isConfirmed ? 'Codes cleared' : 'The car did not confirm the reset');
      await this.pause(1500);
      const scan = await this.readCodes(link).catch(() => {
        if (isConfirmed) throw new ObdError('unread', 'The car confirmed the reset, but did not list its codes afterwards.');
        throw new ObdError('unconfirmed', 'The car did not say whether it cleared the codes.');
      });
      const isLeft = !!scan.status?.count || scan.stored.some((code) => !scan.own?.only.includes(code));
      if (!isConfirmed && isLeft) throw new ObdError('refused', 'The car did not confirm the reset, and its codes are still there.');
      return scan;
    });
  }

  /** Whether this car can answer the converter check. */
  get hasBothSensors(): boolean {
    return this.supported.has(0x14) && this.supported.has(0x15);
  }

  /** Cars from about 2008 on. */
  get usesCan(): boolean {
    return this.isCan;
  }

  /** Reads one value outside the usual round and shares it like any other. */
  private async readNow(link: ElmLink, key: ValueKey): Promise<number> {
    const { pid, decode } = PID_BY_KEY.get(key)!;
    const value = decode(await this.readPid(link, 1, pid));
    this.values[key] = { value, at: Date.now() };
    this.onReading(key);
    this.onChange();
    return value;
  }

  /** Reads both oxygen sensors as fast as the car allows, leaving the other readings aside meanwhile. */
  watchSensors(ms: number, signal: AbortSignal, onStep: (trace: SensorTrace) => void): Promise<SensorTrace> {
    return this.schedule(async (link) => {
      const trace: SensorTrace = { front: [], rear: [] };
      const end = Date.now() + ms;
      let rpmAt = 0;
      let misses = 0;
      while (Date.now() < end && !this.stopped && !signal.aborted) {
        try {
          if (Date.now() - rpmAt > 2000) {
            await this.readNow(link, 'rpm');
            rpmAt = Date.now();
          }
          const front = await this.readNow(link, 'o2front');
          const rear = await this.readNow(link, 'o2rear');
          trace.front.push(front);
          trace.rear.push(rear);
          onStep(trace);
        } catch (error) {
          if (link.closed || ++misses > 5) throw error;
        }
      }
      return trace;
    });
  }

  /** Watches the battery voltage while the owner starts the engine. null when it was not started in time. */
  watchStart(ms: number, signal: AbortSignal, onReady: () => void): Promise<StartVolts | null> {
    return this.schedule(async (link) => {
      if ((await this.readNow(link, 'rpm')) > 0) throw new ObdError('engine-running', 'Switch the engine off first, then turn the ignition on without starting.');
      const read = async () => {
        await this.readVoltage(link);
        this.onChange();
        return this.values.volts?.value ?? 0;
      };
      let rest = 0;
      for (let i = 0; i < 6; i++) rest = Math.max(rest, await read());
      onReady();
      let lowest = rest;
      let dippedAt: number | null = null;
      const end = Date.now() + ms;
      while (Date.now() < end && !this.stopped && !signal.aborted) {
        const now = await read();
        // Lamps and the fuel pump take a few tenths. Only the starter takes this much.
        if (now > 0 && now < rest - 0.8) dippedAt ??= Date.now();
        if (now > 0) lowest = Math.min(lowest, now);
        if (dippedAt !== null && Date.now() - dippedAt > 6000 * this.pace) return { rest, lowest, charging: now };
      }
      return null;
    });
  }

  /** What the engine measured in its own self-tests, with the limits it judged them by. */
  readTests(): Promise<TestResult[]> {
    return this.schedule(async (link) => {
      if (this.isCan) throw new ObdError('refused', 'Cars from about 2008 on report these in another way, which this app does not read yet.');
      const ask = async (test: number) => {
        const command = `06${hex2(test)}`;
        return answersTo(parseReply(await link.send(command, 8000), command), 6, test);
      };
      const tests = new Set<number>();
      try {
        for (const base of [0, 0x20, 0x40, 0x60]) {
          if (base > 0 && !tests.has(base)) break;
          // The list may start with a filler byte, so count from the end.
          for (const id of supportedPids(base, (await ask(base)).map((b) => b.slice(-4)))) tests.add(id);
        }
      } catch (error) {
        if (link.closed) throw error;
        if (tests.size === 0) throw new ObdError('no-data', 'This car did not share its test results.');
      }
      const results: TestResult[] = [];
      for (const test of tests) {
        if (test % 0x20 === 0) continue;
        try {
          results.push(...decodeTests(test, await ask(test)));
        } catch (error) {
          if (link.closed) throw error;
        }
      }
      return results;
    });
  }

  /** Lets the console send read-only requests. Anything that could change the car is refused. */
  sendRaw(command: string): Promise<string> {
    const tidy = command.toUpperCase().replace(/\s+/g, '');
    if (!isReadOnly(tidy)) {
      return Promise.reject(
        new ObdError('refused', 'The console only sends read requests (01, 02, 03, 05, 06, 07, 09, 0A) and questions to the adapter (ATI, ATRV, ATDP, ATDPN).'),
      );
    }
    return this.schedule((link) => link.send(tidy, 10000)).then((raw) =>
      cleanLines(raw, false).join('\n'),
    );
  }

  private countReply(): void {
    const now = Date.now();
    this.replyTimes.push(now);
    while (this.replyTimes[0]! < now - 5000) this.replyTimes.shift();
    this.repliesPerSecond = this.replyTimes.length / 5;
  }

  private setState(state: LinkState, problem: string): void {
    this.state = state;
    this.problem = problem;
    this.onChange();
  }

  private note(direction: LogDirection, text: string): void {
    if (direction === 'sent') this.lastSent = text;
    // The log gets shared when asking for help, and a VIN identifies the owner's car.
    if (direction === 'received' && this.lastSent.replace(/\s/g, '').startsWith('0902')) text = hideVin(text);
    this.log.push({ at: Date.now(), direction, text });
    if (this.log.length > LOG_LIMIT) this.log.splice(0, this.log.length - LOG_LIMIT);
  }

  private async pause(ms: number): Promise<void> {
    await Promise.race([
      sleep(ms * this.pace),
      new Promise<void>((resolve) => {
        this.wake = resolve;
      }),
    ]);
    this.wake = null;
  }
}

export function isReadOnly(command: string): boolean {
  // Everything else changes how the adapter talks, which can break readings or turn a harmless request into another one.
  if (/^AT/.test(command)) return /^AT(I|@[12]|RV|DPN?|KW|CS|IGN|PPS)$/.test(command);
  return /^0[1235679A][0-9A-F]*$/.test(command);
}

/** Keeps the shape of the reply, which is what helps when it cannot be read. */
export const hideVin = (reply: string): string =>
  reply
    .split(' | ')
    .map((line) => line.replace(/ /g, ''))
    .join(' | ')
    .replace(/(4902..)([0-9A-F]+)/g, (_, head: string, data: string) => head + 'x'.repeat(data.length))
    .replace(/([1-9A-F]:)([0-9A-F]+)/g, (_, head: string, data: string) => head + 'x'.repeat(data.length));
