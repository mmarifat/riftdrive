import { Capacitor } from '@capacitor/core';
import { useRef, useState, type FormEvent } from 'react';
import type { Model } from '../model';
import { messageOf } from '../obd/elm';
import { saveFile } from '../store/files';
import { hasName } from '../track/cars';
import { useLauncher } from '../launcher';
import { About, AboutList, type AboutPage } from './About';
import { CarProfile } from './CarProfile';
import { ColourPicker } from './ColourPicker';
import { useModel } from './context';
import { isoDay, number } from './format';
import { SongNames } from './HomeScreen';
import { Choice, Setting } from './parts';
import { Fact } from './Trips';
import { Windscreen } from './Windscreen';

export function Setup({ onConnect }: { onConnect: () => void }) {
  const model = useModel();
  const s = model.settings;
  const session = model.session;
  const [page, setPage] = useState<AboutPage | null>(null);
  const [isBack, setBack] = useState(false);
  const [isReflecting, setReflecting] = useState(false);
  if (page) return <About model={model} page={page} onBack={() => (setPage(null), setBack(true))} />;
  return (
    <div className="page">
      <CarProfile model={model} />
      <section>
        <div className="section-head">
          <h2>Adapter</h2>
          <button className="secondary" onClick={onConnect}>
            {s.device ? 'Change adapter' : 'Choose adapter'}
          </button>
        </div>
        <dl className="facts">
          <Fact label="Saved adapter" value={s.device?.name ?? 'None yet'} />
          <Fact label="Chip" value={session?.adapter || '–'} />
          <Fact label="Car speaks" value={session?.protocol || '–'} />
          <Fact label="Readings a second" value={session?.state === 'live' ? number(session.repliesPerSecond, 1) : '–'} />
        </dl>
        {s.device && !session && (
          <button className="primary" onClick={() => model.connect(s.device!)}>
            Connect to {s.device.name}
          </button>
        )}
        <label className="check">
          <input type="checkbox" checked={s.autoConnect} onChange={(e) => model.change({ autoConnect: e.target.checked })} />
          Connect when the app opens
        </label>
      </section>

      <HomeSetup model={model} />
      <ColourPicker model={model} />
      <section>
        <h2>Bars on the screen</h2>
        {Capacitor.getPlatform() === 'android' && (
          <>
            <Setting name="Android’s bar at the top">
              <Choice label="Android’s bar at the top" value={s.hidesHeader ? 'hide' : 'keep'} options={[['keep', 'Keep it'], ['hide', 'Hide it']]} onChange={(choice) => model.change({ hidesHeader: choice === 'hide' })} />
            </Setting>
            <p className="soft">Swipe down from the top edge to see a hidden one for a moment.</p>
          </>
        )}
        <Setting name="Sidebar while driving">
          <Choice label="Sidebar while driving" value={s.hidesSidebar ? 'hide' : 'keep'} options={[['keep', 'Keep it'], ['hide', 'Hide it']]} onChange={(choice) => model.change({ hidesSidebar: choice === 'hide' })} />
        </Setting>
        <p className="soft">This is for a screen on its side, on Drive, once the car is connected. A hidden sidebar opens with the menu button at the top left.</p>
      </section>
      {/* A head unit is fixed in the dashboard and cannot lie under the glass. */}
      {Capacitor.getPlatform() !== 'android' && (
        <section>
          <h2>Speed in the windscreen</h2>
          <p className="soft">Shows only the speed, mirrored. At night, lay the phone flat under the windscreen and read the reflection in the glass.</p>
          <button className="secondary" onClick={() => setReflecting(true)}>
            Show it mirrored
          </button>
          {isReflecting && <Windscreen model={model} onClose={() => setReflecting(false)} />}
        </section>
      )}

      <section>
        <h2>Units and sound</h2>
        <Setting name="Distance">
          <Choice label="Distance" value={s.distance} options={[['km', 'Kilometres'], ['mi', 'Miles']]} onChange={(distance) => model.change({ distance })} />
        </Setting>
        <Setting name="Economy">
          <Choice label="Economy" value={s.economy} options={[['l100', 'L/100 km'], ['kmpl', 'km/L'], ['mpg', 'mpg (UK)']]} onChange={(economy) => model.change({ economy })} />
        </Setting>
        <div className="fields">
          <label>
            Fuel price for one litre
            <input
              inputMode="decimal"
              autoComplete="off"
              defaultValue={s.fuelPrice ?? ''}
              onChange={(e) => {
                const price = Number(e.target.value.trim().replace(',', '.'));
                model.change({ fuelPrice: price > 0 ? price : null });
              }}
            />
          </label>
          <label>
            Currency
            <input autoComplete="off" maxLength={4} defaultValue={s.currency} onChange={(e) => model.change({ currency: e.target.value.trim() })} />
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={s.sound} onChange={(e) => model.change({ sound: e.target.checked })} />
          Sound for warnings
        </label>
      </section>

      <Backup model={model} />
      <Console model={model} />
      <AboutList isBack={isBack} onOpen={setPage} />
    </div>
  );
}

