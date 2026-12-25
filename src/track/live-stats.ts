import type { Sample } from './trip';

/** Speed over the whole trip so far, averaged into at most `most` points: light work for a slow head unit. */
export function speedLine(samples: Sample[], most = 100): { t: number; speed: number }[] {
  const size = Math.max(1, Math.ceil(samples.length / most));
  const points: { t: number; speed: number }[] = [];
  for (let i = 0; i < samples.length; i += size) {
    const part = samples.slice(i, i + size);
    points.push({ t: part[part.length - 1]![0], speed: part.reduce((sum, s) => sum + s[1], 0) / part.length });
  }
  return points;
}

/** Distance and raw fuel in equal stretches of the trip so far. Too short a trip gives none. */
export function fuelSlots(samples: Sample[], count = 14): { km: number; litres: number }[] {
  const end = samples[samples.length - 1]?.[0] ?? 0;
  if (end < 60) return [];
  const slots = Array.from({ length: Math.min(count, Math.floor(end / 30)) }, () => ({ km: 0, litres: 0 }));
  for (let i = 1; i < samples.length; i++) {
    const [t, speed, , , , fuel] = samples[i]!;
    const seconds = t - samples[i - 1]![0];
    // A longer gap means the app was asleep.
    if (seconds > 10) continue;
    const slot = slots[Math.min(slots.length - 1, Math.floor((t / end) * slots.length))]!;
    slot.km += (speed / 3600) * seconds;
    slot.litres += ((fuel ?? 0) / 3600) * seconds;
  }
  return slots;
}
