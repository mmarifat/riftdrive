import { useState } from 'react';
import type { Model } from '../model';
import { BATTERY, PID_BY_KEY, PIDS, type Group, type Reading } from '../obd/pids';
import { isPartial } from '../track/handled';
import { dueState, firstLimit } from '../track/care';
import type { Gearbox } from '../track/cars';
import { buckets, totals, within } from '../track/stats';
import type { Screen } from './screens';
import { Logo } from './Badge';
import { dueText } from './Care';
import { Sparkline } from './charts';
import { useModel } from './context';
import { day, distance, distanceUnit, duration, economy, ECONOMY_UNIT, economyValue, fullDate, money, number, reading, toShown } from './format';
import { judge } from './judge';
import { Choice } from './parts';
import { RatioPlot } from './RatioPlot';
import { SetLimit } from './SpeedLimit';
import { Stats, WeekStats } from './Stats';
import { Revs, SpeedNow } from './Studio';

export type View = 'drive' | 'gearing' | 'all';

/** Sits in the top bar, so the Drive screen itself is free for the road. */
export function ViewSwitch({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  return <Choice label="View" value={view} options={[['drive', 'Drive'], ['gearing', 'Gearing'], ['all', 'Readings']]} onChange={onChange} />;
}

export function Drive({ view, onConnect, onScreen }: { view: View; onConnect: () => void; onScreen: (screen: Screen) => void }) {
  const model = useModel();
  const [isSetting, setSetting] = useState(false);
  const { device } = model.settings;

  if (!model.isLinked) {
    const { session } = model;
    return (
      <div className="dash dash-start">
        <section className="welcome">
          <Logo model={model} />
          <p role="status">{model.isResting ? 'Nothing answered for 10 minutes, so the adapter may sleep to spare your battery. Tap anywhere to connect again.' : session ? session.problem || `Looking for ${device?.name ?? 'your adapter'}.` : 'Turn the ignition on, then connect.'}</p>
          <div className="actions">
            {session ? (
              <button className="secondary" onClick={() => void model.disconnect()}>
                Stop looking
              </button>
            ) : (
              <button className="primary" onClick={() => (device ? model.connect(device) : onConnect())}>
                Connect
              </button>
            )}
            {device && (
              <button className="quiet" onClick={onConnect}>
                Other adapter
              </button>
            )}
          </div>
        </section>
        <section className="stats" aria-label="Past 7 days">
          <WeekStats model={model} />
        </section>
        <Home model={model} onScreen={onScreen} />
      </div>
    );
  }
  if (view === 'gearing') return <Gearing model={model} />;
  if (view === 'all') return <AllReadings model={model} />;
  return (
    <div className="dash">
      <SpeedNow model={model} onLimit={() => setSetting(true)} />
      <Stats model={model} onSetup={() => onScreen('setup')} />
      {model.settings.stats !== 'gauges' && <Revs model={model} />}
      <Glance model={model} onSetup={() => onScreen('setup')} />
      {isSetting && <SetLimit model={model} onClose={() => setSetting(false)} />}
    </div>
  );
}

/** What the app already knows while nothing is connected. Each part opens its own screen. */
function Home({ model, onScreen }: { model: Model; onScreen: (screen: Screen) => void }) {
  const s = model.settings;
  const { trips, scans, service } = model.records;
  const now = Date.now();
  const last = trips[0];
  const days = buckets('week', now);
  // The same seven days as the chart above.
  const week = totals(within(trips, { from: days[0]!.from, to: days[6]!.to }), model.car.fuelFactor, s.fuelPrice);
  const codes = model.openCodes;
  const next =
    model.odometer === null
      ? null
      : service
          .filter((item) => !item.hidden)
          .map((item) => ({ item, due: dueState(item, model.odometer!, now) }))
          .filter(({ due }) => due.level !== 'unknown')
          .sort((a, b) => b.due.used - a.due.used)[0];
  return (
    <section className="home" aria-label="Your car">
      <button onClick={() => onScreen('codes')} data-level={codes.length ? 'due' : undefined}>
        <span>Car health</span>
        <strong>{codes.length ? `${codes.length} ${codes.length === 1 ? 'fault code' : 'fault codes'}` : !scans[0] ? 'Not read yet' : scans[0].missing ? 'Codes not listed' : isPartial(scans[0], model.car) ? 'No standard codes' : 'No fault codes'}</strong>
        <span>{codes.length ? codes.join(', ') : scans[0] ? `Read ${fullDate(scans[0].at)}` : 'Connect to read it'}</span>
      </button>
      <button onClick={() => onScreen('trips')}>
        <span>Last trip</span>
        <strong>{last ? distance(last.km, s) : 'None yet'}</strong>
        <span>{last ? `${day(last.startedAt)}, ${duration((last.endedAt - last.startedAt) / 1000)}` : 'Trips record themselves'}</span>
      </button>
      <button onClick={() => onScreen('trips')}>
        <span>Fuel, past 7 days</span>
        <strong>{week.cost !== null ? money(week.cost, s) : week.litres > 0 ? `${number(week.litres, 1)} L` : 'No data yet'}</strong>
        <span>{week.litres > 0 ? economy(week.litres, week.fuelKm, s) : model.needsEngineSize ? 'Needs your engine size' : 'Shows after a trip'}</span>
      </button>
      <button onClick={() => onScreen('care')} data-level={next?.due.level}>
        <span>Next service</span>
        <strong>{next ? next.item.name : 'Not set'}</strong>
        <span>{next ? dueText(firstLimit(next.item, next.due), true, model) : model.odometer === null ? 'Add your odometer' : 'Enter the last one'}</span>
      </button>
    </section>
  );
}

/** What is worth a glance and not already a gauge. Everything else is under Readings. */
function Glance({ model, onSetup }: { model: Model; onSetup: () => void }) {
  const s = model.settings;
  const speed = model.live('speed');
  const rate = model.fuelRate;
  const trip = model.recorder.open?.trip;
  const cost = trip ? model.cost(trip) : null;
  const moving = speed !== undefined && speed >= 5;
  const using = rate === undefined || speed === undefined ? null : moving ? economyValue(rate, speed, s) : number(rate, 1);
  const average = trip && trip.km > 0.5 ? economy(trip.rawLitres * model.car.fuelFactor, trip.km, s) : null;
  return (
    <section className="glance" data-few={s.stats === 'gauges' || undefined} aria-label="At a glance">
      {(s.stats === 'gauges' ? [] : (['coolant', 'volts', 'load'] as const)).map((key) => {
        const definition = key === 'volts' ? BATTERY : PID_BY_KEY.get(key)!;
        const value = model.live(key);
        const verdict = value === undefined ? null : judge(model, key, value);
        const shown = value === undefined ? null : reading(definition, value, s);
        return <Item key={key} name={definition.label} value={shown?.text ?? '–'} unit={shown?.unit} note={verdict?.word} bad={verdict?.bad} />;
      })}
      {model.needsEngineSize ? (
        <button className="glance-ask" onClick={onSetup}>
          Add your engine size to see fuel use and cost
        </button>
      ) : (
        <>
          <Item name="Using now" value={using ?? '–'} unit={using === null ? undefined : moving ? ECONOMY_UNIT[s.economy] : 'L/h'} note={average ? `Trip ${average}` : undefined} />
          <Item name="Fuel cost" value={cost === null ? '–' : money(cost, s)} note={s.fuelPrice === null ? 'No price set' : 'This trip'} />
        </>
      )}
      <Item name="This trip" value={trip ? number(toShown(trip.km, s), 1) : '–'} unit={trip ? distanceUnit(s) : undefined} note={trip ? duration((trip.endedAt - trip.startedAt) / 1000) : undefined} />
    </section>
  );
}

export function Item({ name, value, unit, note, bad }: { name: string; value: string; unit?: string; note?: string; bad?: boolean }) {
  return (
    <div className="glance-item" data-bad={bad || undefined}>
      <span>{name}</span>
      <strong>
        {value}
        {unit && <small>{unit}</small>}
      </strong>
      <em>{note ?? ''}</em>
    </div>
  );
}

function Tile({ model, definition, onOpen, isOpen }: { model: Model; definition: Reading; onOpen?: () => void; isOpen?: boolean }) {
  const { key, label, about, say, decimals } = definition;
  const value = model.live(key);
  const recent = model.recent.get(key);
  const shown = value === undefined ? null : reading(definition, value, model.settings);
  const verdict = value === undefined ? null : judge(model, key, value);
  const varies = recent && recent.high > recent.low;
  const plain = (v: number) => reading(definition, v, model.settings).text;
  const body = (
    <>
      <span className="tile-head">
        {label}
        {verdict && <em data-bad={verdict.bad || undefined}>{verdict.word}</em>}
      </span>
      <span className="tile-value" data-words={say ? true : undefined}>
        {shown?.text ?? '–'}
        {shown?.unit && <small>{shown.unit}</small>}
      </span>
      {!say && (
        <>
          <Sparkline recent={recent} span={decimals === 2 ? 0.2 : decimals === 1 ? 1.5 : 8} />
          <span className="tile-range">{varies ? `${plain(recent.low)} to ${plain(recent.high)}` : ''}</span>
        </>
      )}
      {isOpen && <span className="tile-about">{about}</span>}
    </>
  );
  return onOpen ? (
    <button className="tile" aria-expanded={isOpen} onClick={onOpen}>
      {body}
    </button>
  ) : (
    <div className="tile">{body}</div>
  );
}

const SLIP: Record<Gearbox | 'unknown', string> = {
  cvt: 'Points well above it can mean the CVT is slipping.',
  auto: 'Each gear draws its own line. Points between or above them can mean the gearbox is slipping.',
  manual: 'Each gear draws its own line. Points above them in gear can mean the clutch is slipping.',
  unknown: 'Points well above it can mean the clutch or gearbox is slipping.',
};

function Gearing({ model }: { model: Model }) {
  return (
    <figure className="plot">
      <RatioPlot model={model} />
      <figcaption>Shaded: where your engine usually runs. {SLIP[model.car.gearbox ?? 'unknown']}</figcaption>
    </figure>
  );
}

const GROUPS: Group[] = ['Engine', 'Driving', 'Fuel and air', 'Exhaust', 'Since the codes were cleared'];

function AllReadings({ model }: { model: Model }) {
  const [open, setOpen] = useState<string | null>(null);
  const supported = model.session?.state === 'live' ? model.session.supported : null;
  if (!supported?.size) return <p className="soft pad">The readings appear once the engine computer answers. Turn the ignition on.</p>;
  const offered = [...PIDS.filter((p) => supported.has(p.pid)), BATTERY];
  const missing = PIDS.filter((p) => !supported.has(p.pid)).map((p) => p.label.toLowerCase());
  return (
    <div className="readings">
      <p className="soft">Your car offers {offered.length} readings. Tap one to see what it means. The small charts go back up to two minutes.</p>
      {GROUPS.map((group) => {
        const rows = offered.filter((p) => p.group === group);
        return (
          rows.length > 0 && (
            <section key={group}>
              <h2>{group}</h2>
              <div className="tiles">
                {rows.map((p) => (
                  <Tile key={p.key} model={model} definition={p} isOpen={open === p.key} onOpen={() => setOpen(open === p.key ? null : p.key)} />
                ))}
              </div>
            </section>
          )
        );
      })}
      {missing.length > 0 && <p className="soft footnote">This car does not report: {missing.join(', ')}.</p>}
    </div>
  );
}
