import { useEffect, useState } from 'react';
import { isBluetooth, MOST_SHORTCUTS, musicApp, shortcutsOf, suggestShortcuts, useLauncher, type InstalledApp, type Launcher, type MusicAction, type Use } from '../launcher';
import type { Model } from '../model';
import { BATTERY, PID_BY_KEY } from '../obd/pids';
import { useModel } from './context';
import { Item } from './Drive';
import { distanceUnit, duration, number, reading, speedUnit, toShown } from './format';
import { judge } from './judge';
import { Dialog, Figures, Icon } from './parts';
import type { Screen } from './screens';
import { Revs } from './Studio';

/** Changes with the minute. Looks every second, because a head unit sleeps and gets its time corrected by GPS. */
function useMinute(): Date {
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000));
  useEffect(() => {
    const timer = setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return new Date(minute * 60_000);
}

const time = (now: Date, is24Hour: boolean): string =>
  now.toLocaleTimeString([], { hour: is24Hour ? '2-digit' : 'numeric', minute: '2-digit', hour12: !is24Hour }).replace(/\s?[ap]\.?m\.?$/i, '');

/** The date, with the time beside it once the speed takes the clock's place. */
export function HomeTitle() {
  const model = useModel();
  const { state } = useLauncher();
  const now = useMinute();
  return (
    <h2 className="launch-title">
      {model.live('speed') !== undefined && <b>{time(now, state?.is24Hour ?? true)}</b>}
      <span>{now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })}</span>
    </h2>
  );
}

const USES: Record<Use, string> = { maps: 'Maps', music: 'Music', phone: 'Phone', radio: 'Radio' };

/** Android's home screen: the car, the music and the apps you use on the road. */
export function HomeScreen({ isListing, onListing, onScreen }: { isListing: boolean; onListing: (on: boolean) => void; onScreen: (screen: Screen) => void }) {
  const model = useModel();
  const launcher = useLauncher();
  const open = (app: InstalledApp) => launcher.open(app.id).catch((error: unknown) => model.report(error));
  const uses = Object.entries(suggestShortcuts(launcher.apps)) as [Use, string][];
  if (isListing) return <AllApps model={model} launcher={launcher} onOpen={open} onClose={() => onListing(false)} />;
  return (
    <div className="launch" data-music={launcher.showsMusic || undefined}>
      <Hero model={model} is24Hour={launcher.state?.is24Hour ?? true} onScreen={onScreen} />
      {launcher.showsMusic && <NowPlaying model={model} launcher={launcher} onOpen={open} />}
      <nav className="launch-apps" aria-label="Apps">
        {shortcutsOf(model.settings.shortcuts, launcher.apps).map((app) => (
          <AppButton key={app.id} app={app} use={uses.find(([, id]) => id === app.id)?.[0]} launcher={launcher} onClick={() => open(app)} />
        ))}
        <button className="app-button" onClick={() => onListing(true)}>
          <span className="app-icon">
            <Icon name="apps" size={34} />
          </span>
          <span>All apps</span>
        </button>
      </nav>
    </div>
  );
}

