import type { Trip } from './trip';

export interface ServiceItem {
  id: string;
  name: string;
  note: string;
  everyKm: number | null;
  everyMonths: number | null;
  lastKm: number | null;
  lastAt: number | null;
  /** Does not apply to this car. */
  hidden?: boolean;
}

export interface ServiceRecord {
  id: string;
  itemId: string;
  name: string;
  at: number;
  km: number;
}

export interface FillUp {
  id: string;
  at: number;
  km: number;
  litres: number;
  cost: number | null;
  full: boolean;
}

/** Starting points only: intervals differ by market, so each one can be edited in the app. */
export const DEFAULT_SERVICE: ServiceItem[] = [
  item('oil', 'Engine oil and filter', 'Check the level monthly as well.', 10000, 12),
  item('gearbox', 'Gearbox fluid', 'Use exactly the type the maker specifies: automatics and CVTs are damaged by the wrong one.', 40000, 24),
  item('plugs', 'Spark plugs', 'Some engines have two per cylinder.', 40000, null),
  item('air', 'Air filter', '', 30000, 36),
  item('pollen', 'Cabin filter', 'Often behind the glovebox.', 20000, 12),
  item('brake', 'Brake fluid', 'It absorbs water, so it ages even when the car is parked.', null, 36),
  item('valves', 'Valve clearances', 'Many engines adjust their own. Check if yours gets tappety or idles roughly.', 40000, null),
  item('belt', 'Timing belt', 'Engines with a timing chain do not have one. A belt that snaps can wreck the engine, so use the interval in your service book.', 100000, 60),
  item('coolant', 'Coolant', '', 100000, 60),
  item('battery', 'Battery test', '', null, 12),
  item('tyres', 'Tyre rotation', '', 10000, null),
];

function item(id: string, name: string, note: string, everyKm: number | null, everyMonths: number | null): ServiceItem {
  return { id, name, note, everyKm, everyMonths, lastKm: null, lastAt: null };
}

export type DueLevel = 'unknown' | 'ok' | 'soon' | 'due';

export interface Due {
  level: DueLevel;
  kmLeft: number | null;
  daysLeft: number | null;
  /** 0 just done, 1 due now. */
  used: number;
}

const DAY = 86_400_000;

/** Only the limit that is reached first, for places with room for one. */
export function firstLimit(item: ServiceItem, due: Due): Due {
  if (due.kmLeft === null || due.daysLeft === null) return due;
  const byDistance = due.kmLeft / item.everyKm!;
  const byTime = due.daysLeft / (item.everyMonths! * 30.44);
  return byDistance <= byTime ? { ...due, daysLeft: null } : { ...due, kmLeft: null };
}

export function dueState(item: ServiceItem, odometer: number, now: number): Due {
  let kmLeft: number | null = null;
  let daysLeft: number | null = null;
  let used = 0;
  if (item.everyKm && item.lastKm !== null) {
    kmLeft = Math.round(item.lastKm + item.everyKm - odometer);
    used = Math.max(used, 1 - kmLeft / item.everyKm);
  }
  if (item.everyMonths && item.lastAt !== null) {
    const next = new Date(item.lastAt);
    next.setMonth(next.getMonth() + item.everyMonths);
    daysLeft = Math.ceil((next.getTime() - now) / DAY);
    used = Math.max(used, 1 - daysLeft / (item.everyMonths * 30.44));
  }
  if (kmLeft === null && daysLeft === null) return { level: 'unknown', kmLeft, daysLeft, used: 0 };
  const isDue = (kmLeft !== null && kmLeft <= 0) || (daysLeft !== null && daysLeft <= 0);
  const isSoon = (kmLeft !== null && kmLeft <= 1000) || (daysLeft !== null && daysLeft <= 30);
  return { level: isDue ? 'due' : isSoon ? 'soon' : 'ok', kmLeft, daysLeft, used: Math.min(Math.max(used, 0), 1) };
}

export interface Economy {
  km: number;
  litres: number;
}

/** Real consumption between full tanks: part fills count towards the next full one. */
export function tankEconomies(fills: FillUp[]): (Economy & { from: FillUp; to: FillUp })[] {
  const sorted = [...fills].sort((a, b) => a.km - b.km);
  const result: (Economy & { from: FillUp; to: FillUp })[] = [];
  let from: FillUp | null = null;
  let litres = 0;
  for (const fill of sorted) {
    litres += fill.litres;
    if (!fill.full) continue;
    if (from && fill.km > from.km) result.push({ from, to: fill, km: fill.km - from.km, litres });
    from = fill;
    litres = 0;
  }
  return result;
}

/**
 * Compares the last tank with what the app estimated for it. Only trusts tanks where the app
 * recorded nearly all of the distance, otherwise unrecorded trips would skew the result.
 */
export function calibration(fills: FillUp[], trips: Trip[]): number | null {
  const tank = tankEconomies(fills).pop();
  if (!tank) return null;
  const covered = trips.filter((t) => t.startedAt >= tank.from.at && t.endedAt <= tank.to.at);
  const km = covered.reduce((sum, t) => sum + t.km, 0);
  const estimated = covered.reduce((sum, t) => sum + t.rawLitres, 0);
  if (km < 100 || Math.abs(km / tank.km - 1) > 0.1 || estimated <= 0) return null;
  const factor = tank.litres / estimated;
  return factor >= 0.6 && factor <= 1.6 ? factor : null;
}
