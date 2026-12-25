export interface Slot<K> {
  key: K;
  every: number;
}

/**
 * Picks the most overdue item each time. On a fast bus everything meets its target; on a slow one
 * all items stretch in proportion, so engine speed stays lively and nothing is starved.
 */
export class Scheduler<K> {
  private readonly last = new Map<K, number>();

  constructor(private slots: Slot<K>[]) {}

  get keys(): K[] {
    return this.slots.map((slot) => slot.key);
  }

  next(now: number): K | null {
    let best: K | null = null;
    let bestScore = -1;
    for (const slot of this.slots) {
      const last = this.last.get(slot.key);
      const score = last === undefined ? Infinity : (now - last) / slot.every;
      if (score > bestScore) {
        best = slot.key;
        bestScore = score;
      }
    }
    if (best !== null) this.last.set(best, now);
    return best;
  }

  drop(key: K): void {
    this.slots = this.slots.filter((slot) => slot.key !== key);
  }
}
