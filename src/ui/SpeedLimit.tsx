import { useEffect, useState } from 'react';
import type { Model } from '../model';
import { listVoices, speakSpeed, speedBeep, type Voice } from '../sound';
import { fromShown, speedUnit, toShown } from './format';
import { Choice, Dialog, Setting } from './parts';

/** A road sign showing the speed to warn above. Tapping it changes the speed. */
export function SignButton({ value, unit, onClick }: { value: number; unit: string; onClick: () => void }) {
  return (
    <button className="sign-button" onClick={onClick} aria-label={`Speed warning above ${value} ${unit}. Change it`}>
      <Sign value={value} size={56} />
    </button>
  );
}

function Sign({ value, size = 46 }: { value: number | null; size?: number }) {
  return (
    <svg className="sign" data-off={value === null || undefined} width={size} height={size} viewBox="0 0 46 46" aria-hidden="true">
      <circle cx="23" cy="23" r="19.5" />
      <text x="23" y="24" dy="0.34em" data-long={(value ?? 0) >= 100 || undefined}>
        {value ?? 'Off'}
      </text>
    </svg>
  );
}

export function SetLimit({ model, onClose }: { model: Model; onClose: () => void }) {
  const s = model.settings;
  const shown = s.speedLimit === null ? null : Math.round(toShown(s.speedLimit, s));
  const choices = s.distance === 'mi' ? [20, 30, 40, 50, 60, 70] : [30, 50, 60, 80, 100, 120];
  const set = (value: number | null) => model.setSpeedLimit(value === null ? null : fromShown(value, s));
  // The first tap from Off starts at a common limit.
  const step = (by: number) => set(shown === null ? choices[1]! : Math.min(Math.max(shown + by, 5), 250));
  const steps = (by: number[]) =>
    by.map((n) => (
      <button key={n} className="secondary" onClick={() => step(n)} aria-label={`${Math.abs(n)} ${n < 0 ? 'lower' : 'higher'}`}>
        {n < 0 ? '−' : '+'}
        {Math.abs(n)}
      </button>
    ));
  return (
    <Dialog title="Speed warning" onClose={onClose}>
      <p>RiftDrive warns you and turns red when you go above this speed. It cannot slow the car down.</p>
      <div className="limit-step">
        {steps([-5, -1])}
        <Sign value={shown} size={100} />
        {steps([1, 5])}
      </div>
      <div className="limit-choices" role="group" aria-label={`Speed in ${speedUnit(s)}`}>
        {choices.map((n) => (
          <button key={n} className="secondary" aria-pressed={shown === n} onClick={() => set(n)}>
            {n}
          </button>
        ))}
      </div>
      <Setting name="Warn me with">
        <Choice label="Warn me with" value={s.speedAlert} options={[['voice', 'A voice'], ['beep', 'A beep']]} onChange={(speedAlert) => model.change({ speedAlert })} />
      </Setting>
      {s.speedAlert === 'voice' && <VoicePicker model={model} />}
      <div className="actions">
        <button className="primary" onClick={onClose}>
          Done
        </button>
        <button className="secondary" onClick={() => (s.speedAlert === 'voice' ? void speakSpeed(shown ?? choices[1]!, s.voice) : speedBeep())}>
          Hear it
        </button>
        <button className="quiet" disabled={shown === null} onClick={() => set(null)}>
          Turn off
        </button>
      </div>
      <p className="soft">
        In {speedUnit(s)}. The dashboard in most cars reads slightly high, so it can show a little more than RiftDrive when the warning sounds.
        {!s.sound && ' Sound for warnings is turned off under Setup, so you will only see it.'}
      </p>
      <p className="soft">
        {s.speedAlert === 'voice'
          ? 'The voice comes from this device and works offline. For the most natural one on an iPhone, download an Enhanced or Premium English voice under Accessibility in its Settings. RiftDrive then uses it by itself.'
          : 'On an iPhone, the silent switch also silences the beep.'}
      </p>
    </Dialog>
  );
}

/** Voices differ from device to device, so the list is asked for each time. */
function VoicePicker({ model }: { model: Model }) {
  const [voices, setVoices] = useState<Voice[]>([]);
  useEffect(() => {
    let gone = false;
    const load = () => void listVoices().then((found) => !gone && setVoices(found));
    load();
    // Browsers hand over the list a moment late.
    const later = setTimeout(load, 600);
    return () => {
      gone = true;
      clearTimeout(later);
    };
  }, []);
  if (voices.length < 2) return null;
  const { voice } = model.settings;
  const twice = new Set(voices.map((v) => v.name).filter((name, i, all) => all.indexOf(name) !== i));
  return (
    <Setting name="Voice">
      <select aria-label="Voice" value={voices.some((v) => v.voiceURI === voice) ? voice! : ''} onChange={(e) => model.change({ voice: e.target.value || null })}>
        <option value="">Best on this device</option>
        {voices.map((v, i) => (
          <option key={v.voiceURI} value={v.voiceURI}>
            {v.name}
            {twice.has(v.name) ? ` ${i + 1}` : ''}
          </option>
        ))}
      </select>
    </Setting>
  );
}
