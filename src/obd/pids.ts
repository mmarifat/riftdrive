/** Live values the app knows how to read, with how often each one deserves a slot on the bus. */

export type ValueKey =
  | 'rpm'
  | 'speed'
  | 'map'
  | 'maf'
  | 'throttle'
  | 'load'
  | 'timing'
  | 'coolant'
  | 'intake'
  | 'stft'
  | 'ltft'
  | 'o2front'
  | 'o2rear'
  | 'fuelLevel'
  | 'baro'
  | 'ambient'
  | 'fuelRate'
  | 'fuelSystem'
  | 'fuelPressure'
  | 'runTime'
  | 'lampKm'
  | 'egr'
  | 'purge'
  | 'warmUps'
  | 'clearedKm'
  | 'lambdaFront'
  | 'catalyst'
  | 'moduleVolts'
  | 'lambdaTarget'
  | 'pedal'
  | 'oil'
  | 'volts';

export type Group = 'Driving' | 'Engine' | 'Fuel and air' | 'Exhaust' | 'Since the codes were cleared';

export interface PidDefinition {
  key: ValueKey;
  pid: number;
  bytes: number;
  label: string;
  unit: string;
  decimals: number;
  /** Target refresh in ms. Older cars manage only a few replies a second, so slow things wait. */
  every: number;
  group: Group;
  /** What it is and what is normal, for someone who is not a mechanic. */
  about: string;
  decode: (b: number[]) => number;
  /** For a state rather than a quantity. */
  say?: (value: number) => string;
}

const a = (b: number[]) => b[0] ?? 0;
const ab = (b: number[]) => a(b) * 256 + (b[1] ?? 0);
const percent = (b: number[]) => (a(b) * 100) / 255;
const trim = (b: number[]) => ((a(b) - 128) * 100) / 128;

function fuelControl(state: number): string {
  if (state & 2) return 'Adjusting itself';
  if (state & 1) return 'Fixed, warming up';
  if (state & 4) return 'Fixed, hard or coasting';
  if (state & 8) return 'Fixed, because of a fault';
  return state & 16 ? 'Adjusting, one sensor faulty' : 'Off';
}

