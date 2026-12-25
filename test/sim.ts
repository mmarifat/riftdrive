import { hex2, ObdError, type Transport } from '../src/obd/elm';

export interface SimSpec {
  vin: string | null;
  /** Newer cars use CAN. Older ones use the slow K-line. */
  can: boolean;
  /** Engine rpm for each km/h, per gear. None means a CVT. */
  gears: number[] | null;
  /** Engine size, for cars that measure air flow instead of manifold pressure. */
  airFlowLitres: number | null;
  stored: string[];
  pending: string[];
  /** 29-bit addresses, as newer Hondas use. */
  longIds?: boolean;
  diesel?: boolean;
  /** A second unit, which answers before the engine does. */
  gearbox?: boolean;
  /** The engine unit's own memory: code and status bits. Left out, it refuses to share it. */
  own?: [string, number][];
}

/** Made-up serial numbers, so none of these is anybody's car. */
export const SIM_JAZZ: SimSpec = { vin: 'JHMGD17506S000000', can: false, gears: null, airFlowLitres: null, stored: ['P0135'], pending: ['P0301'] };
export const SIM_GOLF: SimSpec = { vin: 'WVWZZZ1KZ7W000000', can: true, gears: [125, 68, 45, 34, 28], airFlowLitres: 1.6, stored: ['P0420'], pending: [] };
/** A diesel with a fault in its own memory only: the dashboard shows it, the standard lists do not. */
export const SIM_CIVIC: SimSpec = {
  vin: 'SHHFK37000U000000', can: true, longIds: true, diesel: true, gearbox: true, gears: [125, 68, 45, 34, 28], airFlowLitres: 1.6,
  stored: [], pending: [], own: [['P2199', 0x09], ['P0671', 0x24], ['P0401', 0x50]],
};
export const SIM_NAMELESS: SimSpec = { ...SIM_JAZZ, vin: null };

/** A pretend car: just enough physics that the numbers move together believably. */
export class SimCar {
  /** Counts how often the engine computer has started, because each start forgets the adapter. */
  starts = 1;
  private key = true;
  get ignition(): boolean {
    return this.key;
  }
  set ignition(on: boolean) {
    if (on && !this.key) this.starts++;
    this.key = on;
  }
  engineRunning = true;
  /** Many cars refuse to clear codes until the engine is off. */
  clearsWhileRunning = false;
  stored: string[];
  pending: string[];
  /** Codes whose fault is still there, so they return after a reset. */
  persistent: string[];
  /** Lets the front sensor's swings through to the rear one. */
  converterWorn = false;
  /** How long the mixture takes to swing from rich to lean and back. */
  mixtureMs = 1600;
  /** Test number, part (top bit set for a minimum), value, limit. */
  selfTests: [number, number, number, number][] = [
    [0x01, 0x01, 12, 60],
    [0x05, 0x81, 5806, 1670],
    [0x06, 0x81, 192, 192],
    [0x0a, 0x02, 310, 255],
  ];
  private crankUntil = 0;
  private crankVolts = 0;
  coolant = 34;
  speed = 0;
  rpm = 1400;
  throttle = 4;
  map = 38;
  private target = 0;
  /** How hard the pretend driver accelerates on this stretch. */
  private effort = 0.6;
  private legEnds = 0;
  private last = 0;
  private monitorsReady = true;
  private gear = 0;
  private readonly supported: number[];

  constructor(readonly spec: SimSpec = SIM_JAZZ) {
    this.stored = [...spec.stored];
    this.pending = [...spec.pending];
    this.persistent = [...spec.stored];
    this.supported = SUPPORTED.map((pid) => (pid === 0x0b && spec.airFlowLitres ? 0x10 : pid));
    if (spec.can && !spec.diesel) this.supported.push(0x20, 0x40, 0x51);
  }

