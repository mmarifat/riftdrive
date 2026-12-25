/**
 * Sets up each picture in docs/ with a simulated car and made-up trips. Used by no part of the app.
 *
 * Open http://[::1]:5178 at 393 by 852 for a phone or 1024 by 600 for a head unit. That address has its own, empty
 * storage. In the console: `(await import('/test/pictures.ts')).picture('drive')`, then take the screenshot.
 */
import { look } from './look';
import { sampleTrips } from './sample-trips';

const MILE = 1.609344;
const DAY = 86_400_000;
const PRICE = 1.42;

export async function picture(name: 'start' | 'drive' | 'statistics' | 'head-unit'): Promise<string> {
  if (location.hostname !== '[::1]') throw new Error('Open http://[::1]:5178 instead, so no saved records get into a picture.');
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const press = (selector: string, text: RegExp) => [...document.querySelectorAll<HTMLElement>(selector)].find((b) => text.test(`${b.textContent} ${b.getAttribute('aria-label') ?? ''}`))?.click();
  const now = Date.now();

  await look({ live: true, speed: 45 * MILE, home: name === 'head-unit' });
  const { model, car } = (window as any).sim;
  // Holds a steady speed, which the simulated car would otherwise change by itself.
  Object.defineProperty(car, 'target', { get: () => 45 * MILE, set() {} });
  car.speed = 45 * MILE;
  model.changeCar({ engineLitres: 1.3 });
  await model.readCodes();
  model.change({ distance: 'mi', economy: 'mpg', currency: '£', fuelPrice: PRICE, speedLimit: 70 * MILE, sound: false, driver: '', hidesSidebar: name !== 'head-unit', stats: 'gauges', theme: name === 'statistics' ? 'day' : 'night' });
  const [last, ...earlier] = sampleTrips(now, model.records.map, PRICE).map((t) => t.trip);
  model.update('trips', [last, ...earlier]);
  // The trip under way: half an hour into the last made-up one.
  if (model.recorder.open) Object.assign(model.recorder.open.trip, { ...last, id: model.recorder.open.trip.id, startedAt: now - 26 * 60_000, endedAt: now, maxSpeed: 58 * MILE });
  model.update('odometer', { km: 61_240 * MILE, at: now });
  model.update('service', model.records.service.map((item: object) => ({ ...item, lastKm: null, lastAt: null })));
  model.markServiced('tyres', 58_900 * MILE, now - 140 * DAY);
  model.message = '';

  if (name === 'start') await model.disconnect();
  press('.nav-item', name === 'statistics' ? /Trips/ : /Drive/);
  await wait(400);
  if (name === 'statistics') {
    press('.choice button', /Statistics/);
    await wait(300);
    press('.choice button', /30 days/);
    await wait(500);
    // From the figures down, so the whole chart shows.
    const top = [...document.querySelectorAll('.screen *')].find((e) => !e.children.length && e.textContent === 'Driving time')!.parentElement!;
    const screen = document.querySelector('.screen')!;
    screen.scrollTop += top.getBoundingClientRect().top - screen.getBoundingClientRect().top - 8;
  }
  // Phones and head units show no scroll bar.
  document.head.insertAdjacentHTML('beforeend', '<style>::-webkit-scrollbar { display: none }</style>');
  await wait(6000);
  model.message = '';
  model.changed();
  await wait(300);
  const screen = document.querySelector('.screen')!;
  return JSON.stringify({ name, car: model.car.name, vin: model.car.vin ?? null, trips: model.records.trips.length, over: [screen.scrollHeight - screen.clientHeight, screen.scrollWidth - screen.clientWidth], text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 900) });
}
