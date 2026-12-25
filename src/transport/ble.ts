import { BleClient, type BleCharacteristic, type BleService } from '@capacitor-community/bluetooth-le';
import { Capacitor } from '@capacitor/core';
import { messageOf, ObdError, sleep, type Transport } from '../obd/elm';

const short = (id: string) => `0000${id}-0000-1000-8000-00805f9b34fb`;

/** Services that OBD adapters use as their serial link, Vgate's first. */
const SERIAL_SERVICES = [
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  short('18f0'),
  short('fff0'),
  short('ffe0'),
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
];
const NOT_SERIAL = new Set(['1800', '1801', '180a', '180f'].map(short));

export interface FoundDevice {
  id: string;
  name: string;
  likely: boolean;
}

export const looksLikeAdapter = (name: string): boolean => /v-?link|vgate|icar|obd|elm|scan/i.test(name);

async function prepare(): Promise<void> {
  try {
    await BleClient.initialize({ androidNeverForLocation: true });
  } catch (error) {
    const reason = messageOf(error);
    throw new ObdError(
      'disconnected',
      /denied|permission|unauthori[sz]ed/i.test(reason)
        ? 'RiftDrive is not allowed to use Bluetooth. Turn it on for this app in Settings.'
        : `Bluetooth is not available here (${reason}).`,
    );
  }
  if (Capacitor.isNativePlatform() && !(await BleClient.isEnabled())) {
    throw new ObdError('disconnected', 'Bluetooth is switched off. Turn it on and try again.');
  }
}

/** Lists nearby devices until stopped. Phone and head unit apps only. */
export async function scanBle(onFound: (device: FoundDevice) => void): Promise<() => Promise<void>> {
  await prepare();
  await BleClient.requestLEScan({}, (result) => {
    const name = result.localName ?? result.device.name;
    if (name) onFound({ id: result.device.deviceId, name, likely: looksLikeAdapter(name) });
  });
  return () => BleClient.stopLEScan().catch(() => {});
}

/** Browsers insist on showing their own device list. */
export async function pickBleInBrowser(): Promise<FoundDevice> {
  await prepare();
  const device = await BleClient.requestDevice({ optionalServices: SERIAL_SERVICES });
  return { id: device.deviceId, name: device.name ?? 'Bluetooth adapter', likely: true };
}

interface SerialPair {
  service: string;
  notify: string;
  write: string;
  withResponse: boolean;
}

/** Every pair of characteristics that could carry the serial link, best guess first. */
export function serialCandidates(services: BleService[]): SerialPair[] {
  const canNotify = (c: BleCharacteristic) => c.properties.notify || c.properties.indicate;
  const canWrite = (c: BleCharacteristic) => c.properties.write || c.properties.writeWithoutResponse;
  const rank = (uuid: string) => {
    const index = SERIAL_SERVICES.indexOf(uuid.toLowerCase());
    return index < 0 ? SERIAL_SERVICES.length : index;
  };
  return services
    .filter((service) => !NOT_SERIAL.has(service.uuid.toLowerCase()))
    .sort((a, b) => rank(a.uuid) - rank(b.uuid))
    .flatMap((service) => {
      const notify = service.characteristics.find(canNotify);
      const write = service.characteristics.find((c) => canWrite(c) && c !== notify) ?? service.characteristics.find(canWrite);
      if (!notify || !write) return [];
      return [{ service: service.uuid, notify: notify.uuid, write: write.uuid, withResponse: write.properties.write }];
    });
}

export class BleTransport implements Transport {
  onData: (text: string) => void = () => {};
  onClose: () => void = () => {};
  private pair: SerialPair | null = null;
  private open = false;
  private readonly decoder = new TextDecoder('latin1');

  constructor(
    private readonly id: string,
    readonly label: string,
  ) {}

  async connect(): Promise<void> {
    await prepare();
    // iPhones only connect to a remembered device after looking it up again.
    if (Capacitor.isNativePlatform()) await BleClient.getDevices([this.id]).catch(() => []);
    try {
      await BleClient.connect(this.id, () => this.closed(), { timeout: 12000 });
    } catch {
      throw new ObdError('disconnected', `${this.label} is out of reach. Is it plugged in, and not connected to another device?`);
    }
    this.open = true;
    for (const pair of serialCandidates(await BleClient.getServices(this.id))) {
      if (await this.answers(pair)) {
        this.pair = pair;
        return;
      }
    }
    await this.disconnect();
    throw new ObdError('disconnected', `${this.label} connected but does not answer like an OBD adapter.`);
  }

  /** Vgate adapters expose more than one serial-looking service, and only one replies. Ask each. */
  private async answers(pair: SerialPair): Promise<boolean> {
    let heard = '';
    let listening = true;
    try {
      await BleClient.startNotifications(this.id, pair.service, pair.notify, (value) => {
        const text = this.decoder.decode(value);
        if (listening) heard += text;
        else this.onData(text);
      });
      await this.writeTo(pair, 'ATI\r');
      for (let waited = 0; waited < 2500 && !heard.includes('>'); waited += 50) await sleep(50);
    } catch {
      return false;
    }
    if (heard.includes('>')) {
      listening = false;
      return true;
    }
    await BleClient.stopNotifications(this.id, pair.service, pair.notify).catch(() => {});
    return false;
  }

  async write(text: string): Promise<void> {
    if (!this.pair || !this.open) throw new ObdError('disconnected', 'The adapter is disconnected.');
    await this.writeTo(this.pair, text);
  }

  private async writeTo(pair: SerialPair, text: string): Promise<void> {
    const value = new DataView(new TextEncoder().encode(text).buffer as ArrayBuffer);
    if (pair.withResponse) await BleClient.write(this.id, pair.service, pair.write, value);
    else await BleClient.writeWithoutResponse(this.id, pair.service, pair.write, value);
  }

  private closed(): void {
    if (!this.open) return;
    this.open = false;
    this.onClose();
  }

  async disconnect(): Promise<void> {
    this.open = false;
    await BleClient.disconnect(this.id).catch(() => {});
  }
}
