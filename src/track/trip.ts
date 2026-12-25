/** Records trips from live readings. Starts with the engine and ends a few minutes after it stops. */

export interface Trip {
  id: string;
  startedAt: number;
  /** Last moment the engine was seen running. */
  endedAt: number;
  km: number;
  movingSeconds: number;
  idleSeconds: number;
  maxSpeed: number;
  maxRpm: number;
  maxCoolant: number | null;
  minVolts: number | null;
  /** Litres before the fill-up calibration is applied. */
  rawLitres: number;
  // Added in version 2, so trips from before lack them.
  /** The part of rawLitres burned standing still. */
  idleLitres?: number;
  stops?: number;
  /** Seconds driven before the coolant was warm. */
  coldSeconds?: number;
  /** Seconds in each of SPEED_BANDS. */
  bands?: number[];
  events?: DrivingEvent[];
  /** Best times from standstill, in seconds. */
  to60?: number;
  to100?: number;
  /** What a litre cost that day. */
  price?: number;
}

export interface DrivingEvent {
  /** Seconds since the start of the trip. */
  t: number;
  kind: 'brake' | 'accelerate';
}

/** Where each band starts, in km/h. */
export const SPEED_BANDS = [0, 1, 30, 60, 95] as const;
export const WARM_COOLANT = 70;

/**
 * [seconds since start, km/h, rpm, °C, volts, litres/hour, load %, throttle %].
 * Missing values are null, and trips from before version 2 lack the last two.
 */
export type Sample = [number, number, number, number | null, number | null, number | null, (number | null)?, (number | null)?];

export interface Snapshot {
  speed?: number;
  rpm?: number;
  coolant?: number;
  volts?: number;
  fuelRate?: number;
  load?: number;
  throttle?: number;
}

export interface OpenTrip {
  trip: Trip;
  samples: Sample[];
}

/** A stop shorter than this, such as buying fuel, stays part of the same trip. */
export const TRIP_GAP_MS = 5 * 60_000;
const SAMPLE_EVERY_MS = 2000;
/** Longer than this between ticks means the app was asleep: do not invent distance for it. */
const LONGEST_STEP_S = 5;
/** Changes in km/h per second that count as hard: about 0.3 g braking and 0.25 g accelerating. */
const HARD_BRAKE = 11;
const HARD_ACCELERATE = 9;

export class TripRecorder {
  open: OpenTrip | null = null;
  private lastTick = 0;
  private lastSample = 0;
  private speeds: { at: number; speed: number }[] = [];
  private hard: DrivingEvent['kind'] | null = null;
  /** When the car last stood still, while a run from standstill is under way. */
  private launchedAt: number | null = null;

  constructor(private readonly onFinish: (finished: OpenTrip) => void) {}

  /** Picks up a trip cut off when the head unit lost power. */
  restore(saved: OpenTrip, now: number): void {
    if (now - saved.trip.endedAt < TRIP_GAP_MS) this.open = saved;
    else this.finish(saved);
  }