/** The clock, until there is a speed to show. */
function Hero({ model, is24Hour, onScreen }: { model: Model; is24Hour: boolean; onScreen: (screen: Screen) => void }) {
  const now = useMinute();
  const s = model.settings;
  const speed = model.live('speed');
  const codes = model.openCodes.length;
  if (speed === undefined) {
    return (
      <section className="launch-hero" aria-label="Time">
        <time>{time(now, is24Hour)}</time>
        {model.isLinked && codes > 0 && (
          <button className="secondary launch-codes" onClick={() => onScreen('codes')}>
            {codes === 1 ? '1 fault code to look at' : `${codes} fault codes to look at`}
          </button>
        )}
      </section>
    );
  }
  const trip = model.recorder.open?.trip;
  return (
    <section className="launch-hero" data-live aria-label="Your car now">
      <button className="launch-speed" data-fit onClick={() => onScreen('drive')} aria-label={`${Math.round(toShown(speed, s))} ${speedUnit(s)}. Open Drive`}>
        <strong>
          <Figures value={Math.round(toShown(speed, s))} />
        </strong>
        <span>{speedUnit(s)}</span>
      </button>
      <Revs model={model} />
      <div className="glance">
        {(['coolant', 'volts'] as const).map((key) => {
          const definition = key === 'volts' ? BATTERY : PID_BY_KEY.get(key)!;
          const value = model.live(key);
          const verdict = value === undefined ? null : judge(model, key, value);
          const shown = value === undefined ? null : reading(definition, value, s);
          return <Item key={key} name={definition.label} value={shown?.text ?? '–'} unit={shown?.unit} note={verdict?.word} bad={verdict?.bad} />;
        })}
        <Item name="This trip" value={trip ? number(toShown(trip.km, s), 1) : '–'} unit={trip ? distanceUnit(s) : undefined} note={trip ? duration((trip.endedAt - trip.startedAt) / 1000) : undefined} />
      </div>
    </section>
  );
}

function NowPlaying({ model, launcher, onOpen }: { model: Model; launcher: Launcher; onOpen: (app: InstalledApp) => void }) {
  const { music } = launcher;
  const app = musicApp(music, launcher.apps);
  const isKnown = Boolean(music?.title);
  const press = (action: MusicAction) => void launcher.control(action).catch((error: unknown) => model.report(error));
  const words = (
    <>
      <strong>{music?.title ?? (music?.playing ? 'Playing' : 'Paused')}</strong>
      <span>{music?.artist ?? (isBluetooth(music) || music?.fromPhone ? 'From your phone' : !isKnown && app ? `Open ${app.name}` : '')}</span>
    </>
  );
  return (
    <section className="launch-music" aria-label="Music">
      <button className="music-track" disabled={!app} onClick={() => app && onOpen(app)}>
        <span className="music-cover">{music?.image ? <img src={music.image} alt="" /> : <Icon name="music" size={44} />}</span>
        <span className="music-words">{words}</span>
      </button>
      <div className="music-buttons">
        <button aria-label="Previous track" onClick={() => press('previous')}>
          <Icon name="previous" size={32} />
        </button>
        <button className="music-toggle" aria-label={music?.playing ? 'Pause' : 'Play'} onClick={() => press('toggle')}>
          <Icon name={music?.playing ? 'pause' : 'play'} size={36} />
        </button>
        <button aria-label="Next track" onClick={() => press('next')}>
          <Icon name="next" size={32} />
        </button>
      </div>
      <SongNames model={model} launcher={launcher} />
      {launcher.state?.canSeeMusic && !isKnown && (isBluetooth(music) || music?.fromPhone) && <NoName launcher={launcher} />}
    </section>
  );
}

function NoName({ launcher }: { launcher: Launcher }) {
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState('Looking…');
  useEffect(() => {
    if (!open) return;
    const read = () => void launcher.musicDetails().then(setDetails, () => setDetails('No details.'));
    read();
    const timer = setInterval(read, 2000);
    return () => clearInterval(timer);
  }, [open, launcher]);
  return (
    <>
      <button className="quiet" onClick={() => setOpen(true)}>
        Why no song name?
      </button>
      {open && (
        <Dialog title="No song name yet" onClose={() => setOpen(false)}>
          <p>RiftDrive can only show the name if this head unit’s own Bluetooth app passes it on. So far it has not. There is nothing to set here.</p>
          <p>Let a song play and tap Next, because some head units only announce a new song. The name then appears by itself.</p>
          <button className="secondary" onClick={() => void launcher.control('next').catch(() => undefined)}>
            Next song
          </button>
          <p>Still no name? Photograph the lines below and add the photo to an issue on GitHub. They show what this head unit announces, and name neither your phone nor your music.</p>
          <pre className="details">{details}</pre>
        </Dialog>
      )}
    </>
  );
}

