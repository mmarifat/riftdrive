/**
 * Where this car's engine speed usually sits at each road speed. With gears it
 * forms one line per gear, with a CVT a band. A slipping clutch or belt shows up as points above it.
 */
export const MAP_SPEED = { max: 160, step: 5 };
export const MAP_RPM = { max: 7000, step: 250 };
export const MAP_COLUMNS = MAP_SPEED.max / MAP_SPEED.step;
export const MAP_ROWS = MAP_RPM.max / MAP_RPM.step;

export type RatioMap = number[];

export const emptyMap = (): RatioMap => new Array<number>(MAP_COLUMNS * MAP_ROWS).fill(0);

export function addToMap(map: RatioMap, speed: number, rpm: number): void {
  if (speed < 1 || rpm < 300) return;
  const column = Math.min(Math.floor(speed / MAP_SPEED.step), MAP_COLUMNS - 1);
  const row = Math.min(Math.floor(rpm / MAP_RPM.step), MAP_ROWS - 1);
  map[row * MAP_COLUMNS + column]! += 1;
}

/** The range the engine usually sits in at this road speed, once the app has seen enough of it. */
export function usualRpm(map: RatioMap, speed: number): [number, number] | null {
  if (speed < 5) return null;
  const column = Math.min(Math.floor(speed / MAP_SPEED.step), MAP_COLUMNS - 1);
  const counts = Array.from({ length: MAP_ROWS }, (_, row) => map[row * MAP_COLUMNS + column] ?? 0);
  const total = counts.reduce((sum, n) => sum + n, 0);
  if (total < 60) return null;
  const rowAt = (share: number) => {
    let seen = 0;
    return counts.findIndex((n) => (seen += n) >= total * share);
  };
  return [rowAt(0.1) * MAP_RPM.step, (rowAt(0.9) + 1) * MAP_RPM.step];
}
