import type { Model } from '../model';
import type { Reading } from '../obd/pids';
import { limitsFor } from '../track/alerts';
import { makeOf } from '../track/cars';
import { WARM_COOLANT } from '../track/trip';

/** A word on whether the value is as it should be, where that can be said without guessing. */
export function judge(model: Model, key: Reading['key'], value: number): { word: string; bad?: boolean } | null {
  const running = (model.live('rpm') ?? 0) > 300;
  switch (key) {
    case 'coolant':
      if (value < WARM_COOLANT) return { word: running ? 'Warming up' : 'Cold' };
      return value < limitsFor(makeOf(model.car)).hot ? { word: 'Normal' } : { word: 'Hot', bad: true };
    case 'volts':
      if (!running) return value < 11.8 ? { word: 'Low', bad: true } : { word: 'Engine off' };
      return value < 12.2 ? { word: 'Not charging', bad: true } : value > 15.2 ? { word: 'Too high', bad: true } : { word: 'Good' };
    case 'load':
      return running ? { word: value < 35 ? 'Easy' : value < 75 ? 'Working' : 'Hard' } : null;
    case 'ltft':
      return Math.abs(value) < 10 ? { word: 'Normal' } : { word: value > 0 ? 'Adding fuel' : 'Cutting fuel', bad: true };
    default:
      return null;
  }
}
