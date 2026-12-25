import { useMemo, useState } from 'react';
import type { Model, Settings } from '../model';
import { buckets, byLength, previous, totals, tripCost, weekHours, within, type Period, type Totals } from '../track/stats';
import { SPEED_BANDS, type Trip } from '../track/trip';
import { Bars, Shares, WeekGrid, type Share } from './charts';
import { day, distance, distanceUnit, duration, economy, economyValue, ECONOMY_UNIT, money, number, speedUnit, toShown } from './format';
import { Choice } from './parts';
import { Fact } from './Trips';

type Measure = 'distance' | 'time' | 'fuel' | 'cost';

const SPAN: Record<Period, string> = { week: '7 days', month: '30 days', year: '12 months' };

export function Statistics({ model, onSetup }: { model: Model; onSetup: () => void }) {
  const [period, setPeriod] = useState<Period>('month');
  const [measure, setMeasure] = useState<Measure>('distance');
  const s = model.settings;
  const { trips } = model.records;
  const { fuelFactor: factor } = model.car;
  const today = new Date().toDateString();

  // The app redraws ten times a second while driving, and none of this changes then.
  const found = useMemo(() => {
    const now = Date.now();
    const slots = buckets(period, now);
    const mine = within(trips, { from: slots[0]!.from, to: slots[slots.length - 1]!.to });
    return {
      mine,
      slots: slots.map((slot) => ({ ...slot, sum: totals(within(mine, slot), factor, s.fuelPrice) })),
      sum: totals(mine, factor, s.fuelPrice),
      before: totals(within(trips, previous(period, now)), factor, s.fuelPrice),
      week: weekHours(mine),
    };
  }, [trips, factor, s.fuelPrice, period, today]);

  const { mine, slots, sum, before, week } = found;
  const edges = (s.distance === 'mi' ? [2, 5, 20] : [3, 10, 30]).map((n) => (s.distance === 'mi' ? n * 1.609344 : n));
  const lengths = byLength(mine, edges, factor);

  const measures: Record<Measure, { label: string; value: (t: Totals) => number; format: (v: number) => string }> = {
    distance: { label: 'Distance', value: (t) => toShown(t.km, s), format: (v) => `${number(v, 1)} ${distanceUnit(s)}` },
    time: { label: 'Minutes', value: (t) => t.seconds / 60, format: (v) => duration(v * 60) },
    fuel: { label: 'Fuel', value: (t) => t.litres, format: (v) => `${number(v, 1)} L` },
    cost: { label: 'Cost', value: (t) => t.cost ?? 0, format: (v) => money(v, s) },
  };
  const offered = (['distance', 'time', ...(sum.litres > 0 ? ['fuel'] : []), ...(sum.cost !== null ? ['cost'] : [])] as Measure[]);
  const shown = measures[offered.includes(measure) ? measure : 'distance'];
  const name = (from: number) =>
    period === 'year' ? new Date(from).toLocaleDateString([], { month: 'long', year: 'numeric' }) : day(from);
  const label = (from: number) =>
    new Date(from).toLocaleDateString([], period === 'year' ? { month: 'short' } : period === 'week' ? { weekday: 'short' } : { day: 'numeric', month: 'short' });

  return (
    <>
      <Choice<Period> label="Period" value={period} options={(['week', 'month', 'year'] as const).map((p) => [p, SPAN[p]])} onChange={setPeriod} />
      {mine.length === 0 ? (
        <p className="soft">No trips in the last {SPAN[period]}.</p>
      ) : (
        <>
          <header className="headline">
            <h1>
              {distance(sum.km, s, sum.km < 100 ? 1 : 0)} in {sum.trips} {sum.trips === 1 ? 'trip' : 'trips'}
            </h1>
            <p className="soft">{compare(sum, before, period)}</p>
          </header>
          <dl className="tiles figures">
            <Fact label="Driving time" value={duration(sum.seconds)} />
            <Fact label="Standing still" value={`${duration(sum.idleSeconds)}, ${percent(sum.idleSeconds, sum.seconds)}`} />
            {sum.litres > 0 && (
              <>
                <Fact label="Fuel, estimated" value={`${number(sum.litres, 1)} L`} />
                <Fact label="Average, estimated" value={economy(sum.litres, sum.fuelKm, s)} />
              </>
            )}
            {sum.cost !== null && (
              <>
                <Fact label="Fuel cost" value={money(sum.cost, s)} />
                <Fact label={s.distance === 'mi' ? 'Cost per mile' : 'Cost per km'} value={money(sum.cost / toShown(sum.fuelKm, s), s)} />
              </>
            )}
          </dl>
          {(sum.litres === 0 || sum.cost === null) && (
            <p className="hint">
              <span>{sum.litres === 0 ? 'Add the engine size to see fuel use from your next trip on.' : 'Add what you pay for fuel to see costs.'}</span>
              <button className="secondary" onClick={onSetup}>
                Open Setup
              </button>
            </p>
          )}
          <section>
            <Choice<Measure> label="Measure" value={offered.includes(measure) ? measure : 'distance'} options={offered.map((m) => [m, measures[m].label])} onChange={setMeasure} />
            <Bars
              title={`${shown.label} ${period === 'year' ? 'per month' : 'per day'}`}
              bars={slots.map((slot) => ({ label: label(slot.from), name: name(slot.from), value: shown.value(slot.sum) }))}
              format={shown.format}
            />
          </section>
          <Findings sum={sum} before={before} lengths={lengths} edges={edges} s={s} />
          {sum.watchedSeconds > 0 && (
            <section>
              <h2>Time by speed</h2>
              <Shares rows={bandShares(sum.bands, s)} />
            </section>
          )}
          <section>
            <h2>Driving by hour of the week</h2>
            <WeekGrid week={week} format={(minutes) => duration(minutes * 60)} />
          </section>
          {lengths.filter((g) => g.trips > 0).length > 1 && (
            <section>
              <h2>Fuel use by trip length</h2>
              <Shares
                rows={lengths.flatMap((group, i) =>
                  group.trips === 0
                    ? []
                    : [{
                        name: lengthName(edges, i, s),
                        detail: `${group.trips} ${group.trips === 1 ? 'trip' : 'trips'}`,
                        value: Number(economyValue(group.litres, group.km, s)?.replace(/[^\d.]/g, '') ?? 0),
                        text: economy(group.litres, group.km, s),
                      }],
                )}
              />
              <p className="soft footnote">{s.economy === 'l100' ? 'Shorter bars are better.' : 'Longer bars are better.'}</p>
            </section>
          )}
          <Bests trips={mine} model={model} />
        </>
      )}
    </>
  );
}

