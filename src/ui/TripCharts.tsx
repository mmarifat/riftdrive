import { scaleLinear } from 'd3-scale';
import { area, curveMonotoneX, line } from 'd3-shape';
import { useState, type PointerEvent } from 'react';
import type { Settings } from '../model';
import type { DrivingEvent, Sample, Trip } from '../track/trip';
import { useWidth } from './charts';
import { clock, number, speedUnit, toShown } from './format';

interface Series {
  title: string;
  unit: string;
  decimals: number;
  value: (sample: Sample) => number | null;
  /** Smallest range worth drawing, so a steady value does not look like a storm. */
  floor: number;
  ceiling: number;
}

/** One chart per measure, on a shared time axis, with one cursor across all of them. */
export function TripCharts({ samples, trip, settings, fuelFactor }: { samples: Sample[]; trip: Trip; settings: Settings; fuelFactor: number }) {
  const { startedAt, events = [] } = trip;
  const [box, width] = useWidth();
  const [cursor, setCursor] = useState<number | null>(null);

  const points = thin(samples, Math.max(120, Math.floor(width / 2)));
  const end = points[points.length - 1]![0] || 1;
  const left = 46;
  const plotWidth = Math.max(10, width - left - 8);
  const x = scaleLinear([0, end], [left, left + plotWidth]);

  const all: Series[] = [
    { title: 'Speed', unit: speedUnit(settings), decimals: 0, value: (p) => toShown(p[1], settings), floor: 0, ceiling: 40 },
    { title: 'Engine speed', unit: 'rpm', decimals: 0, value: (p) => p[2], floor: 0, ceiling: 3000 },
    { title: 'Fuel being burned', unit: 'L/h', decimals: 1, value: (p) => (p[5] === null ? null : p[5] * fuelFactor), floor: 0, ceiling: 4 },
    { title: 'Engine effort', unit: '%', decimals: 0, value: (p) => p[6] ?? null, floor: 0, ceiling: 100 },
    { title: 'Throttle', unit: '%', decimals: 0, value: (p) => p[7] ?? null, floor: 0, ceiling: 100 },
    { title: 'Coolant', unit: '°C', decimals: 0, value: (p) => p[3], floor: 0, ceiling: 100 },
    { title: 'Battery', unit: 'V', decimals: 1, value: (p) => p[4], floor: 11, ceiling: 15 },
  ];
  const series = all.filter((item) => points.some((p) => item.value(p) !== null));

  const move = (event: PointerEvent) => {
    const at = event.clientX - box.current!.getBoundingClientRect().left;
    const t = x.invert(at);
    let nearest = 0;
    points.forEach((p, i) => {
      if (Math.abs(p[0] - t) < Math.abs(points[nearest]![0] - t)) nearest = i;
    });
    setCursor(nearest);
  };
  const picked = cursor === null ? null : points[cursor];
  const everyMinute = samples.filter((p, i) => i === 0 || Math.floor(p[0] / 60) !== Math.floor(samples[i - 1]![0] / 60));

  return (
    <section>
      <h2>The drive, moment by moment</h2>
      <p className="soft chart-hint">
        {picked ? `At ${clock(startedAt + picked[0] * 1000)}` : `Touch a chart to read a moment.${events.length ? ' Triangles mark hard braking and acceleration.' : ''}`}
      </p>
      <div ref={box} className="charts" onPointerMove={move} onPointerDown={move} onPointerLeave={() => setCursor(null)}>
        {width > 0 &&
          series.map((item) => (
            <Chart key={item.title} item={item} points={points} x={x} width={width} left={left} picked={picked ?? null} events={item === all[0] ? events : []} />
          ))}
        <div className="time-axis soft" style={{ paddingLeft: left }}>
          <span>{clock(startedAt)}</span>
          <span>{clock(startedAt + end * 1000)}</span>
        </div>
      </div>
      <details className="table-view">
        <summary>Show as a table, one row a minute</summary>
        <div className="scroll-x">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                {series.map((item) => (
                  <th key={item.title}>
                    {item.title}, {item.unit}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {everyMinute.map((p) => (
                <tr key={p[0]}>
                  <td>{clock(startedAt + p[0] * 1000)}</td>
                  {series.map((item) => {
                    const v = item.value(p);
                    return <td key={item.title}>{v === null ? '–' : number(v, item.decimals)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

const HEIGHT = 112;

function Chart({ item, points, x, width, left, picked, events }: {
  item: Series;
  points: Sample[];
  x: (t: number) => number;
  width: number;
  left: number;
  picked: Sample | null;
  events: DrivingEvent[];
}) {
  const values = points.map(item.value).filter((v): v is number => v !== null);
  const y = scaleLinear([Math.min(item.floor, ...values), Math.max(item.ceiling, ...values)], [HEIGHT - 6, 10]).nice(2);
  // A gap in recording stays a gap in the line.
  const stretches: { t: number; v: number }[][] = [];
  let before = -Infinity;
  for (const p of points) {
    const v = item.value(p);
    if (v === null) continue;
    if (p[0] - before > 30) stretches.push([]);
    before = p[0];
    stretches[stretches.length - 1]!.push({ t: p[0], v });
  }
  type P = { t: number; v: number };
  const toLine = line<P>((p) => x(p.t), (p) => y(p.v)).curve(curveMonotoneX);
  const toArea = area<P>((p) => x(p.t), y(y.domain()[0]!), (p) => y(p.v)).curve(curveMonotoneX);
  const shown = picked && item.value(picked);
  const peak = Math.max(...values);

  return (
    <figure className="chart">
      <figcaption>
        <b>{item.title}</b>
        <span>
          {picked
            ? shown === null
              ? 'No reading'
              : `${number(shown, item.decimals)} ${item.unit}`
            : `up to ${number(peak, item.decimals)} ${item.unit}`}
        </span>
      </figcaption>
      <svg width={width} height={HEIGHT} role="img" aria-label={`${item.title} over the trip, up to ${number(peak, item.decimals)} ${item.unit}`}>
        {y.ticks(2).map((t) => (
          <g key={t}>
            <line x1={left} x2={width - 8} y1={y(t)} y2={y(t)} className="grid" />
            <text x={left - 8} y={y(t)} dy="0.35em" textAnchor="end">
              {number(t)}
            </text>
          </g>
        ))}
        <path d={stretches.map((part) => toArea(part)).join('')} className="fill" />
        <path d={stretches.map((part) => toLine(part)).join('')} className="line" />
        {events.map((e) => (
          <path key={`${e.t}${e.kind}`} className="event" d={`M${x(e.t)} ${e.kind === 'brake' ? HEIGHT - 6 : HEIGHT - 15}l-5 ${e.kind === 'brake' ? -9 : 9}h10z`} />
        ))}
        {picked && <line x1={x(picked[0])} x2={x(picked[0])} y1={4} y2={HEIGHT - 6} className="cursor" />}
        {picked && shown !== null && <circle cx={x(picked[0])} cy={y(shown)} r={5} className="dot" />}
      </svg>
    </figure>
  );
}

/** Keeps the highest and lowest speed of each stretch so short peaks survive on a narrow screen. */
function thin(samples: Sample[], target: number): Sample[] {
  if (samples.length <= target) return samples;
  const size = Math.ceil(samples.length / (target / 2));
  const kept: Sample[] = [samples[0]!];
  for (let i = 1; i < samples.length - 1; i += size) {
    const group = samples.slice(i, Math.min(i + size, samples.length - 1));
    const lowest = group.reduce((a, b) => (b[1] < a[1] ? b : a));
    const highest = group.reduce((a, b) => (b[1] > a[1] ? b : a));
    kept.push(...(lowest === highest ? [lowest] : [lowest, highest].sort((a, b) => a[0] - b[0])));
  }
  kept.push(samples[samples.length - 1]!);
  return kept;
}
