import { SystemBars, SystemBarsStyle } from '@capacitor/core';
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { useLauncher } from '../launcher';
import type { Model, Settings } from '../model';
import { hasName } from '../track/cars';
import { Welcome } from './About';
import { Care } from './Care';
import { Codes } from './Codes';
import { Connect } from './Connect';
import { Backdrop } from './Backdrop';
import { useModel } from './context';
import { Drive, ViewSwitch, type View } from './Drive';
import { speedUnit, toShown } from './format';
import { paintHeader } from './header';
import { HomeScreen, HomeTitle } from './HomeScreen';
import { Dialog, Icon } from './parts';
import { entriesFor, isAboutCar, SCREENS, type Screen } from './screens';
import { Setup } from './Setup';
import { themeFor, useScheme } from './themes';
import { Trips } from './Trips';

export function App() {
  const model = useModel();
  const launcher = useLauncher();
  const isHome = launcher.state?.isHome ?? false;
  const [chosen, setScreen] = useState<Screen | null>(null);
  const screen = chosen === 'home' && !isHome ? 'drive' : (chosen ?? (isHome ? 'home' : 'drive'));
  /** The owner looks at the car's records without the adapter. */
  const [isCarOpen, setCarOpen] = useState(false);
  const [isListing, setListing] = useState(false);
  const [view, setView] = useState<View>('drive');
  const [choosing, setChoosing] = useState(false);
  const [menu, setMenu] = useState(false);
  useTheme(model.settings, model.isSpeeding && (screen === 'drive' || screen === 'home'));
  useEffect(() => {
    const goHome = () => {
      closeDialogs();
      setScreen('home');
      setCarOpen(false);
      setMenu(false);
      setListing(false);
    };
    launcher.onHome = goHome;
    launcher.onBack = () => {
      if (!closeDialogs()) goHome();
    };
  }, [launcher]);
  const { isLinked } = model;
  // Nothing is left to see on Drive once the adapter is gone for good.
  useEffect(() => {
    if (isLinked || !isHome || screen !== 'drive') return;
    setScreen('home');
    setCarOpen(false);
  }, [isLinked, isHome]);

  if (model.failure) throw model.failure;
  if (!model.ready) return null;
  if (model.isNew) return <Welcome model={model} />;
  const openConnect = () => setChoosing(true);
  const codeCount = model.openCodes.length;
  const isDriving = screen === 'drive' && isLinked;
  // On its side, the screen can give the sidebar's room to the car. A button brings it back.
  const isAway = isDriving && model.settings.hidesSidebar;
  const badge = codeCount > 0 && (
    <b className="badge" aria-label={`${codeCount} to deal with`}>
      {codeCount}
    </b>
  );
  const go = (to: Screen) => {
    setScreen(to);
    if (to !== 'setup') setCarOpen(isAboutCar(to));
    setMenu(false);
    setListing(false);
  };

  return (
    <div className="shell" data-screen={screen} data-over={model.isSpeeding || undefined} data-start={(screen === 'drive' && !isLinked) || undefined} data-driving={isDriving || undefined} data-away={isAway || undefined} data-menu={menu || undefined}>
      <Backdrop />
      <nav className="nav" aria-label="Screens">
        {entriesFor({ isHome, isLinked, isCarOpen }).map(({ id, label, icon }) => (
          <button key={id} className="nav-item" aria-current={screen === id ? 'page' : undefined} title={label} onClick={() => go(id)}>
            <Icon name={icon ?? id} size={28} />
            <span>{label}</span>
            {id === 'codes' && badge}
          </button>
        ))}
      </nav>
      {isAway && menu && <button className="menu-away" aria-label="Close the menu" onClick={() => setMenu(false)} />}
      <main className="main">
        <TopBar model={model} tight={screen === 'drive'} isPlain={screen === 'home' && !isLinked} onConnect={openConnect}>
          {isAway && (
            <button className="icon-button menu-button" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(true)}>
              <Icon name="menu" />
              {badge}
            </button>
          )}
          {screen === 'home' ? <HomeTitle /> : isDriving ? <ViewSwitch view={view} onChange={setView} /> : <h2>{screen === 'drive' ? '' : SCREENS.find(({ id }) => id === screen)!.label}</h2>}
        </TopBar>
        {model.alerts.map((alert) => (
          <div key={alert.id} className={`alert ${alert.level}`} role="alert">
            <Icon name="warning" size={30} />
            <div>
              <strong>{alert.title}</strong>
              <p>{alert.action}</p>
            </div>
            <button className="icon-button" aria-label={`Hide: ${alert.title}`} onClick={() => model.hideAlert(alert.id)}>
              <Icon name="close" />
            </button>
          </div>
        ))}
        <div key={screen} className={`screen screen-${screen}`}>
          {screen === 'home' && <HomeScreen isListing={isListing} onListing={setListing} onScreen={go} />}
          {screen === 'drive' && <Drive view={view} onConnect={openConnect} onScreen={go} />}
          {screen === 'codes' && <Codes onConnect={openConnect} />}
          {screen === 'trips' && <Trips onSetup={() => go('setup')} />}
          {screen === 'care' && <Care />}
          {screen === 'setup' && <Setup onConnect={openConnect} />}
        </div>
      </main>
      {choosing && <Connect onClose={() => setChoosing(false)} />}
      <div className="toast-area" role="status">
        {model.message && <p className="toast">{model.message}</p>}
      </div>
    </div>
  );
}

