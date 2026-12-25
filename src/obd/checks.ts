/** Read-only checks that go further than live values: what is asked, and how the answers are judged. */

// Catalytic converter

/** Voltages of both oxygen sensors, read in turn. */
export interface SensorTrace {
  front: number[];
  rear: number[];
}

export type ConverterVerdict = 'good' | 'worn' | 'unclear' | 'front-still';

/** How often the voltage goes from clearly high to clearly low or back, ignoring small ripples. */
export function switches(volts: number[], middle: number, margin: number): number {
  let side = 0;
  let count = 0;
  for (const v of volts) {
    const now = v > middle + margin ? 1 : v < middle - margin ? -1 : 0;
    if (now === 0 || now === side) continue;
    if (side !== 0) count++;
    side = now;
  }
  return count;
}

const at = (volts: number[], share: number): number => [...volts].sort((a, b) => a - b)[Math.floor((volts.length - 1) * share)] ?? 0;

/**
 * The engine swings the mixture on purpose, so the front sensor keeps switching. A working converter
 * soaks up those swings and the rear sensor stays calm. A worn one lets them through.
 */
export function judgeConverter({ front, rear }: SensorTrace): { verdict: ConverterVerdict; frontSwitches: number; rearSwitches: number } {
  const frontSwitches = switches(front, 0.45, 0.1);
  const middle = (at(rear, 0.05) + at(rear, 0.95)) / 2;
  const rearSwitches = switches(rear, middle, 0.1);
  const share = rearSwitches / Math.max(frontSwitches, 1);
  const verdict = frontSwitches < 8 ? 'front-still' : share <= 0.2 ? 'good' : share >= 0.6 ? 'worn' : 'unclear';
  return { verdict, frontSwitches, rearSwitches };
}

// Battery while starting

export interface StartVolts {
  rest: number;
  lowest: number;
  /** A few seconds after the engine started. */
  charging: number;
}

/** 9.6 V while cranking is the usual pass mark for a 12 V battery at room temperature. */
export const judgeStart = ({ lowest }: StartVolts): 'good' | 'tired' | 'weak' => (lowest >= 9.6 ? 'good' : lowest >= 9 ? 'tired' : 'weak');

// The engine's own test results, as cars from before CAN report them

export interface TestResult {
  test: number;
  part: number;
  value: number;
  limit: number;
  /** Whether the value must stay above or below the limit. */
  kind: 'min' | 'max';
  passed: boolean;
}

/** Each reply holds a part number whose top bit says which way the limit works, then the value and the limit. */
export function decodeTests(test: number, answers: number[][]): TestResult[] {
  return answers
    .filter((b) => b.length >= 5)
    .map(([id = 0, a = 0, b = 0, c = 0, d = 0]) => {
      const kind = id & 0x80 ? 'min' : 'max';
      const value = a * 256 + b;
      const limit = c * 256 + d;
      return { test, part: id & 0x7f, value, limit, kind, passed: kind === 'min' ? value >= limit : value <= limit };
    });
}