const percent = (part: number, whole: number): string => `${Math.round((part / Math.max(whole, 1)) * 100)}%`;

function compare(sum: Totals, before: Totals, period: Period): string {
  if (before.km < 1) return `Nothing recorded in the ${SPAN[period]} before to compare with.`;
  const change = Math.round((sum.km / before.km - 1) * 100);
  return change === 0 ? `The same distance as the ${SPAN[period]} before.` : `${Math.abs(change)}% ${change > 0 ? 'further' : 'less'} than the ${SPAN[period]} before.`;
}

const BAND_NAMES = ['Standing still', 'Slow traffic', 'Town', 'Open road', 'Motorway'];

export function bandShares(bands: number[], s: Settings): Share[] {
  const total = bands.reduce((a, b) => a + b, 0);
  const edge = (i: number) => Math.round(toShown(SPEED_BANDS[i]!, s));
  return BAND_NAMES.map((name, i) => ({
    name,
    detail: i === 0 ? undefined : i === 1 ? `under ${edge(2)} ${speedUnit(s)}` : i === 4 ? `over ${edge(4)} ${speedUnit(s)}` : `${edge(i)} to ${edge(i + 1)} ${speedUnit(s)}`,
    value: bands[i] ?? 0,
    text: `${duration(bands[i] ?? 0)}, ${percent(bands[i] ?? 0, total)}`,
    quiet: i === 0,
  })).filter((row) => row.value > 0);
}

function lengthName(edges: number[], i: number, s: Settings): string {
  const at = (n: number) => number(toShown(edges[n]!, s));
  if (i === 0) return `Under ${at(0)} ${distanceUnit(s)}`;
  return i === edges.length ? `Over ${at(i - 1)} ${distanceUnit(s)}` : `${at(i - 1)} to ${at(i)} ${distanceUnit(s)}`;
}