  tick(now: number, live: Snapshot): void {
    const seconds = this.lastTick ? (now - this.lastTick) / 1000 : 0;
    this.lastTick = now;
    const running = (live.rpm ?? 0) > 300;

    if (!running) {
      if (this.open && now - this.open.trip.endedAt >= TRIP_GAP_MS) this.end();
      return;
    }
    // Checked here too: after a long sleep the first thing seen can be a running engine.
    if (this.open && now - this.open.trip.endedAt >= TRIP_GAP_MS) this.end();
    if (!this.open) this.open = { trip: newTrip(now), samples: [] };

    const { trip, samples } = this.open;
    const speed = live.speed ?? 0;
    const rpm = live.rpm!;
    if (seconds > 0 && seconds <= LONGEST_STEP_S) {
      trip.km += (speed / 3600) * seconds;
      const litres = ((live.fuelRate ?? 0) / 3600) * seconds;
      trip.rawLitres += litres;
      if (speed > 1) trip.movingSeconds += seconds;
      else {
        trip.idleSeconds += seconds;
        trip.idleLitres = (trip.idleLitres ?? 0) + litres;
      }
      if (live.coolant !== undefined && live.coolant < WARM_COOLANT) trip.coldSeconds = (trip.coldSeconds ?? 0) + seconds;
      const band = SPEED_BANDS.filter((from) => speed >= from).length - 1;
      trip.bands ??= SPEED_BANDS.map(() => 0);
      trip.bands[band]! += seconds;
    }
    trip.endedAt = now;
    trip.maxSpeed = Math.max(trip.maxSpeed, speed);
    trip.maxRpm = Math.max(trip.maxRpm, rpm);
    if (live.coolant !== undefined) trip.maxCoolant = Math.max(trip.maxCoolant ?? -40, live.coolant);
    if (live.volts !== undefined) trip.minVolts = Math.min(trip.minVolts ?? 99, live.volts);

    if (now - this.lastSample >= SAMPLE_EVERY_MS) {
      this.lastSample = now;
      samples.push([
        Math.round((now - trip.startedAt) / 1000),
        Math.round(speed),
        Math.round(rpm),
        live.coolant ?? null,
        live.volts ?? null,
        live.fuelRate === undefined ? null : Math.round(live.fuelRate * 100) / 100,
        live.load === undefined ? null : Math.round(live.load),
        live.throttle === undefined ? null : Math.round(live.throttle),
      ]);
    }
  }

  /** Takes every speed reading as it arrives, because a second between ticks is too coarse for braking. */
  speedRead(at: number, speed: number): void {
    const before = this.speeds[this.speeds.length - 1];
    if (before && at - before.at > 3000) {
      this.speeds = [];
      this.launchedAt = null;
    }
    const trip = this.open?.trip;
    if (trip && this.speeds.length > 0) {
      const last = this.speeds[this.speeds.length - 1]!;
      if (last.speed > 1 && speed <= 1) trip.stops = (trip.stops ?? 0) + 1;
      this.timeLaunch(trip, last, { at, speed });
      this.watchHard(trip, at, speed);
    }
    this.speeds.push({ at, speed });
    while (this.speeds[0]!.at < at - 3000) this.speeds.shift();
  }

  private watchHard(trip: Trip, at: number, speed: number): void {
    const from = this.speeds.filter((s) => at - s.at >= 900).pop();
    if (!from) return;
    const change = (speed - from.speed) / ((at - from.at) / 1000);
    const kind = change <= -HARD_BRAKE ? 'brake' : change >= HARD_ACCELERATE ? 'accelerate' : null;
    // One long press of the pedal is one event.
    if (kind && kind !== this.hard) (trip.events ??= []).push({ t: Math.round((at - trip.startedAt) / 1000), kind });
    if (kind || Math.abs(change) < HARD_ACCELERATE / 2) this.hard = kind;
  }

  private timeLaunch(trip: Trip, last: { at: number; speed: number }, now: { at: number; speed: number }): void {
    if (now.speed <= 0) this.launchedAt = null;
    else if (last.speed <= 0) this.launchedAt = last.at;
    if (this.launchedAt === null) return;
    for (const [target, key, longest] of [[60, 'to60', 30], [100, 'to100', 60]] as const) {
      if (last.speed >= target || now.speed < target) continue;
      const reached = last.at + ((target - last.speed) / (now.speed - last.speed)) * (now.at - last.at);
      const seconds = (reached - this.launchedAt) / 1000;
      if (seconds <= longest) trip[key] = Math.min(trip[key] ?? longest, Math.round(seconds * 10) / 10);
    }
  }

  end(): void {
    if (this.open) this.finish(this.open);
    this.open = null;
  }

  private finish(done: OpenTrip): void {
    if (done.trip.km >= 0.1) this.onFinish(done);
  }
}

function newTrip(now: number): Trip {
  return {
    id: String(now),
    startedAt: now,
    endedAt: now,
    km: 0,
    movingSeconds: 0,
    idleSeconds: 0,
    maxSpeed: 0,
    maxRpm: 0,
    maxCoolant: null,
    minVolts: null,
    rawLitres: 0,
  };
}
