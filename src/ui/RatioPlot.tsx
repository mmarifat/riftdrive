import { useEffect, useRef } from 'react';
import type { Model } from '../model';
import { revCounter } from '../track/cars';
import { MAP_COLUMNS, MAP_ROWS, MAP_RPM, MAP_SPEED } from '../track/ratio-map';
import { number, speedUnit, toShown } from './format';

const TRAIL_MS = 45_000;

/** Engine speed against road speed, over the pattern this car normally follows. */
export function RatioPlot({ model }: { model: Model }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const shown = useRef<{ speed: number; rpm: number } | null>(null);
  const latest = useRef(model);
  latest.current = model;

  useEffect(() => {
    const element = canvas.current!;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let lastDrawn = 0;
    const loop = (time: number) => {
      frame = requestAnimationFrame(loop);
      if (time - lastDrawn < 40) return; // 25 a second is smooth enough and spares a slow head unit
      lastDrawn = time;
      draw(element, latest.current, shown, still.matches);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);

  const speed = model.live('speed');
  const rpm = model.live('rpm');
  const label =
    speed === undefined || rpm === undefined
      ? 'Engine speed against road speed. No live reading.'
      : `Engine at ${Math.round(rpm)} rpm at ${Math.round(toShown(speed, model.settings))} ${speedUnit(model.settings)}.`;
  return <canvas ref={canvas} className="ratio-plot" role="img" aria-label={label} />;
}

function draw(element: HTMLCanvasElement, model: Model, shown: { current: { speed: number; rpm: number } | null }, still: boolean): void {
  const width = element.clientWidth;
  const height = element.clientHeight;
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (element.width !== Math.round(width * ratio) || element.height !== Math.round(height * ratio)) {
    element.width = Math.round(width * ratio);
    element.height = Math.round(height * ratio);
  }
  const c = element.getContext('2d')!;
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, width, height);

  const css = getComputedStyle(element);
  const color = (name: string) => css.getPropertyValue(name).trim();
  const text = Math.max(13, Math.min(17, height / 24));
  c.font = `430 ${text}px 'Mona Sans Variable', sans-serif`;

  const left = text * 2.1;
  const right = width - 10;
  const top = text * 1.9;
  const bottom = height - text * 2;
  const x = (speed: number) => left + (Math.min(speed, MAP_SPEED.max) / MAP_SPEED.max) * (right - left);
  // The saved pattern ends at 7,000, so a shorter rev counter does not cut it off.
  const mostRpm = Math.max(MAP_RPM.max, revCounter(model.car).top);
  const y = (rpm: number) => bottom - (Math.min(rpm, mostRpm) / mostRpm) * (bottom - top);

  // Where the car usually runs
  const map = model.records.map;
  let peak = 0;
  for (const n of map) if (n > peak) peak = n;
  if (peak > 0) {
    c.fillStyle = color('--trace');
    for (let row = 0; row < MAP_ROWS; row++) {
      for (let column = 0; column < MAP_COLUMNS; column++) {
        const n = map[row * MAP_COLUMNS + column]!;
        if (n === 0) continue;
        c.globalAlpha = 0.1 + 0.42 * Math.sqrt(n / peak);
        const x0 = x(column * MAP_SPEED.step);
        const y0 = y((row + 1) * MAP_RPM.step);
        c.fillRect(x0, y0, x((column + 1) * MAP_SPEED.step) - x0 - 1, y(row * MAP_RPM.step) - y0 - 1);
      }
    }
    c.globalAlpha = 1;
  }

  // Axes
  c.lineWidth = 1;
  c.strokeStyle = color('--line');
  c.fillStyle = color('--soft');
  c.textAlign = 'right';
  c.textBaseline = 'middle';
  for (let rpm = 0; rpm <= mostRpm; rpm += 1000) {
    const py = Math.round(y(rpm)) + 0.5;
    c.beginPath();
    c.moveTo(left, py);
    c.lineTo(right, py);
    c.stroke();
    c.fillText(String(rpm / 1000), left - 7, py);
  }
  c.textAlign = 'center';
  c.textBaseline = 'top';
  const s = model.settings;
  const step = width < 420 ? 40 : 20;
  for (let mark = 0; ; mark += step) {
    const km = s.distance === 'mi' ? mark * 1.609344 : mark;
    if (km > MAP_SPEED.max) break;
    c.fillText(String(mark), x(km), bottom + 7);
  }
  c.textAlign = 'left';
  c.fillText('× 1,000 rpm', left - text * 1.1, 0);
  c.textAlign = 'right';
  c.fillText(speedUnit(s), right, 0);

  // Now
  const speed = model.live('speed');
  const rpm = model.live('rpm');
  if (speed === undefined || rpm === undefined) {
    shown.current = null;
    return;
  }
  const at = shown.current;
  // Readings come a few times a second, so glide between them.
  const ease = still || !at ? 1 : 0.22;
  const now = at ? { speed: at.speed + (speed - at.speed) * ease, rpm: at.rpm + (rpm - at.rpm) * ease } : { speed, rpm };
  shown.current = now;

  const trail = model.trail;
  const time = Date.now();
  c.lineCap = 'round';
  c.lineWidth = 2.5;
  c.strokeStyle = color('--ink');
  for (let i = 1; i < trail.length; i++) {
    const from = trail[i - 1]!;
    const isLast = i === trail.length - 1;
    const to = isLast ? now : trail[i]!;
    c.globalAlpha = Math.max(0, 1 - (time - trail[i]!.at) / TRAIL_MS) * 0.75;
    c.beginPath();
    c.moveTo(x(from.speed), y(from.rpm));
    c.lineTo(x(to.speed), y(to.rpm));
    c.stroke();
  }
  c.globalAlpha = 1;

  const px = x(now.speed);
  const py = y(now.rpm);
  c.lineWidth = 1.5;
  c.strokeStyle = color('--ink');
  c.beginPath();
  c.moveTo(left, py);
  c.lineTo(px, py);
  c.lineTo(px, bottom);
  c.stroke();
  c.beginPath();
  c.arc(px, py, 9, 0, Math.PI * 2);
  c.fillStyle = color('--field');
  c.fill();
  c.lineWidth = 2.5;
  c.strokeStyle = color('--ink');
  c.stroke();

  c.font = `560 ${text * 1.15}px 'Mona Sans Variable', sans-serif`;
  c.fillStyle = color('--ink');
  c.textBaseline = 'bottom';
  const beside = px + 16 + text * 6 < right;
  c.textAlign = beside ? 'left' : 'right';
  c.fillText(`${number(Math.round(rpm / 10) * 10)} rpm`, px + (beside ? 14 : -14), py - 8);
}
