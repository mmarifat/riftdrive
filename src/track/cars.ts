import type { Identity } from '../obd/session';
import { describeVin, isVin, type VinFacts } from '../obd/vin';
import { MAKES } from '../obd/vin-data';

export type Gearbox = 'cvt' | 'auto' | 'manual';
export type Fuel = 'petrol' | 'diesel';

/** One car's profile. Its trips, codes and servicing are stored separately under its id. */
export interface Car {
  id: string;
  name: string;
  /** The owner typed the name, so never replace it. */
  named: boolean;
  vin: string | null;
  make: string | null;
  /** Protocol and supported readings: recognises a car that does not share its VIN. */
  signature: string | null;
  protocol: string | null;
  engineLitres: number | null;
  fuel: Fuel | null;
  gearbox: Gearbox | null;
  /** Where the rev counter on the dashboard ends and where its red begins, as the owner set them. Older profiles lack both. */
  revsTop?: number;
  revsRed?: number;
  /** Multiplies the fuel estimate, learned from fill-ups. */
  fuelFactor: number;
  lastUsed: number;
}

/** Its records sit where version 1.0, which knew only one car, kept them. */
export const FIRST_CAR = 'first';

export const newCar = (id: string, lastUsed: number): Car => ({
  id,
  name: 'My car',
  named: false,
  vin: null,
  make: null,
  signature: null,
  protocol: null,
  engineLitres: null,
  fuel: null,
  gearbox: null,
  fuelFactor: 1,
  lastUsed,
});

/** No car tells its own rev counter's scale, so these are usual ones until the owner sets them. */
export function revCounter(car: Pick<Car, 'fuel' | 'revsTop' | 'revsRed'>): { top: number; red: number } {
  const usual = car.fuel === 'diesel' ? { top: 6000, red: 4500 } : { top: 8000, red: 6200 };
  const top = car.revsTop ?? usual.top;
  return { top, red: Math.min(car.revsRed ?? usual.red, top) };
}

export const hasName = (car: Car): boolean => car.named || car.make !== null;
export const latest = (cars: Car[]): Car | undefined => [...cars].sort((a, b) => b.lastUsed - a.lastUsed)[0];

/** Which saved car just answered, or null when it is one the app has not met. */
export function recognise(cars: Car[], identity: Pick<Identity, 'vin' | 'signature'>): Car | null {
  const { vin, signature } = identity;
  const unclaimed = (car: Car) => car.vin === null && car.signature === null;
  const alike = (car: Car) => car.signature === signature;
  if (vin) {
    return cars.find((car) => car.vin === vin) ?? latest(cars.filter((car) => unclaimed(car) || (car.vin === null && alike(car)))) ?? null;
  }
  return latest(cars.filter(alike)) ?? latest(cars.filter(unclaimed)) ?? null;
}

/** Such as "2006 Honda Jazz", as far as the VIN tells. */
const nameOf = (facts: VinFacts): string | null => (facts.make ? [facts.year, facts.make, facts.model].filter(Boolean).join(' ') : null);

/** What a VIN the owner typed says about the car, for one that does not send its own. Null until it is complete. */
export function readTypedVin(typed: string): { name: string | null; litres: number | null } | null {
  const vin = typed.toUpperCase().replace(/[\s-]/g, '');
  if (!isVin(vin)) return null;
  const facts = describeVin(vin);
  return { name: nameOf(facts), litres: facts.litres };
}

/** Adds what the car said about itself. What the owner entered always wins. */
export function learn(car: Car, identity: Identity): Car {
  const next = { ...car, signature: identity.signature, protocol: identity.protocol, fuel: car.fuel ?? identity.fuel };
  if (!identity.vin) return next;
  const facts = describeVin(identity.vin);
  return {
    ...next,
    vin: identity.vin,
    make: facts.make,
    name: car.named ? car.name : (nameOf(facts) ?? car.name),
    engineLitres: car.engineLitres ?? facts.litres,
  };
}

/** The make from the VIN, or from the name the owner gave. */
export function makeOf(car: Car): string | null {
  return car.make ?? Object.keys(MAKES).find((make) => car.name.toLowerCase().split(/[\s,]+/).includes(make.toLowerCase())) ?? null;
}
