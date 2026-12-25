import { expect, test } from 'bun:test';
import { readTypedVin } from '../src/track/cars';

test('a typed VIN names the car and its engine, whatever its spacing, and an unfinished one does nothing', () => {
  expect(readTypedVin('jhmgd17506s 000000')).toEqual({ name: '2006 Honda Jazz', litres: 1.339 });
  expect(readTypedVin('JHMGD17506S00000')).toBeNull();
  expect(readTypedVin('XYZGD17506S000000')).toEqual({ name: null, litres: null });
});
