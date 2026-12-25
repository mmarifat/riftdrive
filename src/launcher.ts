import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { useSyncExternalStore } from 'react';

export interface InstalledApp {
  /** Android's own name for the app and the part of it that opens. */
  id: string;
  name: string;
  /** It came with the device. */
  isBuiltIn?: boolean;
}

export interface Music {
  playing: boolean;
  title?: string;
  artist?: string;
  /** The package that is playing. */
  owner?: string;
  /** It comes from a phone: the Bluetooth app plays it, or a phone is connected and nothing else says that it plays. */
  fromPhone?: boolean;
  image?: string;
}

interface HomeState {
  /** Android opens this app at start-up and on the Home button. */
  isHome: boolean;
  /** Switched on here, though Android may still be asking which home app to use. */
  isOffered: boolean;
  canSeeMusic: boolean;
  is24Hour: boolean;
}

/** See HomeScreenPlugin.java. */
export interface HomeScreenPlugin {
  state(): Promise<HomeState>;
  becomeHome(): Promise<HomeState | void>;
  chooseHome(): Promise<HomeState | void>;
  leaveHome(): Promise<void>;
  apps(): Promise<{ apps: InstalledApp[] }>;
  icon(options: { id: string }): Promise<{ image: string }>;
  open(options: { id: string }): Promise<void>;
  music(): Promise<void>;
  control(options: { action: MusicAction }): Promise<void>;
  askMusicAccess(): Promise<void>;
  /** What this device offers to find a song name. Names no phone and no song. */
  musicDetails(): Promise<{ text: string }>;
  addListener(event: 'home' | 'back' | 'resumed' | 'closing', listener: () => void): Promise<PluginListenerHandle>;
  addListener(event: 'music', listener: (music: Music) => void): Promise<PluginListenerHandle>;
}
export type MusicAction = 'toggle' | 'next' | 'previous';

/** As many as fit one row beside "All apps" on a small head unit. */
export const MOST_SHORTCUTS = 7;

export type Use = 'maps' | 'music' | 'phone' | 'radio';
type Test = (app: InstalledApp) => boolean;
const named = (pattern: RegExp): Test => (app) => pattern.test(app.name);
const known = (pattern: RegExp): Test => (app) => pattern.test(`${app.id} ${app.name}`);
const builtIn = (test: Test): Test => (app) => app.isBuiltIn === true && test(app);

