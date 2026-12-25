import { useState, type ChangeEvent, type FormEvent } from 'react';
import type { Model } from '../model';
import { hasName, readTypedVin, revCounter, type Car, type Fuel, type Gearbox } from '../track/cars';
import { number } from './format';
import { Choice, Dialog, Setting } from './parts';
import { Fact } from './Trips';

const GEARBOX: Record<Gearbox, string> = { manual: 'Manual', auto: 'Automatic', cvt: 'CVT' };
const FUEL: Record<Fuel, string> = { petrol: 'Petrol', diesel: 'Diesel' };

/** 8000 as 8 and 6200 as 6.2, the way a rev counter is written. */
const thousands = (rpm: number): string => number(rpm / 1000, rpm % 1000 ? 1 : 0);

/** The car the app is showing, and the others it knows. */
export function CarProfile({ model }: { model: Model }) {
  const [editing, setEditing] = useState(false);
  const { car } = model;
  const others = model.cars.filter((c) => c.id !== car.id).sort((a, b) => b.lastUsed - a.lastUsed);
  // A car that sent its VIN has settled the question itself.
  const canSwitch = !model.isLinked || (model.session?.state === 'live' && !car.vin);
  const asked = car.signature !== null;
  return (
    <section>
      <div className="section-head">
        <h1>{car.name}</h1>
        <button className={asked && !hasName(car) ? 'primary' : 'secondary'} onClick={() => setEditing(true)}>
          {hasName(car) ? 'Edit car' : 'Name this car'}
        </button>
      </div>
      {car.vin ? (
        <p className="soft">VIN {car.vin}</p>
      ) : (
        <p className="soft">
          {asked
            ? 'This car does not share its identity number, so it cannot name itself. The app still recognises it by the readings it offers.'
            : 'Connect and the app asks the car who it is. Most cars from about 2008 on answer; older ones may not.'}
        </p>
      )}
      <dl className="facts">
        <Fact label="Engine" value={[car.engineLitres && `${number(car.engineLitres, 1)} L`, car.fuel && FUEL[car.fuel].toLowerCase()].filter(Boolean).join(' ') || 'Not set'} />
        <Fact label="Gearbox" value={car.gearbox ? GEARBOX[car.gearbox] : 'Not set'} />
        <Fact label="Rev counter" value={`0 to ${thousands(revCounter(car).top)}, red from ${thousands(revCounter(car).red)}`} />
        <Fact label="Fuel estimate" value={car.fuelFactor === 1 ? 'Not calibrated' : `Adjusted × ${number(car.fuelFactor, 2)}`} />
      </dl>
      {others.length > 0 && (
        <>
          <h3>Other cars</h3>
          <ul className="rows">
            {others.map((other) => (
              <li key={other.id}>
                <button disabled={!canSwitch} onClick={() => void model.selectCar(other.id)}>
                  <span>{other.name}</span>
                  <span className="soft">{other.vin ? `VIN ending ${other.vin.slice(-6)}` : 'No VIN'}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="soft">
            {canSwitch
              ? model.isLinked
                ? 'If the app picked the wrong car, choose the right one and it will remember.'
                : 'Each car keeps its own trips, codes and servicing. The app switches by itself when you connect.'
              : 'The app switches by itself when you connect another car.'}
          </p>
        </>
      )}
      {editing && <EditCar model={model} car={car} onClose={() => setEditing(false)} />}
    </section>
  );
}

function EditCar({ model, car, onClose }: { model: Model; car: Car; onClose: () => void }) {
  const [fuel, setFuel] = useState<Fuel>(car.fuel ?? 'petrol');
  const [gearbox, setGearbox] = useState<Gearbox | ''>(car.gearbox ?? '');
  const revs = revCounter(car);
  const [problem, setProblem] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [found, setFound] = useState('');
  const [foundLitres, setFoundLitres] = useState<number | null>(null);

  const fill = ({ currentTarget: { value, form } }: ChangeEvent<HTMLInputElement>) => {
    const facts = readTypedVin(value);
    const put = (field: string, text: string) => ((form!.elements.namedItem(field) as HTMLInputElement).value = text);
    if (facts?.name) put('name', facts.name);
    if (facts?.litres) put('litres', number(facts.litres, 1));
    setFoundLitres(facts?.litres ?? null);
    const all = [facts?.name, facts?.litres && `${number(facts.litres, 1)} L`].filter(Boolean).join(', ');
    setFound(!facts ? '' : all ? `Filled in: ${all}. Check it before you save.` : 'This VIN does not say which model it is. Enter the details below.');
  };

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name') ?? '').trim();
    const typed = String(data.get('litres') ?? '').trim().replace(',', '.');
    let litres = typed ? Number(typed) : null;
    if (litres !== null && litres >= 300) litres /= 1000; // typed in cc
    if (!name) return setProblem('Enter a name for the car.');
    if (litres !== null && !(litres >= 0.3 && litres <= 10)) return setProblem('Enter the engine size in litres, such as 1.4.');
    const [revsTop, revsRed] = ['revsTop', 'revsRed'].map((field) => {
      const typed = Number(String(data.get(field) ?? '').trim().replace(',', '.'));
      return typed >= 100 ? typed : Math.round(typed * 1000); // 6.2 or 6200
    }) as [number, number];
    if (!(revsTop >= 3000 && revsTop <= 12000)) return setProblem('Enter the last number on the rev counter, such as 8.');
    if (!(revsRed >= 2000 && revsRed <= revsTop)) return setProblem('The red has to begin before the rev counter ends, such as at 6.2.');
    const isUsual = revsTop === revs.top && revsRed === revs.red;
    // The field shows one decimal, so leave a more exact size alone unless it was changed.
    const exact = [foundLitres, car.engineLitres].find((size) => size !== null && litres !== null && Math.abs(size - litres) < 0.05);
    const engineLitres = exact ?? litres;
    const isSameEngine = engineLitres === car.engineLitres && fuel === (car.fuel ?? 'petrol');
    model.changeCar({
      name,
      named: car.named || name !== car.name,
      engineLitres,
      fuel,
      gearbox: gearbox || null,
      ...(!isUsual && { revsTop, revsRed }),
      fuelFactor: isSameEngine ? car.fuelFactor : 1,
    });
    onClose();
  };

  if (deleting) {
    return (
      <Dialog title={`Delete ${car.name}?`} onClose={onClose}>
        <p>Its trips, fault codes, servicing and fill-ups are removed from this device. This cannot be undone.</p>
        <div className="actions">
          <button className="primary" onClick={() => void model.deleteCar().then(onClose)}>
            Delete car
          </button>
          <button className="secondary" onClick={onClose}>
            Keep it
          </button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title={hasName(car) ? 'Edit car' : 'Name this car'} onClose={onClose}>
      <form onSubmit={save}>
        {!car.vin && (
          <>
            <label>
              VIN, to fill in the rest
              <input autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={24} placeholder="17 letters and digits" onChange={fill} />
            </label>
            <p className="soft" role="status">{found || 'It is on your registration document. RiftDrive reads it on this device, sends it nowhere and does not keep it.'}</p>
          </>
        )}
        <div className="fields">
          <label>
            Name
            <input name="name" autoComplete="off" maxLength={40} defaultValue={hasName(car) ? car.name : ''} placeholder="Year, make and model" />
          </label>
          <label>
            Engine size, litres
            <input name="litres" inputMode="decimal" autoComplete="off" defaultValue={car.engineLitres ? number(car.engineLitres, 1) : ''} />
          </label>
        </div>
        <p className="soft">The engine size is on your registration document. It is used to estimate fuel.</p>
        <div className="fields">
          <label>
            Rev counter ends at
            <input name="revsTop" inputMode="decimal" autoComplete="off" defaultValue={thousands(revs.top)} />
          </label>
          <label>
            Its red begins at
            <input name="revsRed" inputMode="decimal" autoComplete="off" defaultValue={thousands(revs.red)} />
          </label>
        </div>
        <p className="soft">As on your dashboard, in thousands. No car sends these, so RiftDrive starts with usual values.</p>
        <Setting name="Fuel">
          <Choice<Fuel> label="Fuel" value={fuel} options={[['petrol', 'Petrol'], ['diesel', 'Diesel']]} onChange={setFuel} />
        </Setting>
        <Setting name="Gearbox">
          <Choice<Gearbox | ''> label="Gearbox" value={gearbox} options={[['manual', 'Manual'], ['auto', 'Automatic'], ['cvt', 'CVT']]} onChange={setGearbox} />
        </Setting>
        {problem && <p className="problem">{problem}</p>}
        <button className="primary wide">Save car</button>
      </form>
      {!model.isLinked && (
        <button type="button" className="quiet" onClick={() => setDeleting(true)}>
          Delete this car
        </button>
      )}
    </Dialog>
  );
}
