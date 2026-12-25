import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';

const PATHS = {
  drive: 'M4 17a8.5 8.5 0 1 1 16 0M12 14l4-5M12 14a1.4 1.4 0 1 0 .01 0',
  codes: 'M4 10h2l2-3h5l2 2h2v3h2v-2h1v7h-1v-2h-2l-2 3H8l-2-3H4zM11 10v3M11 15v.1',
  trips: 'M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7',
  care: 'M14.5 6.5a4 4 0 0 0-5.3 5.1L4 16.8 7.2 20l5.2-5.2a4 4 0 0 0 5.1-5.3l-2.6 2.6-2.4-.6-.6-2.4z',
  setup: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  sun: 'M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  moon: 'M20 14.2A8.3 8.3 0 0 1 9.8 4a8.3 8.3 0 1 0 10.2 10.2z',
  warning: 'M12 4l9 16H3zM12 10v4.5M12 17.2v.1',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  back: 'M14.5 5.5L8 12l6.5 6.5',
  close: 'M6 6l12 12M18 6L6 18',
  edit: 'M4.5 19.5l1-4.2L16 4.8l3.2 3.2L8.7 18.5zM13.6 7.2l3.2 3.2',
  menu: 'M4 7.5h16M4 12h16M4 16.5h16',
  car: 'M4.5 16.5v-4l2-5.7h11l2 5.7v4zM4.5 12.5h15M6 16.5v2.3M18 16.5v2.3M7.8 14.5h.6M15.6 14.5h.6',
  home: 'M4 11l8-6.5 8 6.5v8.5h-5.5V14h-5v5.5H4z',
  maps: 'M12 20.5s6.5-5.7 6.5-10.7a6.5 6.5 0 1 0-13 0c0 5 6.5 10.7 6.5 10.7zM14.4 9.8a2.4 2.4 0 1 1-4.8 0 2.4 2.4 0 0 1 4.8 0z',
  phone: 'M7 4h2.7l1.5 4-2 1.5a12 12 0 0 0 5.3 5.3l1.5-2 4 1.5V17a2.5 2.5 0 0 1-2.7 2.5A14.5 14.5 0 0 1 4.5 6.7 2.5 2.5 0 0 1 7 4z',
  radio: 'M4 9.5h16v10H4zM7 9.5l9.5-5M11 14.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM14.5 13H17M14.5 16H17',
  apps: 'M5 5h4.5v4.5H5zM14.5 5H19v4.5h-4.5zM5 14.5h4.5V19H5zM14.5 14.5H19V19h-4.5z',
  music: 'M9 17.5V6l10-2v11.5M9 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 15.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 6v12M15.5 6v12',
  next: 'M6 6v12l8.5-6zM18 6v12',
  previous: 'M18 6v12l-8.5-6zM6 6v12',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="dialog-body" tabIndex={-1} autoFocus>
        <header className="dialog-head">
          <h2>{title}</h2>
          <button className="icon-button" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function Choice<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
}) {
  return (
    <div className="choice" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** How much of its size a text keeps so that it and what stands beside it fit the room. */
export const fitting = (room: number, others: number, wide: number): number => (wide > 0 ? Math.min(Math.max((room - others - 8) / wide, 0.3), 1) : 1);

/** Large figures in cells of one width, so they stay put while they change. */
export function Figures({ value }: { value: number }) {
  const row = useRef<HTMLSpanElement>(null);
  const length = String(value).length;
  // The size follows the screen, but a device can enlarge all text. Beside a gauge or the music there is no room for that.
  useLayoutEffect(() => {
    const figures = row.current!;
    const line = figures.closest<HTMLElement>('[data-fit]');
    const room = line?.parentElement;
    if (!line || !room) return;
    const fit = () => {
      line.style.removeProperty('--fit');
      const wide = figures.getBoundingClientRect().width;
      const others = line.getBoundingClientRect().width - wide;
      line.style.setProperty('--fit', fitting(room.clientWidth, others, wide).toFixed(3));
    };
    const observer = new ResizeObserver(fit);
    observer.observe(room);
    // Also when the typeface arrives after the first drawing.
    observer.observe(figures);
    fit();
    return () => observer.disconnect();
  }, [length]);
  return (
    <span ref={row} className="figures-row" data-long={value >= 100 || undefined}>
      {[...String(value)].map((digit, i) => (
        <span key={i}>{digit}</span>
      ))}
    </span>
  );
}

export function Setting({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="setting">
      <span>{name}</span>
      {children}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}