/** What people reach for in a car, and how to tell such apps apart. The first test that finds one wins. */
const WANTED: Record<Use, Test[]> = {
  maps: [known(/com\.google\.android\.apps\.maps\//i), known(/com\.waze\//i), named(/\bmaps?$/i), known(/\bnavi(gation)?\b/i)],
  // The device's own player comes first. A streaming app is only the answer where there is no other.
  music: [named(/^((local|car|my|media) )?music( player)?$/i), builtIn(known(/(?<!bluetooth )\bmusic\b/i)), known(/^(?!.*(spotify|bluetooth)).*\bmusic\b/i), known(/spotify/i)],
  phone: [named(/^((bt|bluetooth) )?(phone|dialer)$/i), named(/^bluetooth( music)?$/i), known(/btphone|\.dialer\//i)],
  radio: [named(/^((fm|car) )?radio$/i), known(/\bradio\b/i), named(/^fm$/i)],
};

/** Shortcuts to begin with, until the owner picks their own. */
export function suggestShortcuts(apps: InstalledApp[]): Partial<Record<Use, string>> {
  const found: Partial<Record<Use, string>> = {};
  for (const [use, tests] of Object.entries(WANTED) as [Use, Test[]][]) {
    const free = apps.filter((app) => !Object.values(found).includes(app.id));
    for (const test of tests) {
      const app = free.find(test);
      if (!app) continue;
      found[use] = app.id;
      break;
    }
  }
  return found;
}

/** The owner's shortcuts that are still installed, or the suggested ones. */
export function shortcutsOf(chosen: string[] | null, apps: InstalledApp[]): InstalledApp[] {
  return (chosen ?? Object.values(suggestShortcuts(apps))).flatMap((id) => apps.find((a) => a.id === id) ?? []);
}

/** Music that a phone sends to the head unit. */
export const isBluetooth = (music: Music | null): boolean => /bluetooth/i.test(music?.owner ?? '');

/** The app that is playing, or else the one to open for music. */
export function musicApp(music: Music | null, apps: InstalledApp[]): InstalledApp | undefined {
  const playing = music?.owner && apps.find((a) => a.id.startsWith(`${music.owner}/`));
  // Android itself plays what a phone sends over Bluetooth, so opening the music app would stop it.
  if (!playing && (isBluetooth(music) || music?.fromPhone)) return apps.find(named(/^(bt|bluetooth)( (music|audio))?$/i));
  if (music?.playing && !music.owner) return undefined; // the same could happen to any sound without a name
  return playing || apps.find((a) => a.id === suggestShortcuts(apps).music);
}

/** Android's side of the home screen. On an iPhone, which does not allow other home screens, `state` stays null. */
export class Launcher {
  state: HomeState | null = null;
  apps: InstalledApp[] = [];
  music: Music | null = null;
  /** Music is on, or stopped so recently that its Play button is still wanted. */
  showsMusic = false;
  /** How long the music stays on screen after it stops, in ms. */
  linger = 60_000;
  private hiding: ReturnType<typeof setTimeout> | undefined;
  onHome: () => void = () => {};
  onBack: () => void = () => {};
  /** The app is in front again, or the device woke up with another app in front. */
  onResumed: () => void = () => {};
  /** Another copy of the app takes over and needs the adapter, which accepts one connection. */
  onClosing: () => void = () => {};
  /** Saves everything and lets go of the adapter before Android closes the app. */
  onLeave: () => Promise<void> = async () => {};
  /** The way back to the old home screen must open even if saving gets stuck. */
  patience = 3000;
  private readonly icons = new Map<string, Promise<string | null>>();
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(private readonly plugin: HomeScreenPlugin | null) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getVersion = (): number => this.version;
  private changed(): void {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  private stay(): void {
    clearTimeout(this.hiding);
    this.hiding = undefined;
  }

  async start(): Promise<void> {
    const { plugin } = this;
    if (!plugin) return;
    await plugin.addListener('music', (music) => {
      this.music = music;
      if (music.playing) {
        this.stay();
        this.showsMusic = true;
      } else if (this.showsMusic) {
        this.hiding ??= setTimeout(() => {
          this.stay();
          this.showsMusic = false;
          this.changed();
        }, this.linger);
      }
      this.changed();
    });
    await plugin.addListener('home', () => this.onHome());
    await plugin.addListener('back', () => this.onBack());
    await plugin.addListener('closing', () => this.onClosing());
    await plugin.addListener('resumed', () => {
      this.onResumed();
      void this.refresh();
    });
    await this.refresh();
  }

  /** Apps come and go and permissions change while another app is in front. */
  async refresh(): Promise<void> {
    const { plugin } = this;
    if (!plugin) return;
    try {
      this.state = await plugin.state();
      this.changed();
      if (!this.state.isHome) return;
      const { apps } = await plugin.apps();
      this.apps = apps.sort((a, b) => a.name.localeCompare(b.name));
      this.changed();
      await plugin.music();
    } catch {
      // An unusual Android build: the rest of the app works without a home screen.
    }
  }

  icon(id: string): Promise<string | null> {
    let icon = this.icons.get(id);
    if (!icon) {
      icon = this.plugin!.icon({ id }).then(({ image }) => image, () => null);
      this.icons.set(id, icon);
    }
    return icon;
  }

  open = (id: string): Promise<void> => this.plugin!.open({ id });
  control = (action: MusicAction): Promise<void> => this.plugin!.control({ action });
  askMusicAccess = (): Promise<void> => this.plugin!.askMusicAccess();
  musicDetails = async (): Promise<string> => (await this.plugin!.musicDetails()).text;

  async becomeHome(): Promise<void> {
    await this.plugin?.becomeHome();
    await this.refresh();
  }

  async chooseHome(): Promise<void> {
    await this.plugin?.chooseHome();
  }

  async leaveHome(): Promise<void> {
    await Promise.race([this.onLeave().catch(() => {}), new Promise((resolve) => setTimeout(resolve, this.patience))]);
    await this.plugin?.leaveHome();
    if (this.state) this.state = { ...this.state, isHome: false, isOffered: false };
    this.changed();
  }
}

export const launcher = new Launcher(Capacitor.getPlatform() === 'android' ? registerPlugin<HomeScreenPlugin>('HomeScreen') : null);

/** Re-renders the caller whenever Android's side changes. */
export function useLauncher(): Launcher {
  useSyncExternalStore(launcher.subscribe, launcher.getVersion);
  return launcher;
}
