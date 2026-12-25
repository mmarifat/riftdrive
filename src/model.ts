import { FIRST_FACE, type Face } from './ui/face';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { Capacitor } from '@capacitor/core';
import { messageOf, ObdError, type Transport } from './obd/elm';
import type { ConverterVerdict, StartVolts, TestResult } from './obd/checks';
import { fuelRate } from './obd/fuel';
import { PID_BY_KEY, type ValueKey } from './obd/pids';
import { Session, type CodeScan, type Identity } from './obd/session';
import { deviceBackend, type Backend } from './store/backend';
import { Store } from './store/store';
import { toShown } from './ui/format';
import { AlertWatch, limitsFor, type Alert, type LiveValues } from './track/alerts';
import { calibration, DEFAULT_SERVICE, type FillUp, type ServiceItem, type ServiceRecord } from './track/care';
import { FIRST_CAR, hasName, latest, learn, makeOf, newCar, recognise, type Car } from './track/cars';
import { markOn, type HandledCode, type Mark } from './track/handled';
import { addToMap, emptyMap, type RatioMap } from './track/ratio-map';
import { RecentValues } from './track/recent';
import { tripCost } from './track/stats';
import { TripRecorder, type OpenTrip, type Sample, type Trip } from './track/trip';
import { alarm, speakSpeed, speedBeep } from './sound';
import { BleTransport } from './transport/ble';
import { ClassicTransport } from './transport/classic';

export interface SavedDevice {
  kind: 'ble' | 'classic';
  id: string;
  name: string;
}

export interface Settings {
  distance: 'km' | 'mi';
  economy: 'l100' | 'kmpl' | 'mpg';
  theme: 'auto' | 'day' | 'night';
  sound: boolean;
  /** For one litre. */
  fuelPrice: number | null;
  currency: string;
  /** Warn above this speed, in km/h. */
  speedLimit: number | null;
  speedAlert: 'voice' | 'beep';
  /** A voice the owner picked, by its identifier on this device. */
  voice: string | null;
  /** Which colours to use when light and when dark. */
  dayTheme: string;
  nightTheme: string;
  /** What the middle of the Drive screen shows. */
  stats: 'gauges' | 'speed' | 'fuel' | 'week';
  /** The driver and car drawn in the logo, and the driver's name if they gave one. */
  face: Face;
  driver: string;
  autoConnect: boolean;
  /** Gives the sidebar's room to the gauges while the car is connected. */
  hidesSidebar: boolean;
  /** Puts Android's own bar with the clock away. A swipe down from the top shows it for a moment. */
  hidesHeader: boolean;
  device: SavedDevice | null;
  /** Apps on the Android home screen, in order. Null until the owner picks some. */
  shortcuts: string[] | null;
}

export interface SavedScan extends CodeScan {
  id: string;
  kind: 'read' | 'cleared';
}

/** The outcome of a check, kept so the next one can be compared with it. */
export type SavedCheck = { id: string; at: number } & (
  | { kind: 'converter'; verdict: ConverterVerdict; frontSwitches: number; rearSwitches: number }
  | ({ kind: 'start' } & StartVolts)
  | { kind: 'tests'; results: TestResult[] }
);
type NewCheck = SavedCheck extends infer C ? (C extends SavedCheck ? Omit<C, 'id' | 'at'> : never) : never;

export interface Records {
  odometer: { km: number; at: number } | null;
  trips: Trip[];
  scans: SavedScan[];
  handled: HandledCode[];
  checks: SavedCheck[];
  service: ServiceItem[];
  history: ServiceRecord[];
  fills: FillUp[];
  map: RatioMap;
}

/** What the earliest builds kept in the settings, before each car had its own profile. */
interface OldSettings {
  engine?: 'l13a' | 'l15a';
  fuelFactor?: number;
}

const RECORD_KEYS = ['odometer', 'trips', 'scans', 'handled', 'checks', 'service', 'history', 'fills', 'map'] as const;
const TRAIL_MS = 45_000;
/** How long the screen stays on after the car last answered. */
const AWAKE_MS = 3 * 60_000;
/** How long the adapter is kept awake once the car stops answering. Longer than a stop that counts as the same trip. */
const REST_MS = 10 * 60_000;
/** The most one tick adds to that, so waking from a long standby, or a corrected clock, still leaves time to find the car. */
const LONGEST_TICK_MS = 90_000;
const AUTOSAVE_MS = 15_000;
/** After this a forgotten request to clear must not spring into action. */
const CLEARING_MS = 5 * 60_000;

