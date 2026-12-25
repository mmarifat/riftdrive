import { expect, test } from 'bun:test';
import { entriesFor } from '../src/ui/screens';

const ids = (isHome: boolean, isLinked: boolean, isCarOpen = false) => entriesFor({ isHome, isLinked, isCarOpen }).map((e) => e.id);
const ALL = ['drive', 'codes', 'trips', 'care', 'setup'] as const;

test('without the adapter a head unit shows a plain home screen, with one way to the saved records', () => {
  expect(ids(true, false)).toEqual(['home', 'drive', 'setup']);
  expect(entriesFor({ isHome: true, isLinked: false, isCarOpen: false })[1]!.label).toBe('Your car');
  expect(ids(true, false, true)).toEqual(['home', ...ALL]);
});

test('the adapter brings the screens of the car back', () => {
  expect(ids(true, true)).toEqual(['home', ...ALL]);
});

test('an app that is not the home screen always lists everything', () => {
  expect(ids(false, false)).toEqual([...ALL]);
  expect(ids(false, true)).toEqual([...ALL]);
});
