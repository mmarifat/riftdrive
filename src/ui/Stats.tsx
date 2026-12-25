import { scaleLinear } from 'd3-scale';
import { area, line } from 'd3-shape';
import type { ReactNode } from 'react';
import type { Model, Settings } from '../model';
import { fuelSlots, speedLine } from '../track/live-stats';
import { buckets, within } from '../track/stats';
import { distance, duration, economy, ECONOMY_UNIT, economyValue, number, speedUnit, toShown } from './format';
import { Gauges } from './Gauges';
import { Plot } from './Plot';

const VIEWS: [Settings['stats'], string][] = [['gauges', 'Gauges'], ['speed', 'Speed'], ['fuel', 'Fuel'], ['week', 'Week']];

/** The middle of Drive: gauges, this trip's speed, its fuel use, or the past week. */
export function Stats({ model, onSetup }: { model: Model; onSetup: () => void }) {
  const view = model.settings.stats;
  return (
    <section className="stats" data-view={view} aria-label="Statistics">
      {view === 'gauges' && <Gauges model={model} />}
      {view === 'speed' && <SpeedStats model={model} />}
      {view === 'fuel' && <FuelStats model={model} onSetup={onSetup} />}
      {view === 'week' && <WeekStats model={model} />}
      <div className="stats-tabs" role="group" aria-label="Statistics to show">
        {VIEWS.map(([id, name]) => (
          <button key={id} aria-pressed={view === id} onClick={() => model.change({ stats: id })}>
            {name}
          </button>
        ))}
      </div>
    </section>
  );
}

function Head({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <p className="stats-head">
      <span>{title}</span>
      <span>{children}</span>
    </p>
  );
}

function SpeedStats({ model }: { model: Model }) {
  const s = model.settings;
  const open = model.recorder.open;
  const points = speedLine(open?.samples ?? []).map((p) => ({ t: p.t, v: toShown(p.speed, s) }));
  const trip = open?.trip;
  const hours = trip ? (trip.movingSeconds + trip.idleSeconds) / 3600 : 0;
  const limit = s.speedLimit === null ? null : toShown(s.speedLimit, s);
  return (
    <>
      <Head title="Speed this trip">{trip && hours > 0.005 ? `Average ${number(toShown(trip.km / hours, s))} ${speedUnit(s)}` : ''}</Head>
      {points.length < 3 ? (
        <Wait>The line starts as soon as you drive.</Wait>
      ) : (
        <Plot label={`Speed over this trip, up to ${number(Math.max(...points.map((p) => p.v)))} ${speedUnit(s)}`}>
          {(width, height) => {
            const x = scaleLinear([points[0]!.t, points[points.length - 1]!.t], [34, width - 10]);
            const y = scaleLinear([0, Math.max(30, ...points.map((p) => p.v)) * 1.08], [height - 22, 8]);
            type P = (typeof points)[number];
            const path = line<P>((p) => x(p.t), (p) => y(p.v))(points) ?? '';
            const last = points[points.length - 1]!;
            return (
              <>
                {y.ticks(3).filter((t) => t > 0).map((t) => (
                  <g key={t}>
                    <line className="stats-grid" x1={34} x2={width - 10} y1={y(t)} y2={y(t)} />
                    <text x={26} y={y(t)} dy="0.35em" textAnchor="end">{t}</text>
                  </g>
                ))}
                {limit !== null && limit < y.domain()[1]! && <line className="stats-limit" x1={34} x2={width - 10} y1={y(limit)} y2={y(limit)} />}
                <path d={area<P>((p) => x(p.t), y(0), (p) => y(p.v))(points) ?? ''} className="stats-area" />
                <path className="stats-line" d={path} />
                <circle className="stats-dot" cx={x(last.t)} cy={y(last.v)} r={4} />
                <text x={34} y={height - 4}>Start</text>
                <text x={width - 10} y={height - 4} textAnchor="end">{duration(last.t)}</text>
              </>
            );
          }}
        </Plot>
      )}
    </>
  );
}

