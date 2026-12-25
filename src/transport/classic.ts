import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { messageOf, ObdError, type Transport } from '../obd/elm';
import { looksLikeAdapter, type FoundDevice } from './ble';

interface NamedDevice {
  address: string;
  name: string;
}

/** Older "paired device" Bluetooth, which Android head units handle best. See ClassicBluetoothPlugin.java. */
export interface ClassicBluetoothPlugin {
  paired(): Promise<{ devices: NamedDevice[] }>;
  /** Resolves when the search is over. */
  search(): Promise<void>;
  stopSearch(): Promise<void>;
  /** Refuses an adapter that is not paired, unless it may pair it. */
  connect(options: { address: string; mayPair: boolean }): Promise<void>;
  write(options: { text: string }): Promise<void>;
  disconnect(): Promise<void>;
  addListener(event: 'data', listener: (event: { text: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'found', listener: (device: NamedDevice) => void): Promise<PluginListenerHandle>;
  addListener(event: 'closed', listener: () => void): Promise<PluginListenerHandle>;
}

/** Tests put their own in here. */
export const bluetooth = { plugin: registerPlugin<ClassicBluetoothPlugin>('ClassicBluetooth') };

export const hasClassicBluetooth = (): boolean => Capacitor.getPlatform() === 'android';

const toFound = ({ address, name }: NamedDevice): FoundDevice => ({ id: address, name, likely: looksLikeAdapter(name) });

export async function pairedDevices(): Promise<FoundDevice[]> {
  const { devices } = await bluetooth.plugin.paired();
  return devices.map(toFound).sort((a, b) => Number(b.likely) - Number(a.likely));
}

/** Lists devices nearby that are not paired yet, until the search ends by itself or `stopSearch` ends it. */
export async function searchUnpaired(onFound: (device: FoundDevice) => void): Promise<void> {
  const listener = await bluetooth.plugin.addListener('found', (device) => onFound(toFound(device)));
  try {
    await bluetooth.plugin.search();
  } finally {
    await listener.remove();
  }
}

export const stopSearch = (): Promise<void> => bluetooth.plugin.stopSearch().catch(() => {});

export class ClassicTransport implements Transport {
  onData: (text: string) => void = () => {};
  onClose: () => void = () => {};
  private listeners: PluginListenerHandle[] = [];
  private isOver = false;

  constructor(
    private readonly address: string,
    readonly label: string,
    private readonly mayPair = false,
  ) {}

  async connect(): Promise<void> {
    this.listeners = [
      await bluetooth.plugin.addListener('data', ({ text }) => this.onData(text)),
      await bluetooth.plugin.addListener('closed', () => this.onClose()),
    ];
    try {
      if (this.isOver) throw new Error('it was cancelled.');
      await bluetooth.plugin.connect({ address: this.address, mayPair: this.mayPair });
    } catch (error) {
      throw new ObdError('disconnected', `Could not reach ${this.label}: ${messageOf(error)}`);
    }
  }

  async write(text: string): Promise<void> {
    await bluetooth.plugin.write({ text });
  }

  /** Only the first call counts: a later one would end the connection that has taken over since. */
  async disconnect(): Promise<void> {
    if (this.isOver) return;
    this.isOver = true;
    for (const listener of this.listeners.splice(0)) await listener.remove();
    await bluetooth.plugin.disconnect().catch(() => {});
  }
}
