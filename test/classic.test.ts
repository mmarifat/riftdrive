import { afterEach, describe, expect, test } from 'bun:test';
import { Model } from '../src/model';
import { MemoryBackend } from '../src/store/backend';
import { bluetooth, ClassicTransport, pairedDevices, searchUnpaired, type ClassicBluetoothPlugin } from '../src/transport/classic';

(globalThis as { document?: unknown }).document ??= { addEventListener() {}, visibilityState: 'visible' };
const real = bluetooth.plugin;
afterEach(() => void (bluetooth.plugin = real));

/** Stands in for ClassicBluetoothPlugin.java, with an adapter that never answers. */
function fakeBluetooth(search: (found: (device: { address: string; name: string }) => void) => Promise<void> = async () => {}) {
  const listeners = new Map<string, (event?: any) => void>();
  const attempts: { address: string; mayPair: boolean }[] = [];
  bluetooth.plugin = {
    paired: async () => ({ devices: [{ address: 'AA', name: 'My phone' }, { address: 'BB', name: 'Android-Vlink' }] }),
    search: () => search((device) => listeners.get('found')?.(device)),
    stopSearch: async () => {},
    connect: async (options) => {
      attempts.push(options);
      throw new Error('it is not paired.');
    },
    write: async () => {},
    disconnect: async () => {},
    addListener: async (event: string, listener: (event?: any) => void) => {
      listeners.set(event, listener);
      return { remove: async () => void listeners.delete(event) };
    },
  } as ClassicBluetoothPlugin;
  return { attempts, listeners };
}

const until = async (isTrue: () => boolean) => {
  for (let i = 0; i < 400 && !isTrue(); i++) await Bun.sleep(5);
  expect(isTrue()).toBe(true);
};

const adapter = { kind: 'classic' as const, id: 'BB', name: 'Android-Vlink' };

describe('pairing', () => {
  test('is allowed once after the owner picks an adapter, never when the app reconnects by itself', async () => {
    const { attempts } = fakeBluetooth();
    const model = new Model(new MemoryBackend());
    await model.init();
    model.connect(adapter, true);
    for (const count of [1, 2, 3]) {
      await until(() => attempts.length === count && model.session?.state === 'retrying');
      model.session!.hurry();
    }
    expect(attempts.slice(0, 3).map((a) => a.mayPair)).toEqual([true, false, false]);
    expect(attempts.every((a) => a.address === 'BB')).toBe(true);
    await model.disconnect();
  });

  test('is not allowed when a saved adapter is connected again', async () => {
    const { attempts } = fakeBluetooth();
    const model = new Model(new MemoryBackend());
    await model.init();
    model.connect(adapter);
    await until(() => attempts.length > 0);
    expect(attempts[0]!.mayPair).toBe(false);
    await model.disconnect();
  });
});

describe('the adapter list', () => {
  test('puts likely adapters first', async () => {
    fakeBluetooth();
    expect((await pairedDevices()).map((d) => d.name)).toEqual(['Android-Vlink', 'My phone']);
  });

  test('passes on what the search finds, and stops listening when it ends or fails', async () => {
    const names: string[] = [];
    const good = fakeBluetooth(async (found) => found({ address: 'BB', name: 'Android-Vlink' }));
    await searchUnpaired((device) => names.push(`${device.name} ${device.likely}`));
    expect(names).toEqual(['Android-Vlink true']);
    expect(good.listeners.size).toBe(0);
    const bad = fakeBluetooth(async () => Promise.reject(new Error('Allow "Location" for RiftDrive.')));
    await expect(searchUnpaired(() => {})).rejects.toThrow('Allow "Location"');
    expect(bad.listeners.size).toBe(0);
  });
});

describe('a connection that is given up', () => {
  test('is cancelled once, so it cannot end the one that takes over', async () => {
    fakeBluetooth();
    const calls: string[] = [];
    let answer = () => {};
    Object.assign(bluetooth.plugin, {
      connect: ({ address }: { address: string }) => {
        calls.push(`connect ${address}`);
        return new Promise<void>((resolve) => (answer = resolve));
      },
      disconnect: async () => void calls.push('disconnect'),
    });
    const old = new ClassicTransport('AA', 'Old');
    const connecting = old.connect();
    await until(() => calls.length === 1);
    await old.disconnect();
    void new ClassicTransport('BB', 'New').connect();
    await until(() => calls.length === 3);
    await old.disconnect(); // the session tidies up again when its attempt ends
    expect(calls).toEqual(['connect AA', 'disconnect', 'connect BB']);
    answer();
    void connecting;
  });

  test('does not start once it was cancelled', async () => {
    const { attempts } = fakeBluetooth();
    const transport = new ClassicTransport('BB', 'Android-Vlink');
    const connecting = transport.connect();
    void transport.disconnect();
    await expect(connecting).rejects.toThrow('cancelled');
    expect(attempts).toEqual([]);
  });
});
