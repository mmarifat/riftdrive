/** The shape of the rev ribbon: part of a circle that fills its room exactly and widens towards the end. */
export interface Arc {
  /** The middle of the circle, below the drawing when the room is low and wide. */
  y: number;
  r: number;
  isFlat: boolean;
  thickness: (part: number) => number;
  /** A place on the scale, this far inside the outer edge. */
  point: (part: number, inset: number) => [number, number];
  /** The ribbon between two places, with a hairline gap before it if asked. */
  band: (from: number, to: number, gap?: boolean) => string;
  /** A line across the ribbon, reaching this far past both edges. */
  across: (part: number, past: number) => string;
  /** A line along the outer edge, this far away from it. */
  outside: (from: number, to: number, away: number) => string;
}

/** Room for the line outside the ribbon and for the light around its head. */
const EDGE = 16;
const WIDEST = (112 * Math.PI) / 180;
const GAP = 2.5;

export function arcFor(width: number, height: number): Arc {
  const half = Math.max(width / 2 - EDGE, 20);
  const high = Math.max(height - EDGE - 6, 20);
  const isFlat = high < half;
  const full = Math.min(half * 0.19, high * 0.22);
  // The wide end of a flat ribbon points down.
  const room = isFlat ? high - full : high;
  // Through both lower corners and the middle of the top, or a circle that stops where the room does.
  const r = isFlat ? (half * half + room * room) / (2 * room) : half;
  const reach = isFlat ? Math.asin(half / r) : Math.min(Math.acos(1 - Math.min(room / r, 2)), WIDEST);
  const y = EDGE + r;
  const thin = full * 0.24;
  // Rounding can leave a part just below zero, which has no such power.
  const thickness = (part: number) => thin + (full - thin) * Math.max(part, 0) ** 1.15;
  const point = (part: number, inset: number): [number, number] => {
    const angle = reach * (2 * part - 1);
    return [width / 2 + (r - inset) * Math.sin(angle), y - (r - inset) * Math.cos(angle)];
  };
  const text = ([a, b]: [number, number]) => `${a.toFixed(1)} ${b.toFixed(1)}`;
  const along = (from: number, to: number, inset: (part: number) => number): string[] => {
    const steps = Math.max(2, Math.ceil(Math.abs(to - from) * 64));
    return Array.from({ length: steps + 1 }, (_, i) => {
      const part = from + ((to - from) * i) / steps;
      return text(point(part, inset(part)));
    });
  };
  return {
    y,
    r,
    isFlat,
    thickness,
    point,
    band: (from, to, gap = false) => {
      const start = gap ? Math.min(from + GAP / (2 * reach * r), to) : from;
      return `M${[...along(start, to, () => 0), ...along(to, start, thickness)].join('L')}Z`;
    },
    across: (part, past) => `M${text(point(part, -past))}L${text(point(part, thickness(part) + past))}`,
    outside: (from, to, away) => `M${along(from, to, () => -away).join('L')}`,
  };
}