/** Only says something when there is enough driving behind it. */
function Findings({ sum, before, lengths, edges, s }: {
  sum: Totals;
  before: Totals;
  lengths: { trips: number; km: number; litres: number }[];
  edges: number[];
  s: Settings;
}) {
  const lines: string[] = [];
  const [short] = lengths;
  const long = lengths.slice(2).reduce((a, g) => ({ km: a.km + g.km, litres: a.litres + g.litres }), { km: 0, litres: 0 });
  if (short && short.trips >= 3 && long.km >= 20) {
    const extra = Math.round((short.litres / short.km / (long.litres / long.km) - 1) * 100);
    if (extra >= 15) {
      const unit = s.distance === 'mi' ? 'mile' : 'kilometre';
      lines.push(`Trips under ${number(toShown(edges[0]!, s))} ${distanceUnit(s)} used ${extra}% more fuel per ${unit} than trips over ${number(toShown(edges[1]!, s))} ${distanceUnit(s)}.`);
    }
  }
  if (sum.litres >= 2 && sum.idleLitres / sum.litres >= 0.05) {
    const cost = sum.cost === null ? '' : `, about ${money((sum.cost * sum.idleLitres) / sum.litres, s)}`;
    lines.push(`Standing still with the engine running used ${number(sum.idleLitres, 1)} L${cost}. That is ${percent(sum.idleLitres, sum.litres)} of your fuel.`);
  }
  if (sum.watchedSeconds >= 1800 && sum.coldSeconds / sum.watchedSeconds >= 0.25) {
    lines.push(`The engine was still warming up for ${percent(sum.coldSeconds, sum.watchedSeconds)} of the time. It uses more fuel and wears faster when cold, so joining short trips together helps.`);
  }
  if (sum.watchedKm >= 50) {
    const rate = (n: number, km: number) => (n / toShown(km, s)) * 100;
    const now = rate(sum.brakes, sum.watchedKm);
    const then = before.watchedKm >= 50 ? rate(before.brakes, before.watchedKm) : null;
    const change = then === null || Math.round(then) === Math.round(now) ? '' : `, ${now < then ? 'down' : 'up'} from ${number(then)}`;
    lines.push(`You braked hard ${number(now)} times and accelerated hard ${number(rate(sum.accelerations, sum.watchedKm))} times per 100 ${distanceUnit(s)}${change && `. Hard braking is${change.slice(1)}`}.`);
  }
  if (lines.length === 0) return null;
  return (
    <section>
      <h2>Driving habits</h2>
      <ul className="findings">
        {lines.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
    </section>
  );
}

function Bests({ trips, model }: { trips: Trip[]; model: Model }) {
  const s = model.settings;
  const most = (list: Trip[], value: (t: Trip) => number) => (list.length ? list.reduce((a, b) => (value(b) > value(a) ? b : a)) : null);
  const longest = most(trips, (t) => t.km)!;
  const fastest = most(trips, (t) => t.maxSpeed)!;
  // A short downhill run would win every time.
  const thriftiest = most(trips.filter((t) => t.rawLitres > 0 && t.km >= 5), (t) => t.km / t.rawLitres);
  const dearest = most(trips.filter((t) => model.cost(t) !== null), (t) => tripCost(t, model.car.fuelFactor, s.fuelPrice)!);
  return (
    <section>
      <h2>Records</h2>
      <dl className="tiles figures">
        <Fact label="Longest trip" value={distance(longest.km, s)} note={day(longest.startedAt)} />
        <Fact label="Top speed" value={`${number(toShown(fastest.maxSpeed, s))} ${speedUnit(s)}`} note={day(fastest.startedAt)} />
        {thriftiest && (
          <Fact
            label="Least fuel"
            value={`${economyValue(thriftiest.rawLitres * model.car.fuelFactor, thriftiest.km, s)} ${ECONOMY_UNIT[s.economy]}`}
            note={day(thriftiest.startedAt)}
          />
        )}
        {dearest && <Fact label="Dearest trip" value={money(model.cost(dearest)!, s)} note={day(dearest.startedAt)} />}
      </dl>
    </section>
  );
}