  step(now: number): void {
    const dt = this.last ? Math.min((now - this.last) / 1000, 2) : 0;
    this.last = now;
    if (!this.ignition || !this.engineRunning) {
      this.rpm = 0;
      this.speed = Math.max(0, this.speed - 8 * dt);
      this.map = 101;
      return;
    }
    if (now > this.legEnds) {
      this.target = Math.random() < 0.18 ? 0 : 24 + Math.random() ** 1.4 * 88;
      this.effort = 0.35 + Math.random() * 0.55;
      this.legEnds = now + (this.target === 0 ? 7000 : 12000 + Math.random() * 14000);
    }
    const gap = this.target - this.speed;
    const pull = gap > 1 ? Math.min(gap / 14, this.effort) : 0;
    this.speed = Math.max(0, this.speed + (gap > 0 ? pull * 9 : Math.max(gap, -11)) * dt);
    this.throttle += (6 + pull * 52 + this.speed * 0.09 - this.throttle) * Math.min(1, dt * 3);
    this.map += (30 + pull * 55 + this.speed * 0.16 - this.map) * Math.min(1, dt * 3);
    const wanted = this.engineSpeed(pull) + (this.speed < 4 && this.coolant < 60 ? 260 : 0);
    this.rpm += (wanted - this.rpm) * Math.min(1, dt * 2.2) + (Math.random() - 0.5) * 24;
    this.coolant += (this.coolant < 88 ? 0.42 : (90 - this.coolant) * 0.1 + (Math.random() - 0.5)) * dt;
  }

  startEngine(lowest = 10.3, ms = 900): void {
    this.crankVolts = lowest;
    this.crankUntil = Date.now() + ms;
    this.engineRunning = true;
  }

  /** Oxygen sensors jump between rich and lean, with short slopes between. */
  private get mixture(): number {
    return Math.tanh(3 * Math.sin((Date.now() / this.mixtureMs) * 2 * Math.PI));
  }

  clear(): void {
    this.stored = [];
    this.pending = [...this.persistent];
    this.monitorsReady = false;
  }

  private engineSpeed(pull: number): number {
    const { gears } = this.spec;
    // A CVT holds the engine where it wants it rather than climbing through gears.
    if (!gears) return (this.speed < 4 ? 780 : 1150 + this.speed * 14.5) + pull * 1700;
    if (this.speed < 4) this.gear = 0;
    else if (this.speed * gears[this.gear]! > 2100 + pull * 1600 && this.gear < gears.length - 1) this.gear++;
    else if (this.speed * gears[this.gear]! < 1150 && this.gear > 0) this.gear--;
    return Math.max(800 + pull * 700, this.speed * gears[this.gear]!);
  }

  /** Data bytes for a mode 01 request, or null when the car does not support it. */
  live(pid: number): number[] | null {
    if (pid !== 0 && !this.supported.includes(pid)) return null;
    const word = (n: number) => [(n >> 8) & 255, n & 255];
    const byte = (n: number) => [Math.max(0, Math.min(255, Math.round(n)))];
    const wobble = (size: number) => (Math.random() - 0.5) * size;
    switch (pid) {
      case 0x00: return mask(0, this.supported);
      case 0x20: return mask(0x20, this.supported);
      case 0x40: return mask(0x40, this.supported);
      case 0x51: return [1];
      case 0x01: return [(this.stored.length ? 0x80 : 0) | this.stored.length, ...(this.spec.diesel ? [0x0e, 0xe8] : [0x07, 0xe5]), this.monitorsReady ? 0 : 0xe5];
      case 0x03: return [this.coolant < 70 ? 1 : 2, 0];
      case 0x04: return byte((this.map / 101) * 200);
      case 0x05: return byte(this.coolant + 40);
      case 0x06: return byte(128 + wobble(8));
      case 0x07: return byte(131);
      case 0x0b: return byte(this.map);
      case 0x0c: return word(Math.round(this.rpm * 4));
      case 0x0d: return byte(this.speed);
      case 0x0e: return byte((14 + this.speed * 0.15 + wobble(3) + 64) * 2);
      case 0x0f: return byte(24 + 40);
      case 0x10: return word(Math.round((((this.map * (this.rpm / 120) * (this.spec.airFlowLitres ?? 0) * 0.8 * 28.97) / (8.314 * 297)) * 100)));
      case 0x11: return byte(this.throttle * 2.55);
      case 0x14: return [...byte(90 + this.mixture * 72 + wobble(8)), 128];
      case 0x15: return [...byte(this.converterWorn ? 92 + this.mixture * 60 + wobble(10) : 132 + wobble(14)), 255];
      default: return null;
    }
  }

  get volts(): number {
    if (Date.now() < this.crankUntil) return this.crankVolts;
    return this.engineRunning && this.ignition ? 13.9 + (Math.random() - 0.5) * 0.2 : 12.4;
  }
}

const SUPPORTED = [0x01, 0x04, 0x05, 0x06, 0x07, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x11, 0x14, 0x15];

function mask(base: number, pids: number[]): number[] {
  const bytes = [0, 0, 0, 0];
  for (const pid of pids) {
    const i = pid - base - 1;
    if (i >= 0 && i < 32) bytes[i >> 3]! |= 1 << (7 - (i & 7));
  }
  return bytes;
}

