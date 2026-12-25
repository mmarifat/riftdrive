import { expect, test } from 'bun:test';
import { newCar, revCounter } from '../src/track/cars';

test('the rev counter follows the fuel until the owner sets it, and its red never lies past its end', () => {
  const car = newCar('a', 0);
  expect(revCounter(car)).toEqual({ top: 8000, red: 6200 });
  expect(revCounter({ ...car, fuel: 'diesel' })).toEqual({ top: 6000, red: 4500 });
  expect(revCounter({ ...car, revsTop: 9000, revsRed: 7500 })).toEqual({ top: 9000, red: 7500 });
  expect(revCounter({ ...car, revsTop: 5000 })).toEqual({ top: 5000, red: 5000 });
});
