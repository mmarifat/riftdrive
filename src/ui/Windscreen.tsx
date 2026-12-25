import { useEffect, useRef } from 'react';
import type { Model } from '../model';
import { revCounter } from '../track/cars';
import { speedUnit, toShown } from './format';

/** Mirrored, so its reflection in the windscreen reads the right way round. A touch anywhere closes it. */
export function Windscreen({ model, onClose }: { model: Model; onClose: () => void }) {
  const s = model.settings;
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const speed = model.live('speed');
  const rpm = model.live('rpm');
  return (
    <button ref={ref} className="windscreen" data-over={model.isSpeeding || undefined} onClick={onClose} aria-label="Windscreen view. Tap to close">
      <span className="windscreen-flip">
        <span className="windscreen-speed">{speed === undefined ? '–' : Math.round(toShown(speed, s))}</span>
        <span className="windscreen-unit">{speedUnit(s)}</span>
        <span className="windscreen-rpm" aria-hidden="true">
          <i style={{ width: `${Math.min((rpm ?? 0) / revCounter(model.car).top, 1) * 100}%` }} />
        </span>
      </span>
      <span className="windscreen-hint">Lay the screen flat under the windscreen, brightness up. Tap to close.</span>
    </button>
  );
}