function encodeDtc(code: string): number[] {
  const value = ('PCBU'.indexOf(code[0]!) << 14) | parseInt(code.slice(1), 16);
  return [value >> 8, value & 255];
}

export interface SimOptions {
  car?: SimCar;
  /** Roughly what an ISO 9141-2 request takes on the real car. */
  replyMs?: number;
  startupMs?: number;
}

/** Speaks the ELM327 text protocol the way a Vgate does, including its awkward habits. */
export class SimTransport implements Transport {
  readonly label = 'Simulated car';
  onData: (text: string) => void = () => {};
  onClose: () => void = () => {};
  readonly car: SimCar;
  /** Every command received, for tests. */
  readonly seen: string[] = [];
  /** Tests set these to misbehave. */
  mute = false;
  rejectCountHint = false;
  private open = false;
  private busReady = false;
  /** The engine computer start this adapter opened its session with. */
  private session = 0;
  private echo = true;
  headers = false;
  /** The one unit being spoken to, or null for all of them. */
  target: string | null = null;
  /** How many times the engine asks for more time before it answers for its own memory. */
  stalls = 0;
  /** Lets a test spoil a reply after the command has taken effect. */
  patch: (command: string, reply: string) => string = (_, reply) => reply;
  /** Commands this adapter does not know. */
  unknown: string[] = [];
  private readonly replyMs: number;
  private readonly startupMs: number;

  constructor(options: SimOptions = {}) {
    this.car = options.car ?? new SimCar();
    this.replyMs = options.replyMs ?? 110;
    this.startupMs = options.startupMs ?? 1800;
  }

  async connect(): Promise<void> {
    await delay(this.startupMs / 4);
    this.open = true;
  }

  async disconnect(): Promise<void> {
    this.open = false;
  }

  drop(): void {
    this.open = false;
    this.onClose();
  }

  async write(text: string): Promise<void> {
    if (!this.open) throw new ObdError('disconnected', 'The adapter is disconnected.');
    const command = text.replace(/\s+/g, '').toUpperCase();
    if (!command || this.mute) return;
    this.seen.push(command);
    void this.answer(command, text.replace(/\r/g, ''));
  }

  private async answer(command: string, original: string): Promise<void> {
    this.car.step(Date.now());
    const reply = command.startsWith('AT') ? this.adapterReply(command) : await this.carReply(command);
    const echoed = this.echo ? `${original}\r` : '';
    if (command === 'ATE0') this.echo = false;
    // Bluetooth LE hands text over in small pieces, cut at arbitrary points.
    const whole = `${echoed}${this.patch(command, reply)}\r\r>`;
    for (let i = 0; i < whole.length; i += 20) {
      if (!this.open) return;
      this.onData(whole.slice(i, i + 20));
      await delay(0);
    }
  }

  private adapterReply(command: string): string {
    if (this.unknown.some((c) => command.startsWith(c))) return '?';
    if (command === 'ATZ' || command === 'ATD') [this.headers, this.target] = [false, null];
    if (command === 'ATD') return 'OK';
    if (/^ATH[01]$/.test(command)) this.headers = command === 'ATH1';
    if (command.startsWith('ATSH')) this.target = /^ATSH(DB33F1|7DF)$/.test(command) ? null : command.slice(4);
    if (command === 'ATZ' || command === 'ATI') {
      this.echo = command === 'ATZ' ? true : this.echo;
      if (command === 'ATZ') this.busReady = false;
      return '\r\rELM327 v2.3';
    }
    if (command === 'ATRV') return `${this.car.volts.toFixed(1)}V`;
    if (command === 'ATDPN') return this.car.spec.can ? (this.car.spec.longIds ? 'A7' : 'A6') : 'A3';
    if (/^AT(SP|TP|PC|Z)/.test(command)) this.busReady = false;
    return 'OK';
  }

  private async carReply(command: string): Promise<string> {
    let prefix = '';
    if (!this.busReady) {
      await delay(this.startupMs);
      if (!this.car.ignition) return 'SEARCHING...\rUNABLE TO CONNECT';
      this.session = this.car.starts;
      prefix = this.car.spec.can ? 'SEARCHING...\r' : 'BUS INIT: ...OK\r';
      this.busReady = true;
    } else {
      await delay(this.replyMs);
      // The adapter keeps an old session open by itself, not noticing that the car has forgotten it.
      if (!this.car.ignition || (!this.car.spec.can && this.session !== this.car.starts)) return 'NO DATA';
    }
    if (/^01..1$/.test(command) && this.rejectCountHint) return '?';
    const { longIds, gearbox } = this.car.spec;
    const [engine, box] = longIds ? ['DA10F1', 'DA1EF1'] : ['7E0', '7E1'];
    const replies = [
      gearbox && (!this.target || this.target === box) && this.withHeader(this.askGearbox(command), longIds ? '18DAF11E' : '7E9'),
      (!this.target || this.target === engine) && this.withHeader(this.lookUp(command), longIds ? '18DAF110' : '7E8'),
    ].filter(Boolean);
    return prefix + (replies.join('\r') || 'NO DATA');
  }

