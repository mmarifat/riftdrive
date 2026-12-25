import { DTC, HONDA_DTC, type DtcInfo, type Urgency } from './dtc-data';
import { hex2, ObdError } from './elm';
import { isHonda } from './vin';

export function decodeDtc(high: number, low: number): string {
  const system = 'PCBU'[high >> 6]!;
  return `${system}${(high >> 4) & 3}${(high & 15).toString(16).toUpperCase()}${hex2(low)}`;
}

/** Reads the codes out of mode 03/07 data lines. Pairs of zeros are padding. */
export function decodeDtcLines(lines: number[][], isCan: boolean): string[] {
  const codes = new Set<string>();
  for (const line of lines) {
    // CAN cars put a count first; older cars send three codes per line without one.
    const bytes = isCan ? line.slice(1) : line;
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      const high = bytes[i]!;
      const low = bytes[i + 1]!;
      if (high !== 0 || low !== 0) codes.add(decodeDtc(high, low));
    }
  }
  return [...codes];
}

export interface OwnCode {
  code: string;
  /** Confirmed, or asking for a warning. Otherwise seen, but not often enough yet. */
  isSet: boolean;
}

/** Confirmed, pending, failing now, failed since the last clear, or asking for a warning. The rest are tests that never failed. */
const EVER_FAILED = 0xad;
const IS_SET = 0x88;
/** Asks a control unit for its own fault memory, wider than the emissions list. Newer units know the first, some older ones one of the others. */
export const OWN_MEMORY = [
  { command: `1902${hex2(EVER_FAILED)}`, mode: 0x19, decode: decodeOwnCodes },
  { command: '1800FF00', mode: 0x18, decode: decodeOldOwnCodes },
  { command: '1802FF00', mode: 0x18, decode: decodeOldOwnCodes },
];

/** After the mode: report type, status bits the unit keeps, then code, failure type and status for each fault. */
function decodeOwnCodes(b: number[]): OwnCode[] {
  if (b[0] !== 2 || b.length < 2 || (b.length - 2) % 4) throw new ObdError('bus', 'Part of the reply is missing.');
  return groupsOf(4, b.slice(2))
    // Four equal bytes are filler, which some adapters pass on.
    .filter((group) => group[3]! & EVER_FAILED && new Set(group).size > 1)
    .map(([high, low, , status]) => ({ code: decodeDtc(high!, low!), isSet: (status! & IS_SET) !== 0 }));
}

/** After the mode: a count, then code and status for each fault. Bit 5 means stored, bit 7 a warning light. */
function decodeOldOwnCodes(b: number[]): OwnCode[] {
  const [count = 0, ...rest] = b;
  if (!b.length || rest.length < count * 3) throw new ObdError('bus', 'Part of the reply is missing.');
  return groupsOf(3, rest.slice(0, count * 3)).filter(([, , status]) => status! & 0xe0).map(([high, low, status]) => ({ code: decodeDtc(high!, low!), isSet: (status! & 0xa0) !== 0 }));
}

const groupsOf = (size: number, bytes: number[]): number[][] =>
  Array.from({ length: Math.floor(bytes.length / size) }, (_, i) => bytes.slice(i * size, (i + 1) * size)).filter(([high, low]) => high || low);

export interface DescribedDtc extends DtcInfo {
  code: string;
  known: boolean;
  /** The maker's own code, which means something else on another make. */
  makerSpecific: boolean;
}

const FAMILY: Record<string, string> = {
  P00: 'Fuel, air or valve timing',
  P01: 'Fuel or air metering',
  P02: 'Fuel injection',
  P03: 'Ignition or misfire',
  P04: 'Emissions control',
  P05: 'Speed or idle control',
  P06: 'Engine computer',
  P07: 'Gearbox',
  P08: 'Gearbox',
};

export function describeDtc(code: string, make: string | null): DescribedDtc {
  const makerSpecific = /^[PCBU][13]/.test(code);
  const info = makerSpecific ? (isHonda(make) ? HONDA_DTC[code] : undefined) : DTC[code];
  if (info) return { ...info, code, known: true, makerSpecific };
  const family = FAMILY[code.slice(0, 3)];
  const title = family
    ? `${family} fault, not in this app's list`
    : makerSpecific
      ? `${make ?? 'Maker'}-specific fault, not in this app's list`
      : "Fault not in this app's list";
  return { code, title, known: false, makerSpecific };
}

export const URGENCY_TEXT: Record<Urgency, string> = {
  stop: 'Avoid driving until it is checked',
  soon: 'Get it checked soon',
  plan: 'Safe to drive, plan a repair',
};

export interface Monitor {
  name: string;
  ready: boolean;
}

export interface Status {
  lampOn: boolean;
  count: number;
  monitors: Monitor[];
}

const CONTINUOUS = ['Misfire', 'Fuel system', 'Components'];
const PETROL_TESTS = [
  'Catalytic converter',
  'Heated catalyst',
  'Fuel vapour system',
  'Secondary air',
  'Air conditioning',
  'Oxygen sensors',
  'Oxygen sensor heaters',
  'Exhaust gas recirculation',
];
/** Newer diesels use the same bits for other tests, and say so. On older cars that bit means nothing. */
const DIESEL_TESTS = ['Catalytic converter', 'NOx reduction', null, 'Boost pressure', null, 'Exhaust gas sensors', 'Particulate filter', 'Exhaust gas recirculation'];

export const isDiesel = (b: number[]): boolean => ((b[1] ?? 0) & 8) !== 0;

/** Mode 01 PID 01: warning light, number of codes, and which self-tests have finished. One line for each unit that answers. */
export function decodeStatus(lines: number[][], isCan: boolean): Status {
  const status: Status = { lampOn: false, count: 0, monitors: [] };
  const add = (name: string | null | undefined, ready: boolean) => {
    if (!name) return;
    const known = status.monitors.find((m) => m.name === name);
    if (known) known.ready &&= ready;
    else status.monitors.push({ name, ready });
  };
  for (const b of lines) {
    const [a = 0, continuous = 0, supported = 0, incomplete = 0] = b;
    status.lampOn ||= (a & 0x80) !== 0;
    status.count += a & 0x7f;
    CONTINUOUS.forEach((name, i) => {
      if ((continuous >> i) & 1) add(name, !((continuous >> (i + 4)) & 1));
    });
    (isCan && isDiesel(b) ? DIESEL_TESTS : PETROL_TESTS).forEach((name, i) => {
      if ((supported >> i) & 1) add(name, !((incomplete >> i) & 1));
    });
  }
  return status;
}