export const PIDS: PidDefinition[] = [
  { key: 'rpm', pid: 0x0c, bytes: 2, label: 'Engine speed', unit: 'rpm', decimals: 0, every: 400, group: 'Engine', decode: (b) => ab(b) / 4,
    about: 'How fast the engine turns. Most warm engines idle between 600 and 900.' },
  { key: 'speed', pid: 0x0d, bytes: 1, label: 'Road speed', unit: 'km/h', decimals: 0, every: 600, group: 'Driving', decode: a,
    about: 'The speed the engine computer sees. The dashboard usually shows a little more.' },
  { key: 'map', pid: 0x0b, bytes: 1, label: 'Intake pressure', unit: 'kPa', decimals: 0, every: 1000, group: 'Fuel and air', decode: a,
    about: 'Low at idle, near 100 with your foot down.' },
  { key: 'maf', pid: 0x10, bytes: 2, label: 'Air flow', unit: 'g/s', decimals: 1, every: 1000, group: 'Fuel and air', decode: (b) => ab(b) / 100,
    about: 'The air entering the engine. Fuel use is worked out from it.' },
  { key: 'throttle', pid: 0x11, bytes: 1, label: 'Throttle', unit: '%', decimals: 0, every: 2000, group: 'Driving', decode: percent,
    about: 'How far the throttle is open. It does not read 0 with your foot off.' },
  { key: 'load', pid: 0x04, bytes: 1, label: 'Engine effort', unit: '%', decimals: 0, every: 2000, group: 'Engine', decode: percent,
    about: 'How hard the engine is working, out of what it can do at this speed.' },
  { key: 'timing', pid: 0x0e, bytes: 1, label: 'Spark timing', unit: '°', decimals: 0, every: 6000, group: 'Engine', decode: (b) => a(b) / 2 - 64,
    about: 'How early the spark fires before the piston reaches the top. It moves all the time.' },
  { key: 'coolant', pid: 0x05, bytes: 1, label: 'Coolant', unit: '°C', decimals: 0, every: 5000, group: 'Engine', decode: (b) => a(b) - 40,
    about: 'Settles between about 80 and 95 once warm.' },
  { key: 'oil', pid: 0x5c, bytes: 1, label: 'Engine oil', unit: '°C', decimals: 0, every: 10000, group: 'Engine', decode: (b) => a(b) - 40,
    about: 'Warms up more slowly than the coolant.' },
  { key: 'intake', pid: 0x0f, bytes: 1, label: 'Intake air', unit: '°C', decimals: 0, every: 10000, group: 'Fuel and air', decode: (b) => a(b) - 40,
    about: 'The air going into the engine. Warmer than outside in slow traffic.' },
  { key: 'stft', pid: 0x06, bytes: 1, label: 'Fuel correction now', unit: '%', decimals: 1, every: 4000, group: 'Fuel and air', decode: trim,
    about: 'The correction being made right now. It swings constantly.' },
  { key: 'ltft', pid: 0x07, bytes: 1, label: 'Fuel correction learned', unit: '%', decimals: 1, every: 10000, group: 'Fuel and air', decode: trim,
    about: 'What the engine has learned to add or take away. Beyond 10 either way, look for a cause.' },
  { key: 'o2front', pid: 0x14, bytes: 1, label: 'Front oxygen sensor', unit: 'V', decimals: 2, every: 6000, group: 'Exhaust', decode: (b) => a(b) / 200,
    about: 'Before the catalytic converter. Swings between about 0.1 and 0.9 when healthy.' },
  { key: 'o2rear', pid: 0x15, bytes: 1, label: 'Rear oxygen sensor', unit: 'V', decimals: 2, every: 6000, group: 'Exhaust', decode: (b) => a(b) / 200,
    about: 'After the catalytic converter. Fairly steady when the converter works. If it swings like the front one, the converter may be worn.' },
  { key: 'fuelSystem', pid: 0x03, bytes: 1, label: 'Fuel control', unit: '', decimals: 0, every: 10000, group: 'Fuel and air', decode: a, say: fuelControl,
    about: 'Once warm, the engine should adjust its fuel from the oxygen sensor.' },
  { key: 'fuelPressure', pid: 0x0a, bytes: 1, label: 'Fuel pressure', unit: 'kPa', decimals: 0, every: 10000, group: 'Fuel and air', decode: (b) => a(b) * 3,
    about: 'Pressure in the fuel line.' },
  { key: 'runTime', pid: 0x1f, bytes: 2, label: 'Running for', unit: 'min', decimals: 0, every: 30000, group: 'Engine', decode: (b) => ab(b) / 60,
    about: 'Time since the engine started.' },
  { key: 'egr', pid: 0x2c, bytes: 1, label: 'Exhaust recirculation', unit: '%', decimals: 0, every: 10000, group: 'Exhaust', decode: percent,
    about: 'How far the engine opens the valve that feeds exhaust gas back in.' },
  { key: 'purge', pid: 0x2e, bytes: 1, label: 'Fuel vapour purge', unit: '%', decimals: 0, every: 10000, group: 'Fuel and air', decode: percent,
    about: 'Fuel vapour from the tank being burned instead of released.' },
  { key: 'fuelLevel', pid: 0x2f, bytes: 1, label: 'Fuel level', unit: '%', decimals: 0, every: 30000, group: 'Driving', decode: percent,
    about: 'What is left in the tank.' },
  { key: 'lampKm', pid: 0x21, bytes: 2, label: 'Driven with the warning light on', unit: 'km', decimals: 0, every: 60000, group: 'Since the codes were cleared', decode: ab,
    about: 'Goes back to 0 when the light goes out.' },
  { key: 'warmUps', pid: 0x30, bytes: 1, label: 'Warm-ups', unit: '', decimals: 0, every: 60000, group: 'Since the codes were cleared', decode: a,
    about: 'Times the engine has gone from cold to warm. The self-tests need several.' },
  { key: 'clearedKm', pid: 0x31, bytes: 2, label: 'Distance', unit: 'km', decimals: 0, every: 60000, group: 'Since the codes were cleared', decode: ab,
    about: 'How far the car has gone since anyone last cleared its codes.' },
  { key: 'baro', pid: 0x33, bytes: 1, label: 'Outside air pressure', unit: 'kPa', decimals: 0, every: 60000, group: 'Fuel and air', decode: a,
    about: 'About 100 at sea level, less in the hills.' },
  { key: 'lambdaFront', pid: 0x24, bytes: 2, label: 'Air and fuel mix', unit: 'λ', decimals: 2, every: 4000, group: 'Exhaust', decode: (b) => ab(b) / 32768,
    about: '1.00 is a perfect mix. Above is lean, below is rich.' },
  { key: 'catalyst', pid: 0x3c, bytes: 2, label: 'Catalytic converter', unit: '°C', decimals: 0, every: 10000, group: 'Exhaust', decode: (b) => ab(b) / 10 - 40,
    about: 'Needs a few hundred degrees to work.' },
  { key: 'moduleVolts', pid: 0x42, bytes: 2, label: 'Voltage at the engine computer', unit: 'V', decimals: 1, every: 10000, group: 'Engine', decode: (b) => ab(b) / 1000,
    about: 'Should be close to the battery voltage.' },
  { key: 'lambdaTarget', pid: 0x44, bytes: 2, label: 'Mix the engine is aiming for', unit: 'λ', decimals: 2, every: 10000, group: 'Fuel and air', decode: (b) => ab(b) / 32768,
    about: '1.00 in normal driving, less when you accelerate hard.' },
  { key: 'pedal', pid: 0x49, bytes: 1, label: 'Accelerator pedal', unit: '%', decimals: 0, every: 2000, group: 'Driving', decode: percent,
    about: 'How far you press the pedal. It does not read 0 at rest.' },
  { key: 'fuelRate', pid: 0x5e, bytes: 2, label: 'Fuel flow', unit: 'L/h', decimals: 1, every: 1000, group: 'Fuel and air', decode: (b) => ab(b) / 20,
    about: 'Fuel being burned, as the car reports it.' },
  { key: 'ambient', pid: 0x46, bytes: 1, label: 'Outside air', unit: '°C', decimals: 0, every: 30000, group: 'Driving', decode: (b) => a(b) - 40,
    about: 'Outside temperature.' },
];