/** Android only: open RiftDrive at start-up and on the Home button. */
function HomeSetup({ model }: { model: Model }) {
  const launcher = useLauncher();
  const { state } = launcher;
  if (!state) return null;
  const run = (action: Promise<void>) => void action.catch((error: unknown) => model.report(error));
  return (
    <section>
      <h2>Home screen</h2>
      {state.isHome ? (
        <>
          <p className="soft">RiftDrive opens when this device starts and when you press Home.</p>
          <div className="actions">
            <button className="secondary" onClick={() => run(launcher.leaveHome())}>
              Use the old home screen again
            </button>
            <SongNames model={model} launcher={launcher} />
          </div>
        </>
      ) : (
        <>
          <p className="soft">RiftDrive can be this device’s home screen, with the time or your speed, your apps and, while it plays, the music. It then opens when the device starts and when you press Home. The old home screen stays installed, and you can go back to it here.</p>
          {state.isOffered && (
            <p className="problem" role="status">
              Android still uses another home screen. Open the home app settings and pick RiftDrive, or press Home, choose RiftDrive and then Always.
            </p>
          )}
          <div className="actions">
            <button className="secondary" onClick={() => run(state.isOffered ? launcher.chooseHome() : launcher.becomeHome())}>
              {state.isOffered ? 'Open home app settings' : 'Use RiftDrive as the home screen'}
            </button>
            {state.isOffered && (
              <button className="quiet" onClick={() => run(launcher.leaveHome())}>
                Cancel
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Backup({ model }: { model: Model }) {
  const input = useRef<HTMLInputElement>(null);
  const save = () =>
    saveFile(`riftdrive-backup-${isoDay(Date.now())}.json`, model.backup(), 'application/json').then(
      (where) => model.say(where),
      (error: unknown) => model.report(error),
    );
  const load = async (file: File | undefined) => {
    if (!file) return;
    try {
      model.say(await model.restore(await file.text()));
    } catch (error) {
      model.report(error);
    }
  };
  return (
    <section>
      <h2>Phone and head unit</h2>
      <p className="soft">
        Each keeps its own records. Save a backup of {hasName(model.car) ? model.car.name : 'this car'} on one and add it on the other to bring them into step. It adds what is missing and deletes nothing. The charts of each trip and your settings are not part of it.
      </p>
      <div className="actions">
        <button className="secondary" onClick={() => void save()}>
          Save backup
        </button>
        <button className="secondary" onClick={() => input.current?.click()}>
          Add a backup
        </button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            void load(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
    </section>
  );
}

function Console({ model }: { model: Model }) {
  const session = model.session;
  const [reply, setReply] = useState('');
  const send = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const command = String(new FormData(event.currentTarget).get('command') ?? '').trim();
    if (!command || !session) return;
    try {
      setReply(await session.sendRaw(command));
    } catch (error) {
      setReply(messageOf(error));
    }
  };
  const saveLog = () => {
    const lines = (session?.log ?? []).map((l) => `${new Date(l.at).toISOString()} ${l.direction} ${l.text}`);
    saveFile(`riftdrive-log-${isoDay(Date.now())}.txt`, lines.join('\n'), 'text/plain').then(
      (where) => model.say(where),
      (error: unknown) => model.report(error),
    );
  };
  return (
    <section>
      <h2>If something does not work</h2>
      <p className="soft">The log holds every message between the app and the adapter. The car’s VIN is hidden in it.</p>
      <button className="secondary" disabled={!session?.log.length} onClick={saveLog}>
        Save connection log
      </button>
      <details>
        <summary>Send a command yourself</summary>
        <form className="console" onSubmit={(e) => void send(e)}>
          <label>
            Read-only commands, such as ATRV or 0105
            <input name="command" autoCapitalize="characters" autoCorrect="off" spellCheck={false} disabled={session?.state !== 'live'} />
          </label>
          <button className="secondary" disabled={session?.state !== 'live'}>
            Send
          </button>
        </form>
        {reply && <pre>{reply}</pre>}
      </details>
    </section>
  );
}
