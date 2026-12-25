/** Adds trips up into the figures and charts on the statistics screen. */

import { SPEED_BANDS, type Trip } from './trip';

export type Period = 'week' | 'month' | 'year';

export interface Totals {
  trips: number;
  km: number;
  seconds: number;
  idleSeconds: number;
  litres: number;
  /** Distance of the trips that have fuel figures. Economy may only use these. */
  fuelKm: number;
  idleLitres: number;
  /** null until a fuel price is known. */
  cost: number | null;
  /** Distance and hard braking and acceleration of the trips that recorded them. */
  watchedKm: number;
  brakes: number;
  accelerations: number;
  coldSeconds: number;
  watchedSeconds: number;
  bands: number[];
}

/** `price` stands in for trips recorded before a fuel price was entered. */
export function totals(trips: Trip[], factor: number, price: number | null): Totals {
  const sum: Totals = {
    trips: trips.length,
    km: 0,
    seconds: 0,
    idleSeconds: 0,
    litres: 0,
    fuelKm: 0,
    idleLitres: 0,
    cost: null,
    watchedKm: 0,
    brakes: 0,
    accelerations: 0,
    coldSeconds: 0,
    watchedSeconds: 0,
    bands: SPEED_BANDS.map(() => 0),
  };
  for (const trip of trips) {
    const seconds = trip.movingSeconds + trip.idleSeconds;
    sum.km += trip.km;
    sum.seconds += seconds;
    sum.idleSeconds += trip.idleSeconds;
    if (trip.rawLitres > 0) {
      sum.litres += trip.rawLitres * factor;
      sum.fuelKm += trip.km;
      sum.idleLitres += (trip.idleLitres ?? 0) * factor;
      const cost = tripCost(trip, factor, price);
      if (cost !== null) sum.cost = (sum.cost ?? 0) + cost;
    }
    if (trip.bands) {
      sum.watchedKm += trip.km;
      sum.watchedSeconds += seconds;
      sum.coldSeconds += trip.coldSeconds ?? 0;
      trip.bands.forEach((n, i) => (sum.bands[i]! += n));
      for (const { kind } of trip.events ?? []) kind === 'brake' ? sum.brakes++ : sum.accelerations++;
    }
  }
  return sum;
}

export function tripCost(trip: Trip, factor: number, price: number | null): number | null {
  const perLitre = trip.price ?? price;
  return perLitre === null || trip.rawLitres <= 0 ? null : trip.rawLitres * factor * perLitre;
}

export interface Bucket {
  from: number;
  to: number;
}

/** One bucket a day, or a month for the yearly view, ending with today. */
export function buckets(period: Period, now: number): Bucket[] {
  const today = new Date(now);
  const [y, m, d] = [today.getFullYear(), today.getMonth(), today.getDate()];
  const count = { week: 7, month: 30, year: 12 }[period];
  // Whole calendar days and months, so a clock change does not shift them.
  const start = (back: number) => (period === 'year' ? new Date(y, m - back, 1) : new Date(y, m, d - back)).getTime();
  return Array.from({ length: count }, (_, i) => ({ from: start(count - 1 - i), to: start(count - 2 - i) }));
}

/** The same number of days or months just before. */
export function previous(period: Period, now: number): Bucket {
  const first = new Date(buckets(period, now)[0]!.from);
  const [y, m, d] = [first.getFullYear(), first.getMonth(), first.getDate()];
  const from = { week: new Date(y, m, d - 7), month: new Date(y, m, d - 30), year: new Date(y - 1, m, 1) }[period];
  return { from: from.getTime(), to: first.getTime() };
}

export const within = (trips: Trip[], { from, to }: Bucket): Trip[] => trips.filter((t) => t.startedAt >= from && t.startedAt < to);

/** Minutes driven in each hour of the week, Monday first. */
export function weekHours(trips: Trip[]): number[][] {
  const week = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const trip of trips) {
    for (let at = trip.startedAt; at < trip.endedAt; ) {
      const time = new Date(at);
      const next = Math.min(new Date(time).setMinutes(60, 0, 0), trip.endedAt);
      week[(time.getDay() + 6) % 7]![time.getHours()]! += (next - at) / 60_000;
      at = next;
    }
  }
  return week;
}

/** Fuel use by trip length. `edges` are in km; trips without fuel figures are left out. */
export function byLength(trips: Trip[], edges: number[], factor: number): { trips: number; km: number; litres: number }[] {
  const groups = Array.from({ length: edges.length + 1 }, () => ({ trips: 0, km: 0, litres: 0 }));
  for (const trip of trips) {
    if (trip.rawLitres <= 0) continue;
    const group = groups[edges.filter((edge) => trip.km >= edge).length]!;
    group.trips++;
    group.km += trip.km;
    group.litres += trip.rawLitres * factor;
  }
  return groups;
}