const usesMiles = () => /^en-GB/i.test(navigator.language) || Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/London';

function localCurrency(): string {
  if (Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/London') return '£';
  const country = /-([A-Z]{2})\b/.exec(navigator.language)?.[1] ?? '';
  return { GB: '£', US: '$', CA: '$', AU: '$', NZ: '$', BD: '৳', IN: '₹', PK: 'Rs', JP: '¥', IE: '€', DE: '€', FR: '€', ES: '€', IT: '€', NL: '€' }[country] ?? '';
}

const defaultSettings = (): Settings => ({
  distance: usesMiles() ? 'mi' : 'km',
  economy: usesMiles() ? 'mpg' : 'l100',
  theme: 'auto',
  sound: true,
  fuelPrice: null,
  currency: localCurrency(),
  speedLimit: null,
  speedAlert: 'voice',
  voice: null,
  dayTheme: 'porcelain',
  nightTheme: 'racing-green',
  stats: 'gauges',
  face: FIRST_FACE,
  driver: '',
  autoConnect: true,
  hidesHeader: false,
  hidesSidebar: Capacitor.getPlatform() !== 'android', // a phone on its side has little room, a head unit has enough
  device: null,
  shortcuts: null,
});

const emptyRecords = (): Records => ({
  odometer: null,
  trips: [],
  scans: [],
  handled: [],
  checks: [],
  service: DEFAULT_SERVICE.map((item) => ({ ...item })),
  history: [],
  fills: [],
  map: emptyMap(),
});

/** How often the speed warning sounds again while the car stays over. */
const SPEED_AGAIN_MS = { beep: 6000, voice: 15000 } as const;

/** A confirmed request to clear codes, waiting for the engine to be switched off. */
export interface Clearing {
  until: number;
  busy: boolean;
  /** The car said no for a reason waiting will not cure. */
  failed: boolean;
  problem: string;
  /** The request went out, but the codes have not been seen since. Only the owner may send it again. */
  sent?: 'confirmed' | 'unsure';
}

export interface TrailPoint {
  speed: number;
  rpm: number;
  at: number;
}

export class Model {
  ready = false;
  /** Nothing was ever saved on this device, so the app introduces itself. */
  isNew = false;
  /** Why the app could not start. */
  failure: unknown = null;
  settings = defaultSettings();
  cars: Car[] = [newCar(FIRST_CAR, 0)];
  /** The connected car, or the last one used. All records shown are its own. */
  car = this.cars[0]!;
  records = emptyRecords();
  session: Session | null = null;
  alerts: Alert[] = [];
  trail: TrailPoint[] = [];
  message = '';
  clearing: Clearing | null = null;
  /** Over the speed the owner set. */
  isSpeeding = false;
  /** The adapter was let go so that it can fall asleep, and is asked for again when someone is back. */
  isResting = false;
  /** How long nothing has answered while the app was running. */
  private idleMs = 0;
  private lastTick = 0;
  private makeTransport: (() => Transport) | null = null;
  private wasFound = false;
  private stopping: Promise<void> = Promise.resolve();
  /** Counts connection wishes, so only the latest one is carried out. */
  private wish = 0;
  private awakeUntil = 0;
  private isAwake = false;
  private lastSpeedWarning = 0;
  /** Already warned since the car last went over. */
  private hasWarned = false;
  readonly recent = new RecentValues();
  recorder = new TripRecorder((done) => this.keepTrip(done));

  private readonly store: Store;
  private watch = new AlertWatch(limitsFor(null));
  private hiddenAlerts = new Set<string>();
  private lastAutosave = 0;
  private listeners = new Set<() => void>();
  private version = 0;
  private notifyTimer: ReturnType<typeof setTimeout> | null = null;
  private messageTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(backend: Backend = deviceBackend()) {
    this.store = new Store(backend);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getVersion = (): number => this.version;

  /** Redraws at most ten times a second, which is plenty and keeps a slow head unit responsive. */
  changed = (): void => {
    this.notifyTimer ??= setTimeout(() => {
      this.notifyTimer = null;
      this.version++;
      for (const listener of this.listeners) listener();
    }, 100);
  };

  say(text: string): void {
    this.message = text;
    if (this.messageTimer) clearTimeout(this.messageTimer);
    this.messageTimer = setTimeout(() => {
      this.message = '';
      this.changed();
    }, 6000);
    this.changed();
  }

  async start(): Promise<void> {
    try {
      await this.init();
    } catch (error) {
      this.failure = error ?? new Error('Unknown problem');
      this.changed();
    }
  }

  async init(): Promise<void> {
    this.store.onError = () => this.say('Could not save to this device. Check that it has free space.');
    const known = await this.store.load<Partial<Settings> & OldSettings>('settings');
    this.isNew = known === null;
    const { engine, fuelFactor, ...saved } = known ?? {};
    // A drawing saved by an earlier version can lack a part added since.
    this.settings = { ...this.settings, ...saved, face: { ...FIRST_FACE, ...saved.face } };
    await this.loadCars({ ...newCar(FIRST_CAR, 0), engineLitres: engine ? { l13a: 1.339, l15a: 1.497 }[engine] : null, fuelFactor: fuelFactor ?? 1 });
    this.ready = true;
    this.changed();
    setInterval(() => this.tick(Date.now()), 1000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.saveOpenTrip();
        // An iPhone halts the app now but may hold the connection, which keeps the adapter awake and the head unit out.
        if (Capacitor.getPlatform() === 'ios' && !this.clearing) this.rest();
      } else {
        this.wake();
        this.session?.hurry();
      }
    });
    if (this.settings.device && this.settings.autoConnect && Capacitor.isNativePlatform()) {
      this.connect(this.settings.device);
    }
  }

  private async loadCars(first: Car): Promise<void> {
    const saved = await this.store.load<Car[]>('cars');
    this.cars = saved?.length ? saved : [first];
    this.car = latest(this.cars)!;
    if (!saved?.length) void this.store.save('cars', this.cars);
    await this.loadRecords();
  }

  /** Where a document of the current car is kept. */
  private key(name: string): string {
    return this.car.id === FIRST_CAR ? name : `${this.car.id}-${name}`;
  }

  private async loadRecords(): Promise<void> {
    this.watch = new AlertWatch(limitsFor(makeOf(this.car)));
    const records = emptyRecords();
    for (const key of RECORD_KEYS) {
      const saved = await this.store.load(this.key(key));
      if (saved !== null) (records as unknown as Record<string, unknown>)[key] = saved;
    }
    this.records = records;
    const open = await this.store.load<OpenTrip>(this.key('open-trip'));
    if (open) {
      this.recorder.restore(open, Date.now());
      if (!this.recorder.open) void this.store.remove(this.key('open-trip'));
    }
  }

  update<K extends keyof Records>(key: K, value: Records[K]): void {
    this.records = { ...this.records, [key]: value };
    void this.store.save(this.key(key), value);
    this.changed();
  }

  change(settings: Partial<Settings>): void {
    this.settings = { ...this.settings, ...settings };
    void this.store.save('settings', this.settings);
    this.changed();
  }

  // Cars

  changeCar(changes: Partial<Car>): void {
    this.car = { ...this.car, ...changes };
    this.cars = this.cars.some((c) => c.id === this.car.id) ? this.cars.map((c) => (c.id === this.car.id ? this.car : c)) : [...this.cars, this.car];
    void this.store.save('cars', this.cars);
    if ('make' in changes || 'name' in changes) this.watch = new AlertWatch(limitsFor(makeOf(this.car)));
    this.changed();
  }

  private identity: Identity | null = null;

  /** Runs when a car first answers, before any reading is recorded. */
  private async meet(identity: Identity): Promise<void> {
    this.identity = identity;
    const known = recognise(this.cars, identity);
    const isFirstMeeting = !known || known.signature === null;
    const wasNamed = known !== null && hasName(known);
    const now = Date.now();
    if (known?.id !== this.car.id) await this.show(known ?? newCar(now.toString(36), now));
    this.changeCar({ ...learn(this.car, identity), lastUsed: now });
    if (!hasName(this.car)) {
      if (isFirstMeeting) this.say('This car does not share its identity. Name it under Setup.');
    } else if (isFirstMeeting || !wasNamed) this.say(`Found your ${this.car.name}.`);
  }

  /** Brings up another car's records, closing any trip in the one shown now. */
  private async show(car: Car): Promise<void> {
    this.recorder.end();
    this.clearing = null;
    this.recent.clear();
    this.trail = [];
    this.alerts = [];
    this.hiddenAlerts.clear();
    this.car = car;
    await this.loadRecords();
  }

  /** The owner's choice, also used to say which car is connected when it cannot say so itself. */
  async selectCar(id: string): Promise<void> {
    const car = this.cars.find((c) => c.id === id);
    if (!car || this.session && this.identity?.vin) return;
    await this.show(car);
    const connected = this.session?.state === 'live' ? this.identity : null;
    this.changeCar({ lastUsed: Date.now(), ...(connected && { signature: connected.signature, protocol: connected.protocol }) });
  }

  async deleteCar(): Promise<void> {
    if (this.isLinked) return;
    if (this.session) await this.disconnect();
    const names = [...RECORD_KEYS, 'open-trip', ...this.records.trips.map((trip) => `trip-${trip.id}`)];
    await Promise.all(names.map((name) => this.store.remove(this.key(name))));
    this.recorder.open = null;
    this.cars = this.cars.filter((c) => c.id !== this.car.id);
    if (this.cars.length === 0) this.cars = [newCar(FIRST_CAR, 0)];
    void this.store.save('cars', this.cars);
    this.car = latest(this.cars)!;
    await this.loadRecords();
    this.changed();
  }

  finishWelcome(distance: Settings['distance']): void {
    this.isNew = false;
    this.change({ distance, economy: distance === 'mi' ? 'mpg' : 'l100' });
  }

  /** Back to how the app was before it was first opened. */
  async deleteEverything(): Promise<void> {
    await this.disconnect();
    this.recorder.open = null;
    let hasFailed = false;
    const { onError } = this.store;
    this.store.onError = () => (hasFailed = true);
    await this.store.clear();
    this.store.onError = onError;
    if (hasFailed) return this.say('Not everything could be deleted. Close the app and try again.');
    this.settings = defaultSettings();
    this.cars = [newCar(FIRST_CAR, 0)];
    this.car = this.cars[0]!;
    this.identity = null;
    this.recent.clear();
    await this.loadRecords();
    this.isNew = true;
    this.changed();
  }

  // Connection

  /** False while the app only looks for the adapter, also some minutes after losing it, so nothing waits for one that is not there. */
  get isLinked(): boolean {
    if (!this.session?.found) return false;
    return this.session.state !== 'retrying' || Date.now() < this.awakeUntil;
  }

  /** Lets the screen sleep once nothing has answered for a while. A short gap on the road must not lock the phone. */
  private keepScreenOn(now: number): void {
    if (this.session?.state === 'live') this.awakeUntil = now + AWAKE_MS;
    const isWanted = this.session !== null && now < this.awakeUntil;
    if (isWanted === this.isAwake) return;
    this.isAwake = isWanted;
    (isWanted ? KeepAwake.keepAwake() : KeepAwake.allowSleep()).catch(() => {});
  }

  /** `mayPair` is for a device the owner has just picked. It covers one attempt, not the ones the app makes by itself. */
  connect(device: SavedDevice, mayPair = false): void {
    this.change({ device });
    void this.open(() => {
      if (device.kind !== 'classic') return new BleTransport(device.id, device.name);
      const transport = new ClassicTransport(device.id, device.name, mayPair);
      mayPair = false;
      return transport;
    });
  }

  private async open(makeTransport: () => Transport, isBack = false): Promise<void> {
    const wish = ++this.wish;
    this.isResting = false;
    this.makeTransport = makeTransport;
    await this.stopping;
    await this.session?.stop();
    if (wish !== this.wish) return;
    this.identity = null;
    const session = new Session(makeTransport, 1, this.car.protocol ?? undefined);
    session.onChange = this.changed;
    // One point per speed reading; adding one for every reading would draw stairs.
    session.onReading = (key) => {
      const reading = session.values[key];
      if (!reading || this.session !== session) return;
      this.recent.add(key, reading.at, reading.value);
      if (key !== 'speed') return;
      this.recorder.speedRead(reading.at, reading.value);
      this.watchSpeed(reading.at, reading.value);
      this.extendTrail();
    };
    session.onIdentity = async (identity) => {
      if (this.session === session) await this.meet(identity);
    };
    this.session = session;
    // After a glance at another app the screen carries on where it was.
    session.found = isBack && this.wasFound && Date.now() < this.awakeUntil;
    if (!session.found) {
      this.recent.clear();
      this.trail = [];
    }
    session.start();
    this.changed();
    this.idleMs = 0;
    this.lastTick = Date.now();
    this.awakeUntil = Date.now() + AWAKE_MS;
    this.keepScreenOn(Date.now());
  }

  /** Lets go of the adapter, which falls asleep once nobody talks to it. Being asked all night, it would drain the battery. */
  private rest(): void {
    const { session } = this;
    if (!session) return;
    this.isResting = true;
    this.wasFound = session.found;
    this.session = null;
    this.isSpeeding = false;
    this.alerts = [];
    this.stopping = session.stop();
    this.keepScreenOn(Date.now());
    this.changed();
  }

  /** Someone is using the app, or the device is back from standby. */
  wake(): void {
    this.idleMs = 0;
    if (this.isResting && this.makeTransport) void this.open(this.makeTransport, true);
  }

  async disconnect(): Promise<void> {
    this.wish++;
    this.isResting = false;
    this.recorder.end();
    const session = this.session;
    this.session = null;
    this.clearing = null;
    this.isSpeeding = false;
    this.trail = [];
    this.alerts = [];
    await session?.stop();
    await this.stopping;
    this.keepScreenOn(Date.now());
    this.changed();
  }

  /** Ends the trip and saves it before the app closes for good. */
  async close(): Promise<void> {
    await this.disconnect();
    await this.store.settled();
  }

  /** Leaves the trip open for the copy of the app that takes over. */
  async handOver(): Promise<void> {
    this.saveOpenTrip();
    this.recorder.open = null;
    this.wish++;
    this.isResting = false;
    const session = this.session;
    this.session = null;
    await session?.stop();
    await this.stopping;
  }

  // Live values

  /** The latest value, or undefined once it is too old to present as current. */
  live(key: ValueKey): number | undefined {
    const reading = this.session?.values[key];
    if (!reading) return undefined;
    const every = PID_BY_KEY.get(key)?.every ?? 5000;
    return Date.now() - reading.at <= Math.max(4000, every * 4) ? reading.value : undefined;
  }

  /** Litres an hour before calibration. */
  private get rawFuelRate(): number | undefined {
    const reported = this.live('fuelRate');
    // Diesels run with spare air, so air flow says nothing about their fuel.
    if (reported !== undefined || this.car.fuel === 'diesel') return reported;
    const trims = (this.live('stft') ?? 0) + (this.live('ltft') ?? 0);
    const rate = fuelRate(this.car.engineLitres, {
      rpm: this.live('rpm'),
      mapKpa: this.live('map'),
      mafGrams: this.live('maf'),
      intakeC: this.live('intake'),
      trims,
    });
    return rate ?? undefined;
  }

  get fuelRate(): number | undefined {
    const raw = this.rawFuelRate;
    return raw === undefined ? undefined : raw * this.car.fuelFactor;
  }

  /** True when only the engine size is missing to estimate fuel. */
  get needsEngineSize(): boolean {
    const supported = this.session?.state === 'live' ? this.session.supported : null;
    return !!supported && !this.car.engineLitres && this.car.fuel !== 'diesel' && supported.has(0x0b) && !supported.has(0x10) && !supported.has(0x5e);
  }

  get odometer(): number | null {
    const base = this.records.odometer;
    if (!base) return null;
    const since = this.records.trips.filter((t) => t.startedAt >= base.at).reduce((sum, t) => sum + t.km, 0);
    const open = this.recorder.open?.trip;
    return base.km + since + (open && open.startedAt >= base.at ? open.km : 0);
  }

  /** Compares what the screen shows, so the warning never contradicts the number beside it. */
  private watchSpeed(now: number, speed: number): void {
    const { speedLimit, speedAlert, sound } = this.settings;
    const shown = (km: number) => Math.round(toShown(km, this.settings));
    this.isSpeeding = speedLimit !== null && shown(speed) > shown(speedLimit);
    if (!this.isSpeeding) this.hasWarned = false;
    if (!this.isSpeeding || now - this.lastSpeedWarning < SPEED_AGAIN_MS[speedAlert]) return;
    this.lastSpeedWarning = now;
    if (sound && speedAlert === 'voice') void speakSpeed(shown(speedLimit!), this.settings.voice, this.hasWarned);
    else if (sound) speedBeep();
    this.hasWarned = true;
  }

  setSpeedLimit(speedLimit: number | null): void {
    this.isSpeeding = false;
    this.lastSpeedWarning = 0;
    this.hasWarned = false;
    this.change({ speedLimit });
  }

  private extendTrail(): void {
    const speed = this.live('speed');
    const rpm = this.live('rpm');
    if (speed === undefined || rpm === undefined) return;
    const now = Date.now();
    this.trail.push({ speed, rpm, at: now });
    while (this.trail[0]!.at < now - TRAIL_MS) this.trail.shift();
  }

  private tick(now: number): void {
    if (!this.session) return;
    this.keepScreenOn(now);
    if (this.clearing) this.watchClearing(now);
    this.idleMs = this.session.state === 'live' || this.clearing ? 0 : this.idleMs + Math.min(Math.max(now - this.lastTick, 0), LONGEST_TICK_MS);
    this.lastTick = now;
    const live: LiveValues = {};
    for (const key of ['rpm', 'speed', 'coolant', 'volts', 'ltft', 'load', 'throttle'] as const) live[key] = this.live(key);

    if (live.speed === undefined) this.isSpeeding = false;
    this.recorder.tick(now, { ...live, fuelRate: this.rawFuelRate });
    if (live.speed !== undefined && live.rpm !== undefined) addToMap(this.records.map, live.speed, live.rpm);
    if (this.recorder.open && now - this.lastAutosave >= AUTOSAVE_MS) this.saveOpenTrip();

    const active = this.watch.check(now, live);
    const isNew = active.some((alert) => !this.alerts.some((a) => a.id === alert.id) && !this.hiddenAlerts.has(alert.id));
    for (const id of this.hiddenAlerts) if (!active.some((a) => a.id === id)) this.hiddenAlerts.delete(id);
    this.alerts = active.filter((a) => !this.hiddenAlerts.has(a.id));
    if (isNew && this.settings.sound) alarm();
    this.changed();
    if (this.idleMs >= REST_MS) this.rest();
  }

  hideAlert(id: string): void {
    this.hiddenAlerts.add(id);
    this.alerts = this.alerts.filter((a) => a.id !== id);
    this.changed();
  }

  // Trips

  private saveOpenTrip(): void {
    this.lastAutosave = Date.now();
    if (!this.recorder.open) return;
    void this.store.save(this.key('open-trip'), this.recorder.open);
    void this.store.save(this.key('map'), this.records.map);
  }

  private keepTrip(done: OpenTrip): void {
    void this.store.save(this.key(`trip-${done.trip.id}`), done.samples);
    const trip = this.settings.fuelPrice === null ? done.trip : { ...done.trip, price: this.settings.fuelPrice };
    this.update('trips', [trip, ...this.records.trips.filter((t) => t.id !== done.trip.id)]);
    void this.store.remove(this.key('open-trip'));
  }

  /** What the fuel for a trip cost, or null without a price or fuel figures. */
  cost(trip: Trip): number | null {
    return tripCost(trip, this.car.fuelFactor, this.settings.fuelPrice);
  }

  loadSamples = (id: string): Promise<Sample[] | null> => this.store.load<Sample[]>(this.key(`trip-${id}`));

  deleteTrip(id: string): void {
    // Fold its distance into the odometer, because the car was still driven that far.
    const odometer = this.odometer;
    this.update('trips', this.records.trips.filter((t) => t.id !== id));
    if (odometer !== null) this.setOdometer(odometer);
    void this.store.remove(this.key(`trip-${id}`));
  }

  setOdometer(km: number): void {
    const open = this.recorder.open?.trip;
    // Mid-trip, count only what is driven from here on.
    this.update('odometer', { km: open ? km - open.km : km, at: open ? open.startedAt : Date.now() });
  }

  // Fault codes

  async readCodes(): Promise<void> {
    const { clearing } = this;
    this.keepScan(await this.requireSession().scanCodes(), clearing?.sent === 'confirmed' ? 'cleared' : 'read');
    if (clearing?.sent && this.clearing === clearing) this.stopClearing();
  }

  /** Reads first so there is always a record of what was cleared. Then clears once the engine is off. */
  async clearCodes(): Promise<void> {
    await this.readCodes();
    this.clearing = { until: Date.now() + CLEARING_MS, busy: false, failed: false, problem: '' };
    await this.tryClearing();
  }

  stopClearing(): void {
    this.clearing = null;
    this.changed();
  }

  private watchClearing(now: number): void {
    const { until, busy, failed, sent } = this.clearing!;
    if (busy || sent) return;
    if (now > until) {
      this.stopClearing();
      this.say('Stopped waiting to clear. Nothing was erased.');
    } else if (!failed && this.live('rpm') === 0) void this.tryClearing();
  }

  async tryClearing(evenRunning = false): Promise<void> {
    const clearing = this.clearing;
    if (!clearing || clearing.busy || clearing.sent || this.session?.state !== 'live') return;
    Object.assign(clearing, { busy: true, failed: false, problem: '' });
    this.changed();
    try {
      this.keepScan(await this.session.clearCodes(evenRunning), 'cleared');
      if (this.clearing === clearing) this.clearing = null;
    } catch (error) {
      const code = error instanceof ObdError ? error.code : null;
      if (code === 'unread' || code === 'unconfirmed') {
        Object.assign(clearing, { failed: true, problem: messageOf(error), sent: code === 'unread' ? 'confirmed' : 'unsure' });
      } else if (evenRunning && code === 'refused') clearing.problem = 'Your car did not accept that with the engine running. Use the key instead.';
      else if (evenRunning && code === 'engine-running') clearing.problem = messageOf(error);
      // Turning the key cuts the car off for a moment, so losing it here is no reason to give up.
      else if (!code || !['engine-running', 'no-ecu', 'no-data', 'disconnected', 'timeout'].includes(code)) {
        Object.assign(clearing, { failed: true, problem: messageOf(error) });
      }
    } finally {
      clearing.busy = false;
      this.changed();
    }
  }

  private keepScan(scan: CodeScan, kind: SavedScan['kind']): void {
    const id = `${scan.at}-${kind}`;
    this.update('scans', [{ ...scan, id, kind }, ...this.records.scans].slice(0, 100));
  }

  /** The owner's mark on a code in the latest scan. */
  markOn(code: string): Mark | null {
    return markOn(code, this.records.handled, this.records.scans);
  }

  /** Stored codes from the latest scan that still need attention. */
  get openCodes(): string[] {
    return (this.records.scans[0]?.stored ?? []).filter((code) => this.markOn(code)?.returned !== false);
  }

  setHandled(code: string, isHandled: boolean): void {
    const scan = this.records.scans[0];
    if (!scan) return;
    const others = this.records.handled.filter((h) => h.code !== code);
    this.update('handled', isHandled ? [{ code, at: Date.now(), scan: scan.id }, ...others] : others);
  }

  keepCheck(check: NewCheck): void {
    const at = Date.now();
    this.update('checks', [{ ...check, id: `${at}-${check.kind}`, at } as SavedCheck, ...this.records.checks].slice(0, 100));
  }

  private requireSession(): Session {
    if (!this.session) throw new Error('Connect to the car first.');
    return this.session;
  }

  // Care

  markServiced(itemId: string, km: number, at: number): void {
    const item = this.records.service.find((i) => i.id === itemId);
    if (!item) return;
    this.update(
      'service',
      this.records.service.map((i) => (i.id === itemId ? { ...i, lastKm: km, lastAt: at } : i)),
    );
    this.update('history', [{ id: `${Date.now()}`, itemId, name: item.name, at, km }, ...this.records.history]);
  }

  addFillUp(fill: FillUp): void {
    this.update('fills', [fill, ...this.records.fills].sort((a, b) => b.at - a.at));
    const factor = calibration(this.records.fills, this.records.trips);
    if (factor !== null) {
      this.changeCar({ fuelFactor: factor });
      this.say('Fuel estimates adjusted to match this tank.');
    }
    if ((this.odometer ?? 0) < fill.km) this.setOdometer(fill.km);
  }

  // Backup

  backup(): string {
    return JSON.stringify({ app: 'riftdrive', version: 2, savedAt: Date.now(), car: this.car, records: this.records });
  }

  /** Adds what is missing, so the phone and the head unit can be brought into step in either order. */
  async restore(text: string): Promise<string> {
    let incoming: Records;
    let from: Car | undefined;
    try {
      const file = JSON.parse(text) as { app?: string; car?: Car; records?: Records };
      if (!['riftdrive', 'car-dash', 'jazz-dash'].includes(file.app ?? '') || !file.records) throw new Error();
      incoming = { ...emptyRecords(), ...file.records };
      from = file.car && { ...newCar('', 0), ...file.car };
    } catch {
      throw new Error('That is not a RiftDrive backup file.');
    }
    if (from) await this.openForBackup(from);
    const mine = this.records;
    const byId = <T extends { id: string }>(a: T[], b: T[]) => [...new Map([...b, ...a].map((x) => [x.id, x])).values()];
    const trips = byId(mine.trips, incoming.trips).sort((a, b) => b.startedAt - a.startedAt);
    const added = trips.length - mine.trips.length;
    this.update('trips', trips);
    this.update('scans', byId(mine.scans, incoming.scans).sort((a, b) => b.at - a.at));
    const marks = [...mine.handled, ...incoming.handled].sort((a, b) => b.at - a.at);
    this.update('handled', marks.filter((mark, i) => marks.findIndex((m) => m.code === mark.code) === i));
    this.update('checks', byId(mine.checks, incoming.checks).sort((a, b) => b.at - a.at));
    this.update('history', byId(mine.history, incoming.history).sort((a, b) => b.at - a.at));
    this.update('fills', byId(mine.fills, incoming.fills).sort((a, b) => b.at - a.at));
    this.update('map', mine.map.map((n, i) => Math.max(n, incoming.map[i] ?? 0)));
    this.update(
      'service',
      byId(mine.service, incoming.service).map((item) => {
        const other = incoming.service.find((i) => i.id === item.id);
        return other && (other.lastAt ?? 0) > (item.lastAt ?? 0) ? other : item;
      }),
    );
    if ((incoming.odometer?.at ?? 0) > (mine.odometer?.at ?? 0)) this.update('odometer', incoming.odometer);
    return `Added to ${hasName(this.car) ? this.car.name : 'this car'}: ${added} new trip${added === 1 ? '' : 's'}.`;
  }

  /** Shows the car a backup belongs to, adding it when this device has not met it. */
  private async openForBackup(from: Car): Promise<void> {
    const neverConnected = from.vin === null && from.signature === null;
    const match = neverConnected ? this.car : recognise(this.cars, { vin: from.vin, signature: from.signature ?? '' });
    if (match?.id !== this.car.id) {
      if (this.session) throw new Error(`This backup is for ${hasName(from) ? from.name : 'another car'}. Disconnect first, then add it.`);
      const now = Date.now();
      await this.show(match ?? newCar(now.toString(36), now));
    }
    const mine = this.car;
    this.changeCar({
      ...(mine.named || !hasName(from) ? {} : { name: from.name, named: from.named }),
      vin: mine.vin ?? from.vin,
      make: mine.make ?? from.make,
      signature: mine.signature ?? from.signature,
      protocol: mine.protocol ?? from.protocol,
      engineLitres: mine.engineLitres ?? from.engineLitres,
      fuel: mine.fuel ?? from.fuel,
      gearbox: mine.gearbox ?? from.gearbox,
      fuelFactor: mine.fuelFactor === 1 ? from.fuelFactor : mine.fuelFactor,
      lastUsed: Date.now(),
    });
  }

  report(error: unknown): void {
    this.say(messageOf(error));
  }
}
