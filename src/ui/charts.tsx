import { scaleLinear } from 'd3-scale';
import { area, line } from 'd3-shape';
import { memo, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react';
import type { SensorTrace } from '../obd/checks';
import { RECENT_MS, type Recent } from '../track/recent';

/** The width of an element, kept up to date. */
export function useWidth(): [RefObject<HTMLDivElement | null>, number] {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = box.current!;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    setWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);
  return [box, width];
}

/** Up to the last two minutes of one reading. `span` is the smallest range drawn, so a steady value looks steady. */
export function Sparkline({ recent, span }: { recent: Recent | undefined; span: number }) {
  const last = recent?.points[recent.points.length - 1];
  return recent && last && recent.points.length > 1 ? <Spark recent={recent} at={last.at} span={span} /> : <span className="spark" />;
}

const Spark = memo(function Spark({ recent, at, span }: { recent: Recent; at: number; span: number }) {
  // Averages into at most 60 points: plenty at this size, and light work for a slow head unit.
  const slots = new Map<number, { sum: number; n: number }>();
  for (const p of recent.points) {
    const slot = Math.floor(p.at / (RECENT_MS / 60));
    const sum = slots.get(slot) ?? { sum: 0, n: 0 };
    sum.sum += p.value;
    sum.n++;
    slots.set(slot, sum);
  }
  const newest = Math.floor(at / (RECENT_MS / 60));
  // Fills the width from the first seconds on, instead of waiting two minutes to look like a chart.
  const across = Math.max(newest - Math.min(...slots.keys()), 5);
  const points = [...slots].map(([slot, { sum, n }]) => ({ x: 100 - ((newest - slot) / across) * 100, v: sum / n }));
  let low = Math.min(...points.map((p) => p.v));
  let high = Math.max(...points.map((p) => p.v));
  if (high - low < span) {
    const middle = (high + low) / 2;
    low = middle - span / 2;
    high = middle + span / 2;
  }
  const y = scaleLinear([low, high], [27, 3]);
  type P = (typeof points)[number];
  return (
    <svg className="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <path className="fill" d={area<P>((p) => p.x, 30, (p) => y(p.v))(points) ?? ''} />
      <path className="line" d={line<P>((p) => p.x, (p) => y(p.v))(points) ?? ''} />
    </svg>
  );
});

export interface Bar {
  /** Under the bar. */
  label: string;
  /** In full, for the readout and the table. */
  name: string;
  value: number;
}

const HEIGHT = 190;

