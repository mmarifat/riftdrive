import type { ValueKey } from '../obd/pids';

export interface Recent {
  points: { at: number; value: number }[];
  /** Since connecting. */
  low: number;
  high: number;
}

export const RECENT_MS = 120_000;

/** The last two minutes of every reading, for the small charts beside the numbers. */
export class RecentValues {
  private readonly all = new Map<ValueKey, Recent>();

  add(key: ValueKey, at: number, value: number): void {
    let recent = this.all.get(key);
    if (!recent) this.all.set(key, (recent = { points: [], low: value, high: value }));
    recent.points.push({ at, value });
    while (recent.points[0]!.at < at - RECENT_MS) recent.points.shift();
    recent.low = Math.min(recent.low, value);
    recent.high = Math.max(recent.high, value);
  }

  get(key: ValueKey): Recent | undefined {
    return this.all.get(key);
  }

  clear(): void {
    this.all.clear();
  }
}