/** Asks for the access Android wants before it says what is playing. */
export function SongNames({ model, launcher }: { model: Model; launcher: Launcher }) {
  const [asking, setAsking] = useState(false);
  if (launcher.state?.canSeeMusic !== false) return null;
  return (
    <>
      <button className="quiet" onClick={() => setAsking(true)}>
        Show song names
      </button>
      {asking && (
        <Dialog title="Show song names" onClose={() => setAsking(false)}>
          <p>Android only lets an app see what is playing if you give it notification access. RiftDrive uses it for the song, artist and cover. It does not read your notifications. Music from a phone shows its name only if this head unit passes it on.</p>
          <p>On the next page, find RiftDrive and switch it on. Then press Home.</p>
          <p className="soft">If Android calls it a restricted setting, open Android’s Settings, then Apps, then RiftDrive, and allow restricted settings from the menu in the corner.</p>
          <div className="actions">
            <button
              className="primary"
              onClick={() => {
                setAsking(false);
                void launcher.askMusicAccess().catch((error: unknown) => model.report(error));
              }}
            >
              Open the settings page
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function AllApps({ model, launcher, onOpen, onClose }: { model: Model; launcher: Launcher; onOpen: (app: InstalledApp) => void; onClose: () => void }) {
  const [isPicking, setPicking] = useState(false);
  const chosen = shortcutsOf(model.settings.shortcuts, launcher.apps).map((app) => app.id);
  const pick = (id: string) => {
    if (chosen.includes(id)) model.change({ shortcuts: chosen.filter((c) => c !== id) });
    else if (chosen.length < MOST_SHORTCUTS) model.change({ shortcuts: [...chosen, id] });
    else model.say(`${MOST_SHORTCUTS} shortcuts fit. Take one away first.`);
  };
  return (
    <div className="page launch-all">
      <header className="detail-head">
        <button className="icon-button" onClick={onClose} aria-label="Back to the home screen">
          <Icon name="back" />
        </button>
        <h1>{isPicking ? 'Choose shortcuts' : 'All apps'}</h1>
        <button className="icon-button" onClick={() => setPicking(!isPicking)} aria-label={isPicking ? 'Done' : 'Choose shortcuts'} title={isPicking ? 'Done' : 'Choose shortcuts'}>
          <Icon name={isPicking ? 'check' : 'edit'} />
        </button>
      </header>
      {isPicking && <p className="soft">Tap up to {MOST_SHORTCUTS} apps. They appear on the home screen in the order you tap them.</p>}
      <div className="app-grid">
        {launcher.apps.map((app) => (
          <AppButton
            key={app.id}
            app={app}
            launcher={launcher}
            place={isPicking ? chosen.indexOf(app.id) + 1 : undefined}
            onClick={() => (isPicking ? pick(app.id) : onOpen(app))}
          />
        ))}
      </div>
    </div>
  );
}

/** `use` draws one of our own icons, since head units come with icons of every style. `place` is the app's position among the shortcuts, 0 when it is not one. */
function AppButton({ app, use, launcher, place, onClick }: { app: InstalledApp; use?: Use; launcher: Launcher; place?: number; onClick: () => void }) {
  const [icon, setIcon] = useState<string | null>(null);
  useEffect(() => {
    let isHere = true;
    void launcher.icon(app.id).then((image) => isHere && setIcon(image));
    return () => {
      isHere = false;
    };
  }, [app.id, launcher]);
  return (
    <button className="app-button" aria-pressed={place === undefined ? undefined : place > 0} onClick={onClick}>
      <span className="app-icon" data-use={use}>
        {use ? <Icon name={use} size={34} /> : icon ? <img src={icon} alt="" /> : <b aria-hidden="true">{app.name.slice(0, 1)}</b>}
        {place ? <i>{place}</i> : null}
      </span>
      <span>{use ? USES[use] : app.name}</span>
    </button>
  );
}
