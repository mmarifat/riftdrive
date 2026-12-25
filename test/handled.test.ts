import { describe, expect, test } from 'bun:test';
import { isPartial, markOn } from '../src/track/handled';

type Scan = Parameters<typeof markOn>[2][number];
const scan = (id: string, stored: string[], pending: string[] | null = [], kind: Scan['kind'] = 'read'): Scan => ({ id, kind, stored, pending });
const CODE = 'P0135';
const own1 = (answered: boolean) => ({ own: { answered, only: [], trace: [] } });
const marked = [{ code: CODE, at: 5, scan: 'a' }];
/** Scans in the order they happened. The mark is made on scan a. */
const state = (...scans: Scan[]) => markOn(CODE, marked, scans.reverse())?.returned;

describe('a code marked as dealt with', () => {
  test('stays marked while the car merely keeps it', () => {
    expect(state(scan('a', [CODE]))).toBe(false);
    expect(state(scan('a', [CODE]), scan('b', [CODE]), scan('c', [CODE, 'P0301']))).toBe(false);
    expect(state(scan('a', [CODE], null), scan('b', [CODE], null))).toBe(false);
  });
  test('stays marked while a repaired fault is still pending from the last drive', () => {
    expect(state(scan('a', [CODE], [CODE]), scan('b', [CODE], [CODE]), scan('c', [CODE]))).toBe(false);
  });
  test('comes back when the car sees the fault again', () => {
    expect(state(scan('a', [CODE]), scan('b', [CODE], [CODE]))).toBe(true);
    expect(state(scan('a', [CODE], [CODE]), scan('b', [CODE]), scan('c', [CODE], [CODE]))).toBe(true);
  });
  test('comes back when it survives clearing', () => {
    expect(state(scan('a', [CODE]), scan('b', [CODE], [], 'cleared'))).toBe(true);
  });
  test('comes back when it reappears after clearing, stored or pending', () => {
    expect(state(scan('a', [CODE]), scan('b', [], [], 'cleared'), scan('c', [CODE]))).toBe(true);
    expect(state(scan('a', [CODE]), scan('b', [], null, 'cleared'), scan('c', [], [CODE]))).toBe(true);
  });
  test('stays back on every later scan', () => {
    expect(state(scan('a', [CODE]), scan('b', [CODE], [CODE]), scan('c', [CODE]))).toBe(true);
  });
  describe("kept only in the engine computer's own memory", () => {
    const own = (id: string, stored: string[], answered = true, kind: Scan['kind'] = 'read', pending: string[] = []): Scan => ({
      ...scan(id, stored, pending, kind),
      own: { answered, only: [...stored, ...pending], trace: [] },
    });
    test('stays marked when a scan could not read that memory', () => {
      expect(state(own('a', [CODE]), own('b', [], false), own('c', [CODE]))).toBe(false);
      expect(state(own('a', [CODE]), scan('b', []), own('c', [CODE]))).toBe(false);
    });
    test('stays marked when clearing does not reach it, or it fades to pending', () => {
      expect(state(own('a', [CODE]), own('b', [CODE], true, 'cleared'))).toBe(false);
      expect(state(own('a', [CODE]), own('b', [], true, 'read', [CODE]))).toBe(false);
      expect(state(own('a', [CODE]), own('b', [], true, 'read', [CODE]), own('c', [], true, 'read', [CODE]))).toBe(false);
    });
    test('stays marked while the unit that holds it is silent, whatever the others say', () => {
      const units = (s: Scan, ...ids: string[]): Scan => ({ ...s, own: { ...s.own!, units: ids.map((id) => ({ id, codes: id === '1E' ? s.stored : [] })) } });
      expect(state(units(own('a', [CODE]), '10', '1E'), units(own('b', []), '10'), units(own('c', [CODE]), '10', '1E'))).toBe(false);
      expect(state(units(own('a', [CODE]), '10', '1E'), units(own('b', []), '10', '1E'), units(own('c', [CODE]), '10', '1E'))).toBe(true);
    });
    test('comes back after that memory was read without it', () => {
      expect(state(own('a', [CODE]), own('b', []), own('c', [CODE]))).toBe(true);
    });
    test('an ordinary code still returns on a car that never shares it', () => {
      const closed = (s: Scan): Scan => ({ ...s, own: { answered: false, only: [], trace: [] } });
      expect(state(closed(scan('a', [CODE])), closed(scan('b', [])), closed(scan('c', [CODE])))).toBe(true);
    });
  });
  test('a scan is partial when the car may know more', () => {
    expect(isPartial({}, { protocol: '3' })).toBe(false);
    expect(isPartial({}, { protocol: '7' })).toBe(true);
    expect(isPartial(own1(true), { protocol: '7' })).toBe(false);
    expect(isPartial(own1(false), { protocol: '7' })).toBe(true);
  });
  test('counts for nothing once its scan is no longer kept, or on another code', () => {
    expect(markOn(CODE, marked, [scan('z', [CODE])])).toBeNull();
    expect(markOn('P0301', marked, [scan('a', ['P0301'])])).toBeNull();
  });
});
