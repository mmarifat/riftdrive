import { cleanLines } from './elm';
import { HONDA_ENGINES, HONDA_FIT, HONDA_MODELS, MAKES } from './vin-data';

/** Reads the VIN out of a raw 0902 reply, or null when it is missing or damaged. */
export function readVin(raw: string): string | null {
  const pieces = new Map<number, number[]>();
  let length = Infinity;
  let isCan = false;
  for (const line of cleanLines(raw)) {
    if (/^[0-9A-F]{3}$/.test(line)) {
      length = parseInt(line, 16);
      continue;
    }
    // CAN cars number the pieces "0:", "1:". Older cars repeat 4902 and count up after it.
    const can = /^([0-9A-F]):((?:[0-9A-F]{2})+)$/.exec(line);
    const old = /^4902([0-9A-F]{2})((?:[0-9A-F]{2})+)$/.exec(line);
    const match = can ?? old;
    if (!match) continue;
    isCan ||= can !== null;
    const index = parseInt(match[1]!, 16);
    // With several computers answering, the first copy of each piece is enough.
    if (!pieces.has(index)) pieces.set(index, match[2]!.match(/../g)!.map((h) => parseInt(h, 16)));
  }
  let bytes = [...pieces].sort((a, b) => a[0] - b[0]).flatMap(([, data]) => data);
  if (isCan) bytes = bytes.slice(0, length).slice(3); // 49 02 01
  const vin = String.fromCharCode(...bytes.filter((b) => b !== 0));
  return isVin(vin) ? vin : null;
}

export function isVin(vin: string): boolean {
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin) || /^(.)\1+$/.test(vin)) return false;
  // North America requires a check digit, which catches a garbled reply. Elsewhere the position is free.
  return !/^[1-5]/.test(vin) || checkDigit(vin) === vin[8];
}

function checkDigit(vin: string): string {
  const letters = 'ABCDEFGH-JKLMN-P-R--STUVWXYZ';
  const values = '12345678-12345-7-9--23456789';
  const weights = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
  const sum = [...vin].reduce((total, c, i) => total + Number(/\d/.test(c) ? c : values[letters.indexOf(c)]) * weights[i]!, 0);
  return sum % 11 === 10 ? 'X' : String(sum % 11);
}

export interface VinFacts {
  make: string | null;
  model: string | null;
  year: number | null;
  litres: number | null;
}

export function describeVin(vin: string, thisYear = new Date().getFullYear()): VinFacts {
  const maker = vin.slice(0, 3);
  const make = Object.keys(MAKES).find((name) => MAKES[name]!.split(' ').includes(maker)) ?? null;
  const code = vin.slice(3, 6);
  const isHonda = make === 'Honda';
  const model = !isHonda
    ? null
    : HONDA_FIT.includes(code)
      ? 'Fit'
      : (Object.keys(HONDA_MODELS).find((name) => HONDA_MODELS[name]!.split(' ').includes(code.slice(0, 2))) ?? null);
  // Character 10 is the model year in North America, and for these makers everywhere. Others put anything there.
  const hasYear = /^[1-5]/.test(vin) || ['Honda', 'Volkswagen', 'Audi', 'Škoda', 'SEAT'].includes(make ?? '');
  return { make, model, year: hasYear ? modelYear(vin[9]!, thisYear) : null, litres: isHonda ? (HONDA_ENGINES[code] ?? null) : null };
}

/** The code repeats every 30 years, so it only counts when a single year since OBD began (1996) fits. */
function modelYear(code: string, thisYear: number): number | null {
  const index = 'ABCDEFGHJKLMNPRSTVWXY123456789'.indexOf(code);
  if (index < 0) return null;
  const fits = [1980 + index, 2010 + index].filter((year) => year >= 1996 && year <= thisYear + 1);
  return fits.length === 1 ? fits[0]! : null;
}

export const isHonda = (make: string | null): boolean => make === 'Honda' || make === 'Acura';
