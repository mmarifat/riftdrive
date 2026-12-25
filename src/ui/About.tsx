import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { version } from '../../package.json';
import type { Model } from '../model';
import { Badge } from './Badge';
import { Choice, Dialog, Icon, Setting } from './parts';

export type AboutPage = 'help' | 'safety' | 'privacy' | 'licences';
const PAGES: [AboutPage, string][] = [
  ['help', 'Help'],
  ['safety', 'Safety'],
  ['privacy', 'Privacy and your data'],
  ['licences', 'Open-source licences'],
];

/** The foot of Setup: what this app is, and the way to the pages about it. `isBack` when one of them was just closed. */
export function AboutList({ isBack, onOpen }: { isBack: boolean; onOpen: (page: AboutPage) => void }) {
  const list = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (isBack) list.current?.scrollIntoView();
  }, [isBack]);
  return (
    <section ref={list}>
      <h2>About RiftDrive</h2>
      <p className="soft">Version {version}. Live readings, fault codes, trips and service reminders from your car’s diagnostic socket.</p>
      <ul className="rows">
        {PAGES.map(([id, name]) => (
          <li key={id}>
            <button onClick={() => onOpen(id)}>
              {name}
              <Icon name="back" size={20} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function About({ model, page, onBack }: { model: Model; page: AboutPage; onBack: () => void }) {
  return (
    <div className="page about">
      <header className="detail-head">
        <button className="icon-button" onClick={onBack} aria-label="Back to Setup">
          <Icon name="back" />
        </button>
        <h1>{PAGES.find(([id]) => id === page)![1]}</h1>
      </header>
      {page === 'help' && <Help />}
      {page === 'safety' && <Safety />}
      {page === 'privacy' && <Privacy model={model} />}
      {page === 'licences' && <Licences />}
    </div>
  );
}

const Answer = ({ to, children }: { to: string; children: ReactNode }) => (
  <details>
    <summary>{to}</summary>
    {children}
  </details>
);

function Help() {
  return (
    <section>
      <Answer to="The app does not find the adapter">
        <p>Turn the ignition on, so the adapter has power. It accepts one connection at a time, so disconnect it on any other device first.</p>
        <p>On an iPhone, do not pair the adapter in Settings; the app finds it by itself. On Android, pair it in the Bluetooth settings first. The PIN is usually 1234.</p>
        <p>The app keeps looking for 10 minutes, or until you tap Stop looking. Meanwhile you can still open your trips, codes and services.</p>
      </Answer>
      <Answer to="Does the adapter drain the car battery?">
        <p>Its socket has power even when the car is locked. The adapter falls asleep once no app talks to it, so RiftDrive lets go of it 10 minutes after the ignition goes off, and on an iPhone as soon as you leave the app.</p>
        <p>It connects again when you open the app, tap the screen or the head unit wakes up. If you start the engine after sitting longer with the ignition off, tap the screen once, or the trip is not recorded.</p>
        <p>Unplug the adapter if you leave the car for more than a week or two.</p>
      </Answer>
      <Answer to="It connects, but there are no readings">
        <p>Switch the ignition on, or start the engine. If that does not help, unplug the adapter for ten seconds and connect again.</p>
      </Answer>
      <Answer to="The dashboard shows a warning, but no codes appear">
        <p>Open Health and tap Read codes with the ignition on. The app reads faults from the engine computer, which reports most gearbox faults too. Airbag, ABS and other systems need a scanner made for your car.</p>
      </Answer>
      <Answer to="Fuel figures are missing">
        <p>Few cars report their fuel use. For most petrol cars the app can estimate it, and many need the engine size, which you choose under Setup. For most diesels the readings do not allow an estimate, so enter your fill-ups under Care instead.</p>
      </Answer>
      <Answer to="Trips stop recording">
        <p>Keep the app on screen while you drive. On an iPhone, recording pauses when you open another app, and it may on Android.</p>
      </Answer>
      <Answer to="Clearing codes does not work">
        <p>Most cars only allow it with the ignition on and the engine off. The Health screen shows you the steps and waits up to five minutes.</p>
      </Answer>
      <Answer to="Something else is wrong">
        <p>Connect, let the problem happen, then choose Save connection log under Setup. The log holds every message between the app and the adapter, with the VIN hidden.</p>
      </Answer>
    </section>
  );
}

function Safety() {
  return (
    <section>
      <dl>
        <div>
          <dt>While you drive</dt>
          <dd>Set the app up while parked, and do not operate it on the move. Mount the phone or screen where it does not block your view.</dd>
        </div>
        <div>
          <dt>Speed</dt>
          <dd>The speed comes from the car’s computer and can differ from your speedometer. Go by the speedometer and the road signs. The speed warning is a reminder, and it does not know the limit of the road you are on.</dd>
        </div>
        <div>
          <dt>Faults</dt>
          <dd>A code names the circuit or system that reported a problem. It does not prove which part has failed. No codes does not mean the car is safe: brakes, tyres and steering have no codes here. If a red warning light comes on, stop where it is safe.</dd>
        </div>
        <div>
          <dt>Clearing codes</dt>
          <dd>Clearing does not repair anything, and it resets the car’s self-tests. Until you have driven enough for them to run again, the car can fail an emissions test.</dd>
        </div>
      </dl>
      <p className="soft">RiftDrive comes without any warranty. It is an independent project. Honda, Vgate and other names belong to their owners, who are not connected with it.</p>
    </section>
  );
}

function Privacy({ model }: { model: Model }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <section>
        <dl>
          <div>
            <dt>What is kept</dt>
            <dd>Your settings, and for each car its readings from trips, fault codes, checks, services and fill-ups. If the car shares its VIN, the app uses it to tell your cars apart.</dd>
          </div>
          <div>
            <dt>Where it is kept</dt>
            <dd>On this device. The app has no account, advertising or tracking, and it sends nothing over the internet. If you back up this device to iCloud or Google, that backup can include the app’s records.</dd>
          </div>
          <div>
            <dt>What the app may ask for</dt>
            <dd>Bluetooth, to reach the adapter. Android 11 and older also ask for location, because Bluetooth searches need it; the app does not use your location. On the Android home screen you can allow notification access, which it uses only to show what is playing.</dd>
          </div>
          <div>
            <dt>What leaves the device</dt>
            <dd>Only the backups, trips and logs you save or share yourself.</dd>
          </div>
        </dl>
      </section>
      <section>
        <h2>Delete everything</h2>
        <p className="soft">This removes every car, trip, code and setting from this device. Files you saved or shared yourself stay where they are. To keep a copy, first save a backup of each car under Setup. A backup leaves out the charts of each trip and your settings.</p>
        <button className="secondary" onClick={() => setAsking(true)}>
          Delete all data
        </button>
      </section>
      {asking && (
        <Dialog title="Delete all data?" onClose={() => setAsking(false)}>
          <p>
            {model.cars.length === 1 ? 'Your car' : `Your ${model.cars.length} cars`}, with all trips, codes, services and settings, will be removed from this device. This cannot be undone.
          </p>
          <div className="actions">
            <button className="primary" onClick={() => setAsking(false)}>
              Keep my data
            </button>
            <button className="secondary" onClick={() => void model.deleteEverything()}>
              Delete all data
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function Licences() {
  const [text, setText] = useState('');
  useEffect(() => {
    // Written by scripts/licences.mjs from the libraries that are really installed.
    void fetch('licences.txt').then((r) => (r.ok ? r.text() : Promise.reject(r.status))).then(setText, () => setText('The list could not be opened.'));
  }, []);
  return (
    <section>
      <p>The licences of RiftDrive and of the open-source libraries inside it.</p>
      <pre>{text}</pre>
    </section>
  );
}

/** Shown once, before anything has been saved. */
export function Welcome({ model }: { model: Model }) {
  const [distance, setDistance] = useState(model.settings.distance);
  return (
    <main className="welcome-page">
      <div>
        <header>
          <Badge face={model.settings.face} />
          <h1 className="wordmark">
            <b>Rift</b>Drive
          </h1>
        </header>
        <dl>
          <div>
            <dt>What you need</dt>
            <dd>A Bluetooth OBD2 adapter, such as the Vgate iCar Pro 2S, in the car’s diagnostic socket. The socket is usually below the dashboard on the driver’s side.</dd>
          </div>
          <div>
            <dt>On the road</dt>
            <dd>Set the app up while parked, and do not operate it while you drive. RiftDrive does not replace the car’s own instruments.</dd>
          </div>
          <div>
            <dt>Your data</dt>
            <dd>Trips, codes and settings stay on this device. There is no account and no tracking.</dd>
          </div>
        </dl>
        <Setting name="Show distances in">
          <Choice label="Distance" value={distance} options={[['mi', 'Miles'], ['km', 'Kilometres']]} onChange={setDistance} />
        </Setting>
        <button className="primary" onClick={() => model.finishWelcome(distance)}>
          Get started
        </button>
      </div>
    </main>
  );
}
