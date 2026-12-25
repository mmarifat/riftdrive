import type { SavedScan } from '../model';
import type { Car } from './cars';

/** A stored code the owner has dealt with. The car keeps it until all codes are cleared. */
export interface HandledCode {
  code: string;
  at: number;
  /** The scan it was marked on. */
  scan: string;
}

export interface Mark {
  at: number;
  /** The car has reported the fault again since, so the mark no longer counts. */
  returned: boolean;
}

/** True when the car may know of faults the scan could not show. Cars from before CAN have only the standard lists. */
export const isPartial = (scan: Pick<SavedScan, 'own'>, car: Pick<Car, 'protocol'>): boolean =>
  scan.own ? !scan.own.answered : /^[6-9]$/.test(car.protocol ?? '');

/** What the owner's mark on a code is worth now. Scans run from newest to oldest. */
export function markOn(code: string, handled: HandledCode[], scans: Pick<SavedScan, 'id' | 'kind' | 'stored' | 'pending' | 'own'>[]): Mark | null {
  const mark = handled.find((h) => h.code === code);
  const made = mark ? scans.findIndex((s) => s.id === mark.scan) : -1;
  // Without the scan it was made on, nothing shows whether the fault has returned.
  if (!mark || made < 0) return null;

  // A repaired fault can stay pending until the next full drive, so only a fresh pending code counts.
  let quiet = !scans[made]!.pending?.includes(code);
  let gone = false;
  const { own: held } = scans[made]!;
  const wasOwn = held?.only.includes(code) ?? false;
  const holders = held?.units?.filter((unit) => unit.codes.includes(code)) ?? [];
  for (const { kind, stored, pending, own } of scans.slice(0, made).reverse()) {
    const isStored = stored.includes(code);
    const isPending = pending?.includes(code) ?? false;
    // A scan that could not read the memory a fault is kept in says nothing about it.
    const isHeard = holders.length ? holders.every(({ id }) => own?.units?.some((unit) => unit.id === id)) : own?.answered;
    if (wasOwn && !isStored && !isPending && !isHeard) continue;
    // Nor does clearing reach that memory for certain, so surviving it is no return.
    const isOwn = own?.only.includes(code) ?? false;
    const survivedClearing = kind === 'cleared' && isStored && !isOwn;
    if (survivedClearing || (isPending && quiet && !isOwn) || (gone && (isStored || isPending))) return { at: mark.at, returned: true };
    if (!isStored && !(isOwn && isPending)) gone = true;
    if (pending && !isPending) quiet = true;
  }
  return { at: mark.at, returned: false };
}
