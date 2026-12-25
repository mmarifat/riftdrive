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

/** Which screen each picture shows: the navigation button, then what to press there, then the heading to scroll to. */
const VIEWS: Record<string, { nav: RegExp; press?: [string, RegExp][]; from?: string }> = {
  start: { nav: /Drive/ },
  drive: { nav: /Drive/ },
  readings: { nav: /Drive/, press: [['.choice button', /Readings/]] },
  codes: { nav: /Health/ },
  trip: { nav: /Trips/, press: [['.rows button', /mile/]], from: 'Time by speed' },
  statistics: { nav: /Trips/, press: [['.choice button', /Statistics/], ['.choice button', /30 days/]], from: 'Driving time' },
  care: { nav: /Care/ },
  colours: { nav: /Setup/, from: 'Colours' },
  'head-unit': { nav: /Drive/ },
  'head-unit-home': { nav: /Home/ },
};

export async function picture(name: string): Promise<string> {
  const view = VIEWS[name];
  if (!view) throw new Error(`Pick one of ${Object.keys(VIEWS).join(', ')}`);
  const onHeadUnit = name.startsWith('head-unit');
  if (location.hostname !== '[::1]') throw new Error('Open http://[::1]:5178 instead, so no saved records get into a picture.');
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const press = (selector: string, text: RegExp) => [...document.querySelectorAll<HTMLElement>(selector)].find((b) => text.test(`${b.textContent} ${b.getAttribute('aria-label') ?? ''}`))?.click();
  const now = Date.now();

  await look({ live: true, speed: 45 * MILE, home: onHeadUnit, song: 'Night drive' });
  const { model, car } = (window as any).sim;
  // Holds a steady speed, which the simulated car would otherwise change by itself.
  Object.defineProperty(car, 'target', { get: () => 45 * MILE, set() {} });
  car.speed = 45 * MILE;
  model.changeCar({ engineLitres: 1.3 });
  await model.readCodes();
  model.change({ distance: 'mi', economy: 'mpg', currency: '£', fuelPrice: PRICE, speedLimit: 70 * MILE, sound: false, driver: '', hidesSidebar: !onHeadUnit, stats: 'gauges', theme: 'day', dayTheme: 'porcelain' });
  const drives = sampleTrips(now, model.records.map, PRICE);
  const [last, ...earlier] = drives.map((t) => t.trip);
  // The charts of the trip that one picture opens.
  for (const { trip, samples } of drives.slice(0, 3)) await model.store.save(model.key(`trip-${trip.id}`), samples);
  model.update('trips', [last, ...earlier]);
  // The trip under way: half an hour into the last made-up one.
  if (model.recorder.open) Object.assign(model.recorder.open.trip, { ...last, id: model.recorder.open.trip.id, startedAt: now - 26 * 60_000, endedAt: now, maxSpeed: 58 * MILE });
  model.update('odometer', { km: 61_240 * MILE, at: now });
  model.update('service', model.records.service.map((item: object) => ({ ...item, lastKm: null, lastAt: null })));
  const done: [string, number, number][] = [
    ['belt', 41_800, 1150],
    ['coolant', 41_800, 1150],
    ['valves', 48_300, 700],
    ['plugs', 48_300, 700],
    ['battery', 58_900, 140],
    ['brake', 52_100, 460],
    ['gearbox', 50_400, 560],
    ['air', 55_700, 290],
    ['pollen', 55_700, 290],
    ['oil', 57_900, 150],
    ['tyres', 58_900, 140],
  ];
  for (const [id, miles, days] of done) model.markServiced(id, miles * MILE, now - days * DAY);
  model.message = '';

  if (name === 'start') await model.disconnect();
  press('.nav-item', view.nav);
  await wait(400);
  for (const [selector, text] of view.press ?? []) {
    press(selector, text);
    await wait(500);
  }
  if (view.from) {
    const top = [...document.querySelectorAll('.screen *')].find((e) => !e.children.length && e.textContent === view.from)!.parentElement!;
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