  /** With headers on, a short reply also shows its length and is padded to eight bytes. */
  private withHeader(reply: string | null, from: string): string | null {
    return reply && this.headers ? `${from}${hex2(reply.length / 2)}${reply.padEnd(14, '0')}` : reply;
  }

  private askGearbox(command: string): string | null {
    const answers: Record<string, string> = { '0100': '410080000000', '0101': '410100000000', '03': '4300', '07': '4700' };
    return answers[command] ?? (this.target ? `7F${command.slice(0, 2)}11` : null);
  }

  private lookUp(command: string): string | null {
    const car = this.car;
    const line = (...bytes: number[]) => bytes.map(hex2).join('');
    const mode = parseInt(command.slice(0, 2), 16);
    const pid = parseInt(command.slice(2, 4), 16);
    if (mode === 1) {
      const data = car.live(pid);
      return data && line(0x41, pid, ...data);
    }
    if (mode === 0x19 || mode === 0x18) {
      if (mode === 0x18 || !car.spec.own) return line(0x7f, mode, 0x11);
      if (this.stalls-- > 0) return line(0x7f, mode, 0x78);
      return canReply([0x59, 0x02, 0xff, ...car.spec.own.flatMap(([code, status]) => [...encodeDtc(code), 0, status])]);
    }
    if (mode === 3 || mode === 7) {
      const codes = mode === 3 ? car.stored : car.pending;
      const bytes = codes.flatMap(encodeDtc);
      if (car.spec.can) return canReply([0x40 + mode, codes.length, ...bytes]);
      const lines: string[] = [];
      for (let i = 0; i < Math.max(bytes.length, 1); i += 6) {
        const six = bytes.slice(i, i + 6);
        while (six.length < 6) six.push(0);
        lines.push(line(0x40 + mode, ...six));
      }
      return lines.join('\r');
    }
    if (mode === 2 && car.stored.length > 0) {
      if (pid === 0x02) return line(0x42, 0x02, 0, ...encodeDtc(car.stored[0]!));
      const frame: Record<number, number[]> = {
        0x00: mask(0, [0x02, 0x04, 0x05, 0x0c, 0x0d]),
        0x04: [92],
        0x05: [58],
        0x0c: [0x17, 0x20],
        0x0d: [31],
      };
      const data = frame[pid];
      return data ? line(0x42, pid, 0, ...data) : null;
    }
    if (mode === 6 && !car.spec.can) {
      if (pid === 0) return line(0x46, 0, 0xff, ...mask(0, car.selfTests.map(([test]) => test)));
      const found = car.selfTests.filter(([test]) => test === pid);
      return found.length ? found.map(([test, part, value, limit]) => line(0x46, test, part, value >> 8, value & 255, limit >> 8, limit & 255)).join('\r') : null;
    }
    if (mode === 9 && pid === 2 && car.spec.vin) {
      const vin = [...car.spec.vin].map((c) => c.charCodeAt(0));
      if (car.spec.can) return canReply([0x49, 0x02, 0x01, ...vin]);
      const padded = [0, 0, 0, ...vin];
      return [0, 1, 2, 3, 4].map((i) => line(0x49, 0x02, i + 1, ...padded.slice(i * 4, i * 4 + 4))).join('\r');
    }
    if (mode === 4) {
      if (car.engineRunning && !car.clearsWhileRunning) return '7F0422';
      car.clear();
      return '44';
    }
    return null;
  }
}

/** CAN splits anything over seven bytes into numbered pieces after a length line. */
function canReply(bytes: number[]): string {
  const hex = bytes.map(hex2).join('');
  if (bytes.length <= 7) return hex;
  const pieces = [hex.slice(0, 12), ...(hex.slice(12).match(/.{1,14}/g) ?? [])];
  return [bytes.length.toString(16).toUpperCase().padStart(3, '0'), ...pieces.map((p, i) => `${(i % 16).toString(16).toUpperCase()}:${p.padEnd(i ? 14 : 12, '0')}`)].join('\r');
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
