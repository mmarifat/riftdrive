import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Model } from '../model';
import { BATTERY, PID_BY_KEY } from '../obd/pids';
import { limitsFor } from '../track/alerts';
import { makeOf, revCounter } from '../track/cars';
import { usualRpm } from '../track/ratio-map';
import { number, reading } from './format';
import { judge } from './judge';
import { Plot } from './Plot';
import { arcFor, type Arc } from './ribbon';

const share = (value: number, low: number, high: number) => Math.min(Math.max((value - low) / (high - low), 0), 1);

/** Glides to each new value. Head units are too slow for that and step. */
function useGlide(target: number): number {
  const [shown, setShown] = useState(target);
  const now = useRef(target);
  useEffect(() => {
    const isCalm = document.documentElement.dataset.calm !== undefined || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = now.current;
    const start = performance.now();
    let frame = 0;
    const step = (time: number) => {
      const part = isCalm ? 1 : Math.min(Math.max((time - start) / 380, 0), 1);
      now.current = from + (target - from) * (1 - (1 - part) ** 2);
      setShown(now.current);
      if (part < 1) frame = requestAnimationFrame(step);
    };
    if (isCalm) step(start);
    else frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}

/** The part of the ribbon the engine has reached, brightest where it is now. */
function Light({ arc, value, isOver }: { arc: Arc; value: number; isOver: boolean }) {
  const shown = useGlide(value);
  const [headX, headY] = arc.point(shown, arc.thickness(shown) / 2);
  const [tailX] = arc.point(0, 0);
  const size = arc.thickness(shown) * 0.9 + 22;
  return (
    <g className="ribbon-light" data-over={isOver || undefined}>
      <defs>
        <linearGradient id="ribbon-fill" gradientUnits="userSpaceOnUse" x1={tailX} x2={Math.max(headX, tailX + 1)} y1="0" y2="0">
          <stop offset="0" stopOpacity="0.22" />
          <stop offset="0.6" stopOpacity="0.62" />
          <stop offset="1" stopOpacity="1" />
        </linearGradient>
        <radialGradient id="ribbon-glow">
          <stop offset="0" stopOpacity="0.5" />
          <stop offset="0.45" stopOpacity="0.16" />
          <stop offset="1" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx={headX} cy={headY} r={size} fill="url(#ribbon-glow)" />
      {shown > 0.002 && <path d={arc.band(0, shown)} fill="url(#ribbon-fill)" />}
      <path className="ribbon-head" d={arc.across(shown, 4)} />
    </g>
  );
}

const METERS = [
  { key: 'coolant', name: 'Coolant', low: 30, high: 130 },
  { key: 'volts', name: 'Battery', low: 10, high: 16 },
  { key: 'load', name: 'Effort', low: 0, high: 100 },
] as const;

/** One reading with a slim bar. The tinted end is where it becomes too low or too high. */
function Meter({ name, value, zone, bad, children }: { name: string; value: number | null; zone?: [number, number]; bad?: boolean; children: ReactNode }) {
  return (
    <div className="meter" data-bad={bad || undefined}>
      <span>{name}</span>
      <strong>{children}</strong>
      <div className="meter-bar" aria-hidden="true">
        {zone && <u style={{ left: `${zone[0] * 100}%`, right: `${(1 - zone[1]) * 100}%` }} />}
        {value !== null && <i style={{ transform: `translateX(${((value - 1) * 100).toFixed(1)}%)` }} />}
      </div>
    </div>
  );
}

/** Engine speed as a ribbon of light that widens towards the red, with coolant, battery and engine effort below. */
export function Gauges({ model }: { model: Model }) {
  const rpm = model.live('rpm');
  const speed = model.live('speed');
  const usual = speed === undefined ? null : usualRpm(model.records.map, speed);
  const { top, red } = revCounter(model.car);
  const hot = limitsFor(makeOf(model.car)).hot;
  // The last digit only flickers.
  const revs = rpm === undefined ? '–' : number(Math.round(rpm / 10) * 10);
  const word = rpm === undefined || !usual ? '' : rpm > usual[1] * 1.12 ? 'Higher than usual' : 'Usual for this speed';
  const last = Math.floor(top / 1000);
  return (
    <div className="gauges">
      <Plot label={`Engine speed ${revs} rpm`}>
        {(width, height) => {
          const arc = arcFor(width, height);
          const figure = Math.min(Math.max(arc.r * 0.075, 13), 19);
          // Between the figures left and right, which a number like 6,900 must not touch.
          const free = 2 * (Math.min(arc.r, width / 2) - arc.thickness(0.8) - figure * 2.4);
          const big = Math.min(height * 0.3, free / 2.75, 92);
          // The words stand under the curve, as low as the room allows.
          const base = arc.isFlat ? height - 32 : Math.min(arc.y + big * 0.36, height - 52);
          const inner = 1 - arc.thickness(1) / arc.r;
          return (
            <>
              <defs>
                <radialGradient id="ribbon-glass" gradientUnits="userSpaceOnUse" cx={width / 2} cy={arc.y} r={arc.r}>
                  <stop offset={inner} stopOpacity="0.07" />
                  <stop offset={1 - 2.5 / arc.r} stopOpacity="0.22" />
                  <stop offset={1 - 1.5 / arc.r} stopOpacity="0.5" />
                </radialGradient>
              </defs>
              {Array.from({ length: Math.ceil(top / 1000) }, (_, n) => (
                <path key={n} fill="url(#ribbon-glass)" d={arc.band((n * 1000) / top, Math.min(((n + 1) * 1000) / top, 1), n > 0)} />
              ))}
              <path className="ribbon-red" d={arc.outside(red / top, 1, -2)} />
              {usual && <path className="ribbon-usual" d={arc.outside(share(usual[0], 0, top), share(usual[1], 0, top), 10)} />}
              {rpm !== undefined && <Light arc={arc} value={share(rpm, 0, top)} isOver={rpm > red} />}
              {Array.from({ length: last + 1 }, (_, n) => {
                const part = (n * 1000) / top;
                const [x, y] = arc.point(part, arc.thickness(part) + figure * 0.95 + 3);
                return (
                  <text key={n} x={x} y={y} dy="0.35em" textAnchor="middle" className="ribbon-figure" data-passed={(rpm !== undefined && rpm >= n * 1000) || undefined} style={{ fontSize: figure }}>
                    {n}
                  </text>
                );
              })}
              <text x={width / 2} y={base} textAnchor="middle" className="ribbon-number" style={{ fontSize: big }}>
                {revs}
              </text>
              <text x={width / 2} y={base + 27} textAnchor="middle" className="ribbon-word">
                {word ? `rpm, ${word.toLowerCase()}` : 'rpm'}
              </text>
            </>
          );
        }}
      </Plot>
      <div className="meters">
        {METERS.map(({ key, name, low, high }) => {
          const value = model.live(key);
          const shown = value === undefined ? null : reading(key === 'volts' ? BATTERY : PID_BY_KEY.get(key)!, value, model.settings);
          const verdict = value === undefined ? null : judge(model, key, value);
          const zone: [number, number] | undefined = key === 'coolant' ? [share(hot, low, high), 1] : key === 'volts' ? [0, share(11.8, low, high)] : undefined;
          return (
            <Meter key={key} name={verdict?.bad ? verdict.word : name} value={value === undefined ? null : share(value, low, high)} zone={zone} bad={verdict?.bad}>
              {shown?.text ?? '–'}
              <small>{shown?.unit}</small>
            </Meter>
          );
        })}
      </div>
    </div>
  );
}