/** What a screen needs to show a value, whichever way it was read. */
export type Reading = Pick<PidDefinition, 'key' | 'label' | 'unit' | 'decimals' | 'group' | 'about' | 'say'>;

export const BATTERY: Reading = {
  key: 'volts',
  label: 'Battery',
  unit: 'V',
  decimals: 1,
  group: 'Engine',
  about: 'About 12.4 to 14.5 while running. Many cars rest the alternator at light load. Below 12.2 with the engine off, the battery needs charging.',
};

export const PID_BY_KEY = new Map(PIDS.map((p) => [p.key, p]));

/** Battery voltage comes from the adapter's own meter, so it works even when the ignition is off. */
export const VOLTS_EVERY = 5000;

/** Decodes a "which PIDs do you support" bitmask. With several computers answering, any yes counts. */
export function supportedPids(base: number, answers: number[][]): Set<number> {
  const found = new Set<number>();
  for (const bytes of answers) {
    for (let i = 0; i < 32; i++) {
      if (((bytes[i >> 3] ?? 0) >> (7 - (i & 7))) & 1) found.add(base + i + 1);
    }
  }
  return found;
}

export function readVolts(raw: string): number | null {
  const match = /(\d{1,2}\.\d{1,2})\s*V?/i.exec(raw);
  return match ? Number(match[1]) : null;
}