/** Closes what is open the way its own Close button would. True if there was anything. */
function closeDialogs(): boolean {
  const open = [...document.querySelectorAll('dialog[open]')];
  for (const dialog of open) dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
  return open.length > 0;
}

/** One slim row on every screen: where you are, whether the car is connected, and light or dark. */
function TopBar({ model, tight, isPlain, onConnect, children }: { model: Model; tight: boolean; isPlain: boolean; onConnect: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { session, settings } = model;
  const state = session?.state ?? 'off';
  const name = settings.device?.name ?? 'your adapter';
  const car = hasName(model.car) ? model.car.name : 'your car';
  const [word, text] = {
    off: ['Connect', ''],
    connecting: ['Connecting', `Connecting to ${name}.`],
    waiting: ['Ignition off', 'The adapter is ready and waits for the ignition.'],
    live: ['Live', `Connected to ${car}.`],
    retrying: ['Reconnecting', `${session?.problem ? `${session.problem} ` : ''}Trying again by itself.`],
  }[state] as [string, string];
  const isSearching = session !== null && !model.isLinked;
  const label = model.isResting ? 'Resting' : isSearching ? 'Looking' : word;
  return (
    <header className="top-bar" data-tight={tight || undefined}>
      <div className="top-title">{children}</div>
      {model.isSpeeding && settings.speedLimit !== null ? (
        <span className="link-chip" data-over role="alert">
          <i aria-hidden="true" />
          <span>
            Over {Math.round(toShown(settings.speedLimit, settings))} {speedUnit(settings)}
          </span>
        </span>
      ) : isPlain || (!model.isLinked && tight) ? null : (
        <button className="link-chip" data-state={model.isResting ? 'resting' : state} onClick={session ? () => setOpen(true) : model.isResting ? () => model.wake() : onConnect} aria-label={label}>
          <i aria-hidden="true" />
          <span>{label}</span>
        </button>
      )}
      <SchemeButton model={model} />
      {open && session && (
        <Dialog title={isSearching ? 'Looking for the adapter' : word} onClose={() => setOpen(false)}>
          <p>{isSearching ? `${session.problem || `Looking for ${name}.`} The app keeps trying by itself.` : text}</p>
          <div className="actions">
            <button
              className="secondary"
              onClick={() => {
                setOpen(false);
                void model.disconnect();
              }}
            >
              {isSearching ? 'Stop looking' : state === 'live' || state === 'waiting' ? 'Disconnect' : 'Stop trying'}
            </button>
          </div>
        </Dialog>
      )}
    </header>
  );
}

/** Hands the chosen colours to the stylesheet and to the device's own status bar. */
function useTheme(settings: Settings, isOver: boolean): void {
  const scheme = useScheme(settings.theme);
  const { colours } = themeFor(scheme, settings);
  useLayoutEffect(() => {
    const { style } = document.documentElement;
    for (const [name, value] of Object.entries(colours)) style.setProperty(`--${name}`, value);
    document.documentElement.dataset.scheme = scheme;
    style.colorScheme = scheme === 'day' ? 'light' : 'dark';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colours.ground);
    SystemBars.setStyle({ style: scheme === 'day' ? SystemBarsStyle.Light : SystemBarsStyle.Dark }).catch(() => {});
  }, [scheme, colours]);
  useLayoutEffect(() => paintHeader(isOver ? colours.over : colours.ground, scheme === 'day', settings.hidesHeader), [scheme, colours, isOver, settings.hidesHeader]);
}

/** One tap between light and dark, for tunnels and low sun. */
function SchemeButton({ model }: { model: Model }) {
  const next = useScheme(model.settings.theme) === 'day' ? 'night' : 'day';
  return (
    <button className="icon-button" onClick={() => model.change({ theme: next })} aria-label={next === 'day' ? 'Switch to light colours' : 'Switch to dark colours'}>
      <Icon name={next === 'day' ? 'sun' : 'moon'} />
    </button>
  );
}
