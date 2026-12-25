import type { ValueKey } from '../obd/pids';
import { isHonda } from '../obd/vin';

export type AlertLevel = 'warning' | 'critical';

export interface Alert {
  id: string;
  level: AlertLevel;
  title: string;
  action: string;
}

export type LiveValues = Partial<Record<ValueKey, number>>;

interface Rule {
  id: string;
  level: AlertLevel;
  /** Must stay true this long, so a single odd reading never raises an alarm. */
  forMs: number;
  test: (v: LiveValues, runningMs: number, limits: Limits) => boolean;
  title: (v: LiveValues) => string;
  action: string;
}

/** Coolant temperatures in °C. */
export interface Limits {
  hot: number;
  overheat: number;
}

/**
 * Honda's thermostat opens around 80 °C and its fan cuts in by 95 °C, so 105 °C means cooling is failing.
 * Some other makes run at 105 to 110 °C on purpose, so an unknown car is given more room.
 */
export const limitsFor = (make: string | null): Limits => (isHonda(make) ? { hot: 105, overheat: 112 } : { hot: 115, overheat: 120 });

/** Many cars rest the alternator at light load, so about 12.5 V while driving can be normal. */
const RULES: Rule[] = [
  {
    id: 'overheat',
    level: 'critical',
    forMs: 4000,
    test: (v, _, limits) => (v.coolant ?? 0) >= limits.overheat,
    title: (v) => `Engine overheating: ${Math.round(v.coolant!)} °C`,
    action: 'Stop as soon as it is safe and switch the engine off. Do not open the radiator cap while it is hot.',
  },
  {
    id: 'hot',
    level: 'warning',
    forMs: 8000,
    test: (v, _, limits) => (v.coolant ?? 0) >= limits.hot && v.coolant! < limits.overheat,
    title: (v) => `Coolant is hot: ${Math.round(v.coolant!)} °C`,
    action: 'Turn the heater to full and ease off. If it keeps climbing, stop.',
  },
  {
    id: 'not-charging',
    level: 'warning',
    forMs: 60_000,
    test: (v, runningMs) => runningMs > 60_000 && v.volts !== undefined && v.volts < 12.2,
    title: (v) => `Battery is not charging: ${v.volts!.toFixed(1)} V`,
    action: 'Check the drive belt and battery terminals. The car may not restart once you stop.',
  },
  {
    id: 'overcharging',
    level: 'warning',
    forMs: 20_000,
    test: (v) => (v.volts ?? 0) > 15.2,
    title: (v) => `Charging voltage too high: ${v.volts!.toFixed(1)} V`,
    action: 'The alternator regulator may be failing. Have it checked soon.',
  },
  {
    id: 'cold',
    level: 'warning',
    forMs: 30_000,
    test: (v, runningMs) => runningMs > 15 * 60_000 && (v.speed ?? 0) > 20 && v.coolant !== undefined && v.coolant < 68,
    title: (v) => `Engine is not warming up: ${Math.round(v.coolant!)} °C`,
    action: 'The thermostat is probably stuck open. Safe to drive, but it uses more fuel.',
  },
  {
    id: 'trim',
    level: 'warning',
    forMs: 60_000,
    test: (v) => Math.abs(v.ltft ?? 0) >= 15 && (v.coolant ?? 0) > 75,
    title: (v) => (v.ltft! > 0 ? 'Mixture is running lean' : 'Mixture is running rich'),
    action: 'The engine computer is correcting the fuel by more than 15%. Read the fault codes when you stop.',
  },
];

export class AlertWatch {
  private since = new Map<string, number>();
  private runningSince: number | null = null;

  constructor(private readonly limits: Limits) {}

  check(now: number, values: LiveValues): Alert[] {
    if ((values.rpm ?? 0) > 300) this.runningSince ??= now;
    else this.runningSince = null;
    const runningMs = this.runningSince === null ? 0 : now - this.runningSince;
    const active: Alert[] = [];
    for (const rule of RULES) {
      if (!rule.test(values, runningMs, this.limits)) {
        this.since.delete(rule.id);
        continue;
      }
      const since = this.since.get(rule.id) ?? now;
      this.since.set(rule.id, since);
      if (now - since >= rule.forMs) {
        active.push({ id: rule.id, level: rule.level, title: rule.title(values), action: rule.action });
      }
    }
    return active;
  }
}
