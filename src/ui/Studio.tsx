import type { Model } from '../model';
import { revCounter } from '../track/cars';
import { usualRpm } from '../track/ratio-map';
import { number, speedUnit, toShown } from './format';
import { Figures } from './parts';
import { SignButton } from './SpeedLimit';

const WAITING: Record<string, [title: string, text: string]> = {
  connecting: ['Connecting', 'Looking for your adapter.'],
  waiting: ['Turn the key', 'The adapter is ready. Switch the ignition on.'],
  retrying: ['Reconnecting', 'The adapter went quiet. Trying again by itself.'],
  live: ['One moment', 'Waiting for the first reading.'],
};

/** The speed, large enough to read at a glance, with the warning sign beside it. */
export function SpeedNow({ model, onLimit }: { model: Model; onLimit: () => void }) {
  const s = model.settings;
  const speed = model.live('speed');
  const top = model.recorder.open?.trip.maxSpeed;
  const [title, text] = WAITING[model.session?.state ?? 'connecting'] ?? WAITING.connecting!;
  return (
    <section className="speed-now" aria-label="Speed">
      {s.speedLimit !== null && <SignButton value={Math.round(toShown(s.speedLimit, s))} unit={speedUnit(s)} onClick={onLimit} />}
      {speed === undefined ? (
        <div className="speed-wait" role="status">
          <h1>{title}</h1>
          <p>{text}</p>
        </div>
      ) : (
        <>
          <strong data-fit>
            <Figures value={Math.round(toShown(speed, s))} />
          </strong>
          <p>
            {speedUnit(s)}
            {top !== undefined && top > 0 && <span>Top {Math.round(toShown(top, s))}</span>}
          </p>
        </>
      )}
      {s.speedLimit === null && (
        <button className="limit-off" onClick={onLimit}>
          Set a speed warning
        </button>
      )}
    </section>
  );
}

/** Engine speed as a needle on a fine line. The thicker part is what this car usually needs at this speed. */
export function Revs({ model }: { model: Model }) {
  const rpm = model.live('rpm');
  const speed = model.live('speed');
  const { top } = revCounter(model.car);
  const percent = (rpm: number): string => `${(Math.min(Math.max(rpm / top, 0), 1) * 100).toFixed(2)}%`;
  const usual = rpm === undefined || speed === undefined || speed < 5 ? null : usualRpm(model.records.map, speed);
  const word = !usual || rpm === undefined ? '' : rpm > usual[1] * 1.12 ? 'Higher than usual' : 'Usual for this speed';
  return (
    <section className="revs" aria-label="Engine speed">
      <div className="revs-line" aria-hidden="true">
        {usual && <i className="revs-usual" style={{ left: percent(usual[0]), right: `${100 - parseFloat(percent(usual[1]))}%` }} />}
        <div style={{ transform: `translateX(${percent(rpm ?? 0)})` }}>
          <i />
        </div>
      </div>
      <p>
        <span>
          {/* The last digit only flickers. */}
          <b>{rpm === undefined ? '–' : number(Math.round(rpm / 10) * 10)}</b> rpm
        </span>
        <span>{word}</span>
      </p>
    </section>
  );
}
