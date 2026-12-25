import type { Settings } from '../model';
import type { Reading } from '../obd/pids';

const KM_PER_MILE = 1.609344;
const LITRES_PER_GALLON = 4.54609;

export const toShown = (km: number, s: Settings): number => (s.distance === 'mi' ? km / KM_PER_MILE : km);
export const fromShown = (value: number, s: Settings): number => (s.distance === 'mi' ? value * KM_PER_MILE : value);
export const distanceUnit = (s: Settings): string => (s.distance === 'mi' ? 'miles' : 'km');
export const speedUnit = (s: Settings): string => (s.distance === 'mi' ? 'mph' : 'km/h');

export const number = (value: number, decimals = 0): string =>
  value.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

export const distance = (km: number, s: Settings, decimals = 1): string => `${number(toShown(km, s), decimals)} ${distanceUnit(s)}`;

export const ECONOMY_UNIT = { l100: 'L/100 km', kmpl: 'km/L', mpg: 'mpg' } as const;

export function economyValue(litres: number, km: number, s: Settings): string | null {
  if (litres <= 0 || km <= 0) return null;
  const kmPerLitre = km / litres;
  if (s.economy === 'kmpl') return number(kmPerLitre, 1);
  if (s.economy === 'mpg') return number((kmPerLitre * LITRES_PER_GALLON) / KM_PER_MILE, 0);
  return number(100 / kmPerLitre, 1);
}

export function economy(litres: number, km: number, s: Settings): string {
  const value = economyValue(litres, km, s);
  return value === null ? 'No fuel data' : `${value} ${ECONOMY_UNIT[s.economy]}`;
}

export function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export const clock = (at: number): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export const day = (at: number): string =>
  new Date(at).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
export const fullDate = (at: number): string =>
  new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
/** For date inputs, in local time. */
export function isoDay(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function money(amount: number, s: Settings): string {
  const gap = /[a-z]$/i.test(s.currency) ? ' ' : '';
  return `${s.currency}${gap}${number(amount, amount < 100 ? 2 : 0)}`;
}

/** A reading in the owner's units. */
export function reading({ key, unit, decimals, say }: Reading, value: number, s: Settings): { text: string; unit: string } {
  if (say) return { text: say(value), unit: '' };
  if (key === 'speed') return { text: number(toShown(value, s)), unit: speedUnit(s) };
  if (unit === 'km') return { text: number(toShown(value, s)), unit: distanceUnit(s) };
  return { text: number(value, decimals), unit };
}