/** One bar per day or month. Touching one shows its figure. */
export function Bars({ title, bars, format }: { title: string; bars: Bar[]; format: (value: number) => string }) {
  const [box, width] = useWidth();
  const [picked, setPicked] = useState<number | null>(null);
  const left = 44;
  const bottom = HEIGHT - 24;
  const slot = Math.max(1, (width - left - 4) / bars.length);
  const y = scaleLinear([0, Math.max(...bars.map((b) => b.value), 0.001)], [bottom, 10]).nice(3);
  const ticks = y.ticks(3);
  const thick = Math.min(slot * 0.72, 44);
  const every = Math.ceil(bars.length / Math.max(1, Math.floor((width - left) / 46)));
  const pick = (event: PointerEvent) => {
    const i = Math.floor((event.clientX - box.current!.getBoundingClientRect().left - left) / slot);
    setPicked(i >= 0 && i < bars.length ? i : null);
  };
  const shown = picked === null ? null : bars[picked];
  return (
    <figure className="bars">
      <figcaption>
        <b>{title}</b>
        <span>{shown ? `${shown.name}: ${shown.value > 0 ? format(shown.value) : 'none'}` : 'Touch a bar to read it.'}</span>
      </figcaption>
      <div ref={box} onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setPicked(null)}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} role="img" aria-label={`${title}. The figures are in the table below.`}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={left} x2={width} y1={y(t)} y2={y(t)} className="grid" />
                <text x={left - 8} y={y(t)} dy="0.35em" textAnchor="end">
                  {t.toLocaleString()}
                </text>
              </g>
            ))}
            {bars.map((bar, i) => {
              const x = left + i * slot + (slot - thick) / 2;
              const top = y(bar.value);
              const r = Math.min(4, thick / 2, bottom - top);
              return (
                <g key={bar.name} data-picked={i === picked || undefined} data-dim={(picked !== null && i !== picked) || undefined}>
                  {bar.value > 0 && <path className="bar" d={`M${x} ${bottom}V${top + r}q0 ${-r} ${r} ${-r}h${thick - 2 * r}q${r} 0 ${r} ${r}V${bottom}Z`} />}
                  {(bars.length - 1 - i) % every === 0 && (
                    <text x={x + thick / 2} y={HEIGHT - 6} textAnchor="middle">
                      {bar.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}
      </div>
      <details className="table-view">
        <summary>Show as a table</summary>
        <table>
          <tbody>
            {bars
              .filter((bar) => bar.value > 0)
              .map((bar) => (
                <tr key={bar.name}>
                  <th scope="row">{bar.name}</th>
                  <td>{format(bar.value)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

export interface Share {
  name: string;
  detail?: string;
  value: number;
  text: ReactNode;
  /** Drawn in grey: the part that is not driving. */
  quiet?: boolean;
}

/** Labelled bars side by side, each as long as its value. */
export function Shares({ rows }: { rows: Share[] }) {
  const most = Math.max(...rows.map((r) => r.value), 0.001);
  return (
    <ul className="shares">
      {rows.map((row) => (
        <li key={row.name} data-quiet={row.quiet || undefined}>
          <span>
            {row.name}
            {row.detail && <small>{row.detail}</small>}
          </span>
          <b>{row.text}</b>
          <i aria-hidden="true">
            <i style={{ width: `${(row.value / most) * 100}%` }} />
          </i>
        </li>
      ))}
    </ul>
  );
}

// 1 January 2024 was a Monday.
const dayName = (row: number, weekday: 'short' | 'long') => new Date(2024, 0, 1 + row).toLocaleDateString([], { weekday });
const hourName = (hour: number) => new Date(2024, 0, 1, hour).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Which hours of the week the car is driven. `week` holds minutes, Monday first. */
export function WeekGrid({ week, format }: { week: number[][]; format: (minutes: number) => string }) {
  const [box, width] = useWidth();
  const [picked, setPicked] = useState<[number, number] | null>(null);
  const left = 44;
  const cell = Math.max(1, (width - left) / 24);
  const tall = Math.min(Math.max(cell, 18), 30);
  const most = Math.max(...week.flat(), 0.001);
  const pick = (event: PointerEvent) => {
    const at = box.current!.getBoundingClientRect();
    const hour = Math.floor((event.clientX - at.left - left) / cell);
    const row = Math.floor((event.clientY - at.top) / tall);
    setPicked(hour >= 0 && hour < 24 && row >= 0 && row < 7 ? [row, hour] : null);
  };
  let busiest: [number, number] = [0, 0];
  week.forEach((hours, row) => hours.forEach((n, hour) => n > week[busiest[0]]![busiest[1]]! && (busiest = [row, hour])));
  const [row, hour] = picked ?? busiest;
  return (
    <figure className="week">
      <figcaption>
        <span>
          {picked ? '' : 'Busiest: '}
          {dayName(row, 'long')}, {hourName(hour)} to {hourName((hour + 1) % 24)}, {format(week[row]![hour]!)}
        </span>
      </figcaption>
      <div ref={box} onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setPicked(null)}>
        {width > 0 && (
          <svg width={width} height={tall * 7 + 22} role="img" aria-label={`Driving by hour of the week. Busiest on ${dayName(busiest[0], 'long')} at ${hourName(busiest[1])}.`}>
            {week.map((hours, r) => (
              <g key={r}>
                <text x={left - 8} y={r * tall + tall / 2} dy="0.35em" textAnchor="end">
                  {dayName(r, 'short')}
                </text>
                {hours.map((n, h) => (
                  <rect
                    key={h}
                    x={left + h * cell}
                    y={r * tall}
                    width={cell - 2}
                    height={tall - 2}
                    rx={2}
                    className={n > 0 ? 'cell' : 'cell none'}
                    // Four clear steps read better than a smooth fade.
                    fillOpacity={n > 0 ? 0.28 + 0.24 * Math.min(3, Math.floor((n / most) * 4)) : 1}
                    data-picked={(picked && r === row && h === hour) || undefined}
                  />
                ))}
              </g>
            ))}
            {[0, 6, 12, 18].map((h) => (
              <text key={h} x={left + h * cell} y={tall * 7 + 16}>
                {hourName(h)}
              </text>
            ))}
          </svg>
        )}
      </div>
    </figure>
  );
}

const SENSOR_HEIGHT = 170;

/** Both oxygen sensors on one scale. How much they differ is the whole point, so they share a plot. */
export function SensorChart({ trace }: { trace: SensorTrace }) {
  const [box, width] = useWidth();
  const show = 90;
  const front = trace.front.slice(-show);
  const rear = trace.rear.slice(-show);
  const x = scaleLinear([0, show - 1], [30, Math.max(width - 4, 31)]);
  const y = scaleLinear([0, 1], [SENSOR_HEIGHT - 8, 8]).clamp(true);
  const path = line<number>((_, i) => x(i), (v) => y(v));
  return (
    <figure className="sensors">
      <figcaption>
        <span data-line="front">Front sensor</span>
        <span data-line="rear">Rear sensor</span>
      </figcaption>
      <div ref={box}>
        {width > 0 && (
          <svg width={width} height={SENSOR_HEIGHT} role="img" aria-label="Voltage of the front and rear oxygen sensors">
            {[0, 0.5, 1].map((v) => (
              <g key={v} className="grid">
                <line x1={30} x2={width - 4} y1={y(v)} y2={y(v)} />
                <text x={24} y={y(v)} dy="0.35em" textAnchor="end">
                  {v}
                </text>
              </g>
            ))}
            <path className="sensor-front" d={path(front) ?? ''} />
            <path className="sensor-rear" d={path(rear) ?? ''} />
          </svg>
        )}
      </div>
    </figure>
  );
}
