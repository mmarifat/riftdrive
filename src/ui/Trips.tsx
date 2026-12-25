import { useEffect, useState } from 'react';
import type { Model } from '../model';
import { saveFile } from '../store/files';
import type { DrivingEvent, Sample, Trip } from '../track/trip';
import { Shares } from './charts';
import { useModel } from './context';
import { clock, day, distance, duration, economy, isoDay, money, number, speedUnit, toShown } from './format';
import { Choice, Dialog, Empty, Icon } from './parts';
import { bandShares, Statistics } from './Statistics';
import { TripCharts } from './TripCharts';

export function Trips({ onSetup }: { onSetup: () => void }) {
  const model = useModel();
  const [view, setView] = useState<'trips' | 'stats'>('trips');
  const [openId, setOpenId] = useState<string | null>(null);
  const { trips } = model.records;
  const s = model.settings;
  const open = trips.find((t) => t.id === openId);
  if (open) return <TripDetail key={open.id} model={model} trip={open} onBack={() => setOpenId(null)} />;

  const current = model.recorder.open?.trip;
  if (trips.length === 0 && !current) {
    return (
      <Empty title="No trips yet">
        <p>Trips record themselves while the app is open and connected. The first appears here a few minutes after you switch the engine off, and your statistics build up from there.</p>
      </Empty>
    );
  }
  return (
    <div className="page">
      <Choice label="View" value={view} options={[['trips', 'Trips'], ['stats', 'Statistics']]} onChange={setView} />
      {view === 'stats' ? (
        <Statistics model={model} onSetup={onSetup} />
      ) : (
        <>
          {current && (
            <p className="recording">
              Recording now: {distance(current.km, s)} since {clock(current.startedAt)}
            </p>
          )}
          <ul className="rows trips">
            {trips.map((t) => {
              const cost = model.cost(t);
              return (
                <li key={t.id}>
                  <button onClick={() => setOpenId(t.id)}>
                    <span>
                      <b>{day(t.startedAt)}</b> {clock(t.startedAt)}
                    </span>
                    <b>{distance(t.km, s)}</b>
                    <span className="soft">
                      {duration((t.endedAt - t.startedAt) / 1000)}
                      {t.stops ? `, ${t.stops} ${t.stops === 1 ? 'stop' : 'stops'}` : ''}
                    </span>
                    <span className="soft">
                      {economy(t.rawLitres * model.car.fuelFactor, t.km, s)}
                      {cost !== null && `, ${money(cost, s)}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

export function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {value}
        {note && <small>{note}</small>}
      </dd>
    </div>
  );
}

const times = (trip: Trip, kind: DrivingEvent['kind']): string => {
  const n = trip.events?.filter((e) => e.kind === kind).length ?? 0;
  return n === 0 ? 'None' : n === 1 ? 'Once' : `${n} times`;
};

function TripDetail({ model, trip, onBack }: { model: Model; trip: Trip; onBack: () => void }) {
  const s = model.settings;
  const [samples, setSamples] = useState<Sample[] | null | undefined>(undefined);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    void model.loadSamples(trip.id).then(setSamples);
  }, [model, trip.id]);

  const total = trip.movingSeconds + trip.idleSeconds;
  const cost = model.cost(trip);
  const sprint = trip.to100 ?? (s.distance === 'mi' ? undefined : trip.to60);
  const exportCsv = () => {
    const lines = (samples ?? []).map(([t, ...rest]) => [new Date(trip.startedAt + t * 1000).toISOString(), ...rest.map((v) => v ?? '')].join(','));
    const text = ['time,speed_kmh,engine_rpm,coolant_c,battery_v,fuel_l_per_h_uncalibrated,engine_effort_percent,throttle_percent', ...lines].join('\n');
    saveFile(`trip-${isoDay(trip.startedAt)}-${trip.id.slice(-5)}.csv`, text, 'text/csv').then(
      (where) => model.say(where),
      (error: unknown) => model.report(error),
    );
  };

  return (
    <div className="page">
      <header className="detail-head">
        <button className="icon-button" onClick={onBack} aria-label="Back to all trips">
          <Icon name="back" />
        </button>
        <h1>
          {day(trip.startedAt)}, {clock(trip.startedAt)} to {clock(trip.endedAt)}
        </h1>
      </header>
      <dl className="tiles figures">
        <Fact label="Distance" value={distance(trip.km, s)} />
        <Fact label="Time" value={duration(total)} />
        <Fact label="Standing still" value={duration(trip.idleSeconds)} note={trip.stops ? `${trip.stops} ${trip.stops === 1 ? 'stop' : 'stops'}` : undefined} />
        <Fact label="Average moving" value={trip.movingSeconds ? `${number(toShown(trip.km, s) / (trip.movingSeconds / 3600))} ${speedUnit(s)}` : '–'} />
        <Fact label="Top speed" value={`${number(toShown(trip.maxSpeed, s))} ${speedUnit(s)}`} />
        <Fact label="Fuel, estimated" value={trip.rawLitres > 0 ? `${number(trip.rawLitres * model.car.fuelFactor, 1)} L` : 'No fuel data'} />
        <Fact label="Economy, estimated" value={economy(trip.rawLitres * model.car.fuelFactor, trip.km, s)} />
        {cost !== null && <Fact label="Fuel cost" value={money(cost, s)} note={trip.idleLitres ? `${money((cost * trip.idleLitres) / trip.rawLitres, s)} standing still` : undefined} />}
        <Fact label="Highest engine speed" value={`${number(trip.maxRpm)} rpm`} />
        <Fact label="Hottest coolant" value={trip.maxCoolant === null ? '–' : `${Math.round(trip.maxCoolant)} °C`} />
        {trip.bands && <Fact label="Hard braking" value={times(trip, 'brake')} />}
        {trip.bands && <Fact label="Hard acceleration" value={times(trip, 'accelerate')} />}
        {sprint !== undefined && <Fact label={s.distance === 'mi' ? '0 to 62 mph' : `0 to ${trip.to100 ? 100 : 60} km/h`} value={`about ${number(sprint, 1)} s`} />}
      </dl>
      {trip.bands && (
        <section>
          <h2>Where the time went</h2>
          <Shares rows={bandShares(trip.bands, s)} />
        </section>
      )}
      {samples && samples.length > 1 && <TripCharts samples={samples} trip={trip} settings={s} fuelFactor={model.car.fuelFactor} />}
      {samples === null && <p className="soft">This trip came from a backup, which holds totals but not the charts.</p>}
      <div className="actions">
        <button className="secondary" disabled={!samples?.length} onClick={exportCsv}>
          Export as CSV
        </button>
        <button className="secondary" onClick={() => setDeleting(true)}>
          Delete trip
        </button>
      </div>
      {deleting && (
        <Dialog title="Delete this trip?" onClose={() => setDeleting(false)}>
          <p>Its charts and totals are removed for good. The odometer keeps the distance.</p>
          <div className="actions">
            <button
              className="primary"
              onClick={() => {
                model.deleteTrip(trip.id);
                onBack();
              }}
            >
              Delete trip
            </button>
            <button className="secondary" onClick={() => setDeleting(false)}>
              Keep it
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