function FuelStats({ model, onSetup }: { model: Model; onSetup: () => void }) {
  const s = model.settings;
  const open = model.recorder.open;
  if (model.needsEngineSize) {
    return (
      <>
        <Head title="Fuel use this trip" />
        <Wait>
          <button className="secondary" onClick={onSetup}>
            Add your engine size to see fuel use
          </button>
        </Wait>
      </>
    );
  }
  const factor = model.car.fuelFactor;
  const values = fuelSlots(open?.samples ?? []).map((slot) => {
    // Standing still has no economy to draw.
    const value = slot.km < 0.02 ? null : economyValue(slot.litres * factor, slot.km, s);
    return value === null ? 0 : Number(value.replace(/[^\d.]/g, ''));
  });
  const trip = open?.trip;
  return (
    <>
      <Head title={`Fuel use this trip, ${ECONOMY_UNIT[s.economy]}`}>{trip && trip.km > 0.5 ? `Average ${economy(trip.rawLitres * factor, trip.km, s)}` : ''}</Head>
      {values.length < 2 ? (
        <Wait>The bars appear after about a minute of driving.</Wait>
      ) : (
        <Columns
          label={`Fuel use over this trip in ${ECONOMY_UNIT[s.economy]}: ${values.map((v) => number(v)).join(', ')}`}
          bars={values.map((value, i) => ({ value, top: value > 0 ? number(value) : '', bottom: i === 0 ? 'Start' : i === values.length - 1 ? 'Now' : '' }))}
        />
      )}
    </>
  );
}

/** Distance on each of the past seven days, today last. */
export function WeekStats({ model }: { model: Model }) {
  const s = model.settings;
  const trips = model.recorder.open ? [model.recorder.open.trip, ...model.records.trips] : model.records.trips;
  const days = buckets('week', Date.now()).map((bucket) => ({ from: bucket.from, km: within(trips, bucket).reduce((sum, t) => sum + t.km, 0) }));
  const total = days.reduce((sum, d) => sum + d.km, 0);
  const name = (at: number) => new Date(at).toLocaleDateString([], { weekday: 'short' });
  return (
    <>
      <Head title="Past 7 days">{distance(total, s, 0)}</Head>
      <Columns
        label={`Distance on each of the past seven days: ${days.map((d) => `${name(d.from)} ${distance(d.km, s, 0)}`).join(', ')}`}
        bars={days.map((d, i) => ({ value: d.km, top: d.km > 0 ? number(toShown(d.km, s)) : '', bottom: i === 6 ? 'Today' : name(d.from), strong: i === 6 }))}
      />
    </>
  );
}

const Wait = ({ children }: { children: ReactNode }) => <div className="stats-wait">{children}</div>;

function Columns({ bars, label }: { bars: { value: number; top: string; bottom: string; strong?: boolean }[]; label: string }) {
  return (
    <Plot label={label}>
      {(width, height) => {
        const slot = (width - 12) / bars.length;
        const thick = Math.min(slot * 0.5, 26);
        const y = scaleLinear([0, Math.max(...bars.map((b) => b.value), 0.001)], [height - 24, 22]);
        return bars.map((bar, i) => {
          const x = 6 + slot * i + slot / 2;
          const top = bar.value > 0 ? Math.min(y(bar.value), height - 28) : height - 26;
          const r = Math.min(3, (height - 24 - top) / 2);
          return (
            <g key={i} className="stats-column" data-strong={bar.strong || undefined} data-none={bar.value <= 0 || undefined}>
              <path d={`M${x - thick / 2} ${height - 24}V${top + r}q0 ${-r} ${r} ${-r}h${thick - 2 * r}q${r} 0 ${r} ${r}V${height - 24}Z`} />
              <text x={x} y={top - 6} textAnchor="middle" className="stats-value">{slot > 24 ? bar.top : ''}</text>
              <text x={x} y={height - 6} textAnchor="middle">{bar.bottom}</text>
            </g>
          );
        });
      }}
    </Plot>
  );
}
