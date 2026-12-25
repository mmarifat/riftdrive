/** Made-up drives for checking the screens in a browser. Used by no part of the app. */
import { fuelRate } from '../src/obd/fuel';
import { addToMap, type RatioMap } from '../src/track/ratio-map';
import { TRIP_GAP_MS, TripRecorder, type OpenTrip } from '../src/track/trip';

export function sampleTrips(now: number, map: RatioMap, price: number): OpenTrip[] {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const done: OpenTrip[] = [];
  const drive = (start: number, minutes: number, top: number, jams: number) => {
    const recorder = new TripRecorder((t) => done.push(t));
    let [speed, target, coolant] = [0, 0, 18];
    const seconds = minutes * 60;
    for (let i = 0; i <= seconds; i++) {
      if (i % 25 === 0) target = i > seconds - 25 || random() < jams ? 0 : top * (0.45 + random() * 0.6);
      const push = target > speed ? 3 + random() * (random() < 0.06 ? 9 : 3) : -(4 + (random() < 0.05 ? 10 : random() * 3));
      speed = target > speed ? Math.min(target, speed + push) : Math.max(target, speed + push);
      coolant = Math.min(88 + random() * 3, coolant + 0.22);
      const accelerating = speed > 1 && target > speed;
      const rpm = speed < 1 ? 760 + random() * 40 : 1150 + speed * 17 + (accelerating ? 900 : 0) + random() * 120;
      const load = speed < 1 ? 22 : accelerating ? 72 + random() * 15 : 30 + speed / 5;
      const mapKpa = 18 + load * 0.85;
      const at = start + i * 1000;
      recorder.tick(at, { rpm, speed, coolant, volts: 14.1 + random() * 0.3, load, throttle: 12 + load * 0.5, fuelRate: fuelRate(1.339, { rpm, mapKpa, intakeC: 22 })! });
      recorder.speedRead(at, Math.round(speed));
      addToMap(map, speed, rpm);
    }
    recorder.tick(start + seconds * 1000 + TRIP_GAP_MS, { rpm: 0 });
    done[done.length - 1]!.trip.price = price;
  };
  for (let back = 75; back >= 1; back--) {
    const day = new Date(now);
    day.setDate(day.getDate() - back);
    const at = (h: number, m: number) => new Date(day).setHours(h, m, 0, 0);
    if (day.getDay() % 6 !== 0) {
      drive(at(8, 5 + Math.floor(random() * 15)), 22 + random() * 9, 62, 0.25);
      drive(at(17, 20 + Math.floor(random() * 30)), 26 + random() * 14, 58, 0.32);
      if (random() < 0.3) drive(at(19, 30), 5 + random() * 3, 42, 0.3);
    } else if (random() < 0.7) drive(at(11, 10), 35 + random() * 40, 112, 0.05);
  }
  return done.reverse();
}
