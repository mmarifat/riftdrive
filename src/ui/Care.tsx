import { useState, type FormEvent } from 'react';
import type { Model } from '../model';
import { dueState, tankEconomies, type Due, type ServiceItem } from '../track/care';
import { useModel } from './context';
import { distance, distanceUnit, economy, fromShown, fullDate, isoDay, number, toShown } from './format';
import { Dialog } from './parts';

export function Care() {
  const model = useModel();
  const [servicing, setServicing] = useState<ServiceItem | null>(null);
  const [filling, setFilling] = useState(false);
  const [settingOdometer, setSettingOdometer] = useState(false);
  const { service, fills, history } = model.records;
  const s = model.settings;
  const odometer = model.odometer;
  const now = Date.now();

  const order = { due: 0, soon: 1, unknown: 2, ok: 3 };
  const hidden = service.filter((item) => item.hidden).length;
  const items = service
    .filter((item) => !item.hidden)
    .map((item) => ({ item, due: dueState(item, odometer ?? 0, now) }))
    .sort((a, b) => order[a.due.level] - order[b.due.level] || b.due.used - a.due.used);
  const tanks = tankEconomies(fills).reverse();

  return (
    <div className="page">
      <header className="odometer">
        <div>
          <h1>{odometer === null ? 'Odometer not set' : `${number(toShown(odometer, s))} ${distanceUnit(s)}`}</h1>
          <p className="soft">
            {odometer === null ? 'Enter it once so the app can work out what is due.' : 'Your trips are added to this as you drive.'}
          </p>
        </div>
        <button className={odometer === null ? 'primary' : 'secondary'} onClick={() => setSettingOdometer(true)}>
          {odometer === null ? 'Set odometer' : 'Correct it'}
        </button>
      </header>

      <section>
        <h2>Servicing</h2>
        <ul className="rows service">
          {items.map(({ item, due }) => (
            <li key={item.id}>
              <button onClick={() => setServicing(item)} data-level={due.level}>
                <span>{item.name}</span>
                <span className="due">{dueText(due, odometer !== null, model)}</span>
                {due.level !== 'unknown' && (
                  <span className="wear" aria-hidden="true">
                    <i style={{ width: `${due.used * 100}%` }} />
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
        {hidden > 0 && (
          <button className="quiet" onClick={() => model.update('service', service.map((item) => ({ ...item, hidden: false })))}>
            Show {hidden} hidden
          </button>
        )}
      </section>

      <section>
        <div className="section-head">
          <h2>Fuel</h2>
          <button className="secondary" onClick={() => setFilling(true)}>
            Add fill-up
          </button>
        </div>
        {tanks.length === 0 ? (
          <p className="soft">Fill the tank completely twice and the app works out your true economy, then corrects its live estimates to match.</p>
        ) : (
          <table className="log">
            <thead>
              <tr>
                <th>Filled</th>
                <th>Distance</th>
                <th>Fuel</th>
                <th>Economy</th>
              </tr>
            </thead>
            <tbody>
              {tanks.slice(0, 12).map((tank) => (
                <tr key={tank.to.id}>
                  <td>{fullDate(tank.to.at)}</td>
                  <td>{distance(tank.km, s, 0)}</td>
                  <td>{number(tank.litres, 1)} L</td>
                  <td>{economy(tank.litres, tank.km, s)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {history.length > 0 && (
        <section>
          <h2>Work done</h2>
          <table className="log">
            <tbody>
              {history.slice(0, 30).map((h) => (
                <tr key={h.id}>
                  <td>{fullDate(h.at)}</td>
                  <td>{h.name}</td>
                  <td>{distance(h.km, s, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {settingOdometer && <OdometerDialog model={model} onClose={() => setSettingOdometer(false)} />}
      {servicing && <ServiceDialog model={model} item={servicing} onClose={() => setServicing(null)} />}
      {filling && <FillDialog model={model} onClose={() => setFilling(false)} />}
    </div>
  );
}

export function dueText(due: Due, hasOdometer: boolean, model: Model): string {
  if (due.level === 'unknown') return 'Not recorded yet';
  const parts: string[] = [];
  if (due.kmLeft !== null && hasOdometer) {
    parts.push(due.kmLeft > 0 ? `${distance(due.kmLeft, model.settings, 0)} left` : `${distance(-due.kmLeft, model.settings, 0)} over`);
  }
  if (due.daysLeft !== null) {
    const months = Math.round(Math.abs(due.daysLeft) / 30.44);
    const amount = months >= 2 ? `${months} months` : `${Math.abs(due.daysLeft)} days`;
    parts.push(due.daysLeft > 0 ? `${amount} left` : `${amount} over`);
  }
  const prefix = due.level === 'due' ? 'Due: ' : due.level === 'soon' ? 'Soon: ' : '';
  return prefix + parts.join(', ');
}

/** Accepts "12,5" as well as "12.5". Null when it is not a sensible number. */
function parse(text: FormDataEntryValue | null): number | null {
  const value = Number(String(text ?? '').trim().replace(/\s/g, '').replace(',', '.'));
  return String(text ?? '').trim() !== '' && Number.isFinite(value) && value >= 0 ? value : null;
}
/** Odometers have no decimals, so there a comma can only separate thousands. */
const parseWhole = (text: FormDataEntryValue | null) => parse(String(text ?? '').replace(/[.,]/g, ''));

const dateOf = (text: FormDataEntryValue | null): number => {
  const at = new Date(`${String(text)}T12:00`).getTime();
  return Number.isFinite(at) ? Math.min(at, Date.now()) : Date.now();
};

function OdometerDialog({ model, onClose }: { model: Model; onClose: () => void }) {
  const s = model.settings;
  const [problem, setProblem] = useState('');
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = parseWhole(new FormData(event.currentTarget).get('km'));
    if (value === null) return setProblem('Enter the number shown on the dashboard.');
    model.setOdometer(fromShown(value, s));
    onClose();
  };
  return (
    <Dialog title="Set the odometer" onClose={onClose}>
      <form onSubmit={submit}>
        <label>
          Reading on the dashboard, {distanceUnit(s)}
          <input name="km" inputMode="numeric" autoComplete="off" defaultValue={model.odometer === null ? '' : Math.round(toShown(model.odometer, s))} />
        </label>
        {problem && <p className="problem">{problem}</p>}
        <button className="primary wide">Save odometer</button>
      </form>
    </Dialog>
  );
}

function ServiceDialog({ model, item, onClose }: { model: Model; item: ServiceItem; onClose: () => void }) {
  const s = model.settings;
  const [problem, setProblem] = useState('');
  const done = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const km = parseWhole(data.get('km'));
    if (km === null) return setProblem('Enter the odometer reading when it was done.');
    model.markServiced(item.id, fromShown(km, s), dateOf(data.get('date')));
    onClose();
  };
  const saveInterval = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const every = parseWhole(data.get('every'));
    const months = parseWhole(data.get('months'));
    if (!every && !months) return setProblem('Enter a distance, a number of months, or both.');
    model.update(
      'service',
      model.records.service.map((i) => (i.id === item.id ? { ...i, everyKm: every ? fromShown(every, s) : null, everyMonths: months || null } : i)),
    );
    onClose();
  };
  return (
    <Dialog title={item.name} onClose={onClose}>
      {item.note && <p>{item.note}</p>}
      {problem && <p className="problem">{problem}</p>}
      <form onSubmit={done}>
        <div className="fields">
          <label>
            Date done
            <input name="date" type="date" defaultValue={isoDay(Date.now())} max={isoDay(Date.now())} />
          </label>
          <label>
            Odometer, {distanceUnit(s)}
            <input name="km" inputMode="numeric" autoComplete="off" defaultValue={model.odometer === null ? '' : Math.round(toShown(model.odometer, s))} />
          </label>
        </div>
        <button className="primary wide">Mark as done</button>
      </form>
      <form onSubmit={saveInterval}>
        <h3>How often</h3>
        <p className="soft">A starting point. Your service book has the interval for your market.</p>
        <div className="fields">
          <label>
            Every, {distanceUnit(s)}
            <input name="every" inputMode="numeric" autoComplete="off" defaultValue={item.everyKm ? Math.round(toShown(item.everyKm, s) / 100) * 100 : ''} />
          </label>
          <label>
            Or every, months
            <input name="months" inputMode="numeric" autoComplete="off" defaultValue={item.everyMonths ?? ''} />
          </label>
        </div>
        <button className="secondary wide">Save interval</button>
      </form>
      <button
        type="button"
        className="quiet"
        onClick={() => {
          model.update('service', model.records.service.map((i) => (i.id === item.id ? { ...i, hidden: true } : i)));
          onClose();
        }}
      >
        My car does not have this
      </button>
    </Dialog>
  );
}

function FillDialog({ model, onClose }: { model: Model; onClose: () => void }) {
  const s = model.settings;
  const [problem, setProblem] = useState('');
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const litres = parse(data.get('litres'));
    const km = parseWhole(data.get('km'));
    if (!litres || litres > 200) return setProblem('Enter the litres shown on the pump.');
    if (km === null) return setProblem('Enter the odometer reading.');
    model.addFillUp({ id: `${Date.now()}`, at: Date.now(), km: fromShown(km, s), litres, cost: null, full: data.get('full') === 'on' });
    onClose();
  };
  return (
    <Dialog title="Add a fill-up" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="fields">
          <label>
            Litres
            <input name="litres" inputMode="decimal" autoComplete="off" />
          </label>
          <label>
            Odometer, {distanceUnit(s)}
            <input name="km" inputMode="numeric" autoComplete="off" defaultValue={model.odometer === null ? '' : Math.round(toShown(model.odometer, s))} />
          </label>
        </div>
        <label className="check">
          <input name="full" type="checkbox" defaultChecked />
          Filled to the top
        </label>
        {problem && <p className="problem">{problem}</p>}
        <button className="primary wide">Save fill-up</button>
      </form>
    </Dialog>
  );
}
