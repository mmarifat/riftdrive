import { Capacitor } from '@capacitor/core';
import { useEffect, useState } from 'react';
import type { SavedDevice } from '../model';
import { messageOf } from '../obd/elm';
import { pickBleInBrowser, scanBle, type FoundDevice } from '../transport/ble';
import { hasClassicBluetooth, pairedDevices, searchUnpaired, stopSearch } from '../transport/classic';
import { useModel } from './context';
import { Dialog } from './parts';

/** Adds a device once, with likely adapters first. */
const adding = (device: FoundDevice) => (list: FoundDevice[]): FoundDevice[] =>
  list.some((d) => d.id === device.id) ? list : [...list, device].sort((a, b) => Number(b.likely) - Number(a.likely));

export function Connect({ onClose }: { onClose: () => void }) {
  const model = useModel();
  const native = Capacitor.isNativePlatform();
  const classic = hasClassicBluetooth();
  const [paired, setPaired] = useState<FoundDevice[]>([]);
  const [unpaired, setUnpaired] = useState<FoundDevice[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [nearby, setNearby] = useState<FoundDevice[]>([]);
  const [problem, setProblem] = useState('');
  const [scanProblem, setScanProblem] = useState('');

  useEffect(() => {
    if (!native) return;
    let stop: (() => Promise<void>) | null = null;
    let gone = false;
    const begin = async () => {
      // One at a time: two permission questions at once confuse Android, and two searches slow each other down.
      if (classic) {
        try {
          setPaired(await pairedDevices());
          if (!gone) await searchUnpaired((device) => setUnpaired(adding(device)));
        } catch (error) {
          setProblem(messageOf(error)); // the other search would fail for the same reason
          return;
        } finally {
          setHasSearched(true);
        }
      }
      if (gone) return;
      try {
        const cancel = await scanBle((device) => setNearby(adding(device)));
        if (gone) void cancel();
        else stop = cancel;
      } catch (error) {
        setScanProblem(messageOf(error));
      }
    };
    void begin();
    return () => {
      gone = true;
      if (classic) void stopSearch();
      void stop?.();
    };
  }, [native, classic]);

  const use = (kind: SavedDevice['kind'], device: FoundDevice) => {
    model.connect({ kind, id: device.id, name: device.name }, true);
    onClose();
  };

  const pickInBrowser = async () => {
    setProblem('');
    try {
      use('ble', await pickBleInBrowser());
    } catch (error) {
      if (!/cancel/i.test(messageOf(error))) setProblem(messageOf(error));
    }
  };

  return (
    <Dialog title="Connect to the car" onClose={onClose}>
      <p>Plug the adapter into the socket under the dashboard and turn the ignition on.</p>
      {problem && <p className="problem">{problem}</p>}

      {classic && (
        <section>
          <h3>Paired with this screen</h3>
          <DeviceList devices={paired} onPick={(d) => use('classic', d)} />
          {paired.length === 0 && !problem && (
            <p className="soft">Nothing paired yet. Tap your adapter below and RiftDrive pairs it.</p>
          )}
        </section>
      )}
      {classic && !problem && (
        <section>
          <h3>Nearby, not paired yet</h3>
          <DeviceList devices={unpaired} onPick={(d) => use('classic', d)} />
          {unpaired.length === 0 && (
            <p className="soft">
              {hasSearched
                ? 'Nothing found. Check that the adapter is plugged in, the ignition is on, and Location is on in Android’s settings. Then open this again.'
                : 'Searching.'}
            </p>
          )}
        </section>
      )}
      {native && !(classic && problem) && (
        <section>
          <h3>{classic ? 'Nearby, Bluetooth LE' : 'Nearby'}</h3>
          <DeviceList devices={nearby} onPick={(d) => use('ble', d)} />
          {scanProblem && <p className="problem">{scanProblem}</p>}
          {nearby.length === 0 && !scanProblem && (
            <p className="soft">
              Searching.{!classic && ' There is no need to pair the adapter in iPhone Settings first.'}
            </p>
          )}
        </section>
      )}
      {!native && (
        <button className="primary wide" onClick={() => void pickInBrowser()}>
          Choose adapter
        </button>
      )}
    </Dialog>
  );
}

function DeviceList({ devices, onPick }: { devices: FoundDevice[]; onPick: (device: FoundDevice) => void }) {
  return (
    <ul className="devices">
      {devices.map((device) => (
        <li key={device.id}>
          <button onClick={() => onPick(device)}>
            <span>{device.name}</span>
            {device.likely && <small>Looks like an OBD adapter</small>}
          </button>
        </li>
      ))}
    </ul>
  );
}
