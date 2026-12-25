import { useId, useState, type ReactNode } from 'react';
import type { Model } from '../model';
import { hasName } from '../track/cars';
import type { Face } from './face';
import { Choice, Dialog, Setting } from './parts';

const HAIR_COLOURS: [string, string][] = [['#17120f', 'Black'], ['#3b2a20', 'Dark brown'], ['#7a4a2a', 'Brown'], ['#a8432a', 'Red'], ['#d9b36b', 'Fair'], ['#a9a7a4', 'Grey']];
const CARS: [string, string][] = [['#c9d0d6', 'Silver'], ['#f4f6f7', 'White'], ['#2a2e33', 'Black'], ['#6d757c', 'Grey'], ['#2c66b8', 'Blue'], ['#b3202a', 'Red'], ['#2f7d5b', 'Green'], ['#e0a526', 'Yellow']];
const SKINS: [string, string][] = [['#f6d7bd', 'Skin 1'], ['#e8bd98', 'Skin 2'], ['#d9a47c', 'Skin 3'], ['#b97f56', 'Skin 4'], ['#8d5a3a', 'Skin 5'], ['#5c3826', 'Skin 6']];

/** Gear teeth, drawn once. */
export const GEAR = (() => {
  const teeth = 16;
  const points: string[] = [];
  for (let i = 0; i < teeth; i++) {
    for (const [offset, r] of [[-0.3, 88], [-0.19, 98], [0.19, 98], [0.3, 88]] as const) {
      const a = ((i + offset) / teeth) * 2 * Math.PI;
      points.push(`${(r * Math.sin(a)).toFixed(1)} ${(-r * Math.cos(a)).toFixed(1)}`);
    }
  }
  return `M${points.join('L')}ZM0 -81A81 81 0 1 0 0 81A81 81 0 1 0 0 -81Z`;
})();

const HAIR: Record<Face['hair'], string> = {
  none: '',
  short: 'M-21.5 0C-25 -24 -16 -34 0 -34S25 -24 21.5 0C20 -9 17 -15 12 -18C4 -15 -5 -15 -12 -18C-17 -15 -20 -9 -21.5 0Z',
  swept: 'M-21.5 0C-26 -20 -20 -32 -9 -34C2 -42 20 -37 23 -25C25 -16 23 -8 21.5 0C20 -9 18 -13 15 -17C4 -11 -6 -13 -13 -20C-18 -15 -20 -9 -21.5 0Z',
  curly: [[-21, -5, 5.5], [-20, -15, 8], [-13, -25, 9], [-2, -30, 10], [10, -27, 9], [19, -17, 8.5], [21, -6, 5.5]].map(([x, y, r]) => `M${x! - r!} ${y}a${r} ${r} 0 1 0 ${r! * 2} 0a${r} ${r} 0 1 0 ${-r! * 2} 0Z`).join(''),
  long: 'M-21.5 0C-25 -24 -16 -35 0 -35S25 -24 21.5 0C20 -10 13 -18 0 -21C-13 -18 -20 -10 -21.5 0Z',
};

function Engineer({ face }: { face: Face }) {
  const { hair, hairColour, beard, glasses, skin, helmet } = face;
  return (
    <>
      {hair === 'long' && <path d="M-26 28C-32 -8 -27 -35 0 -35S32 -8 26 28C20 33 -20 33 -26 28Z" fill={hairColour} />}
      <path d="M-62 74C-62 44 -40 34 -14 29L14 29C40 34 62 44 62 74Z" fill="var(--zone)" />
      <path d="M-28 33L-20 74H20L28 33L19 31L14 50H-14L-19 31Z" fill="#26303a" />
      <circle cx={-15.5} cy={52} r={2.6} fill="#d8dee3" />
      <circle cx={15.5} cy={52} r={2.6} fill="#d8dee3" />
      <path d="M-9 16H9V30Q0 38 -9 30Z" fill={skin} />
      <path d="M-9 21Q0 29 9 21V26Q0 33 -9 26Z" fill="#000" fillOpacity={0.16} />
      <g className="badge-head">
        <circle cx={-21} cy={1} r={4.6} fill={skin} />
        <circle cx={21} cy={1} r={4.6} fill={skin} />
        <rect x={-20.5} y={-27} width={41} height={52} rx={20} fill={skin} />
        {(beard === 'full' || beard === 'stubble') && <path d="M-20.5 0C-21 19 -13 27 0 27S21 19 20.5 0C19 7 15 9 10 7.5C5 5.5 -5 5.5 -10 7.5C-15 9 -19 7 -20.5 0Z" fill={hairColour} fillOpacity={beard === 'full' ? 1 : 0.32} />}
        {beard === 'moustache' && <path d="M-10 10.5C-7 5 -2 5.5 0 7.5C2 5.5 7 5 10 10.5C6 10.5 3 11.5 0 10C-3 11.5 -6 10.5 -10 10.5Z" fill={hairColour} />}
        <path d="M-6.5 13Q0 18.5 6.5 13" fill="none" stroke={beard === 'full' ? '#f4e6da' : '#000'} strokeOpacity={beard === 'full' ? 0.9 : 0.55} strokeWidth={2} strokeLinecap="round" />
        <path d="M-12 -8.5Q-8 -11 -4.5 -9M12 -8.5Q8 -11 4.5 -9" fill="none" stroke={hairColour} strokeWidth={2.2} strokeLinecap="round" />
        <g className="badge-eyes" fill="#1b1512">
          <circle cx={-8} cy={-1.5} r={2.5} />
          <circle cx={8} cy={-1.5} r={2.5} />
        </g>
        {glasses !== 'none' && (
          <g fill="#fff" fillOpacity={0.16} stroke="#1b1512" strokeWidth={1.8}>
            {glasses === 'round' ? <path d="M-15.5 -1.5a7.3 7.3 0 1 0 14.6 0a7.3 7.3 0 1 0 -14.6 0ZM.9 -1.5a7.3 7.3 0 1 0 14.6 0a7.3 7.3 0 1 0 -14.6 0Z" /> : <path d="M-13.5 -7.5h10q2 0 2 2v6q0 4 -4 4h-6q-4 0 -4 -4v-6q0 -2 2 -2ZM3.5 -7.5h10q2 0 2 2v6q0 4 -4 4h-6q-4 0 -4 -4v-6q0 -2 2 -2Z" />}
            <path d="M-1.4 -3Q0 -4.4 1.4 -3M-15.5 -3L-20 -4M15.5 -3L20 -4" fill="none" />
          </g>
        )}
        {hair !== 'none' && <path d={HAIR[hair]} fill={hairColour} />}
        {helmet && (
          <>
            <path d="M-27 -14C-27 -33 -16 -43 0 -43S27 -33 27 -14Z" fill="var(--trace)" />
            <path d="M-27 -14C-27 -33 -16 -43 0 -43C-10 -40 -17 -30 -17 -14Z" fill="#fff" fillOpacity={0.22} />
            <rect x={-5} y={-46} width={10} height={31} rx={5} fill="var(--trace)" stroke="#000" strokeOpacity={0.22} strokeWidth={1.4} />
            <rect x={-32} y={-17} width={64} height={6.5} rx={3.2} fill="var(--trace)" stroke="#000" strokeOpacity={0.22} strokeWidth={1.4} />
          </>
        )}
      </g>
    </>
  );
}

interface Shape {
  /** Half widths: across the wings, at the foot of the windscreen, and at the roof. */
  wings: number;
  waist: number;
  roof: number;
  /** Heights, downwards: the roof, and the foot of the windscreen. */
  top: number;
  sill: number;
  lamps: 'swept' | 'slim' | 'box';
  grille: 'small' | 'wide' | 'tall';
  rails?: boolean;
}

const SHAPES: Record<Face['body'], Shape> = {
  hatchback: { wings: 46, waist: 37, roof: 28, top: 1, sill: 26.5, lamps: 'swept', grille: 'small' },
  saloon: { wings: 50, waist: 38, roof: 27, top: 7, sill: 28, lamps: 'slim', grille: 'wide' },
  estate: { wings: 48, waist: 39, roof: 32, top: 4, sill: 28, lamps: 'swept', grille: 'wide', rails: true },
  suv: { wings: 48, waist: 42, roof: 36, top: 2, sill: 22, lamps: 'box', grille: 'tall', rails: true },
  coupe: { wings: 53, waist: 38, roof: 24, top: 14, sill: 31, lamps: 'slim', grille: 'wide' },
  van: { wings: 43, waist: 41, roof: 39, top: 0, sill: 29, lamps: 'box', grille: 'wide' },
};

/** The car from the front. Its body shape sets the proportions, the lamps and the grille. */
export function Car({ body, colour }: { body: Face['body']; colour: string }) {
  const { wings: w, waist: k, roof: r, top: t, sill: y, lamps, grille, rails } = SHAPES[body];
  const both = (part: ReactNode) => (
    <>
      {part}
      <g transform="scale(-1 1)">{part}</g>
    </>
  );
  const glass = k - 5;
  return (
    <g className="badge-car">
      {both(<rect x={4 - w} y={50} width={12} height={13} rx={3} fill="#15181b" />)}
      {both(<path d={`M${-k} ${y}l-8 -4q-5 -1 -4 3q1 4 7 4z`} fill={colour} stroke="#000" strokeOpacity={0.25} />)}
      {rails && both(<path d={`M${8 - r} ${t + 1}v-3h9v3`} fill="none" stroke="#3a4249" strokeWidth={1.8} />)}
      <path
        d={`M${-w} 57V${y + 10.5}C${-w} ${y + 4.5} ${3 - w} ${y + 1.5} ${-k} ${y}L${-r} ${t + 7}C${2 - r} ${t + 2.5} ${6 - r} ${t} ${12 - r} ${t}H${r - 12}C${r - 6} ${t} ${r - 2} ${t + 2.5} ${r} ${t + 7}L${k} ${y}C${w - 3} ${y + 1.5} ${w} ${y + 4.5} ${w} ${y + 10.5}V57Q${w} 59 ${w - 3} 59H${3 - w}Q${-w} 59 ${-w} 57Z`}
        fill={colour}
        stroke="#000"
        strokeOpacity={0.28}
        strokeWidth={1.2}
      />
      <path d={`M${-glass} ${y - 1.5}L${3.5 - r} ${t + 8}C${4.5 - r} ${t + 5.5} ${6.5 - r} ${t + 4.5} ${10 - r} ${t + 4.5}H${r - 10}C${r - 6.5} ${t + 4.5} ${r - 4.5} ${t + 5.5} ${r - 3.5} ${t + 8}L${glass} ${y - 1.5}Q0 ${y - 5} ${-glass} ${y - 1.5}Z`} fill="#1d2a34" />
      <path d={`M${-glass * 0.62} ${y - 3}L${-r * 0.42} ${t + 4.5}H${-r * 0.08}L${-glass * 0.28} ${y - 3.2}Z`} fill="#fff" fillOpacity={0.18} />
      <path d={`M${-k} ${y + 2.5}Q0 ${y - 3} ${k} ${y + 2.5}`} fill="none" stroke="#000" strokeOpacity={0.22} strokeWidth={1.2} />
      {both(
        lamps === 'box' ? (
          <>
            <rect x={2.5 - w} y={y + 6} width={15} height={10} rx={2.5} fill="#26313a" />
            <rect className="badge-lamp" x={4.3 - w} y={y + 7.8} width={11.4} height={6.4} rx={1.8} fill="#fff3d0" />
          </>
        ) : (
          <g transform={`translate(${46 - w} ${y + (lamps === 'slim' ? 10 : 9.5)}) scale(1 ${lamps === 'slim' ? 0.68 : 1})`}>
            <path d="M-43.5 -3C-37 -5.5 -29 -3.5 -22 3C-28 6.5 -39 6 -43.5 3.5Z" fill="#26313a" />
            <path className="badge-lamp" d="M-41.5 -1.7C-36 -3.4 -30 -2 -25 2.6C-30 4.8 -38 4.4 -41.5 2.3Z" fill="#fff3d0" />
          </g>
        ),
      )}
      {grille === 'small' && <rect x={-16} y={y + 9.5} width={32} height={5} rx={2.5} fill="#1a2025" />}
      {grille === 'wide' && <path d={`M-21 ${y + 8.5}H21L17 ${y + 15}H-17Z`} fill="#1a2025" />}
      {grille === 'tall' && <path d={`M-20 ${y + 6}h40v13h-40zM-10 ${y + 6}v13M0 ${y + 6}v13M10 ${y + 6}v13`} fill="#1a2025" stroke="#8a949c" strokeWidth={1.3} />}
      <rect x={-28} y={48} width={56} height={7.5} rx={3.7} fill="#1a2025" />
      <rect x={-12} y={46.5} width={24} height={6.5} rx={1.5} fill="#f6f4ee" stroke="#000" strokeOpacity={0.3} strokeWidth={0.8} />
    </g>
  );
}

/** The logo: the driver behind their car, inside a rev counter with a gear for a rim. */
export function Badge({ face }: { face: Face }) {
  const clip = useId();
  const arc = 'M-62.4 36A72 72 0 1 1 62.4 36';
  return (
    <span className="badge-logo" aria-hidden="true">
      <svg viewBox="-100 -100 200 200" className="badge-gear">
        <path d={GEAR} fillRule="evenodd" />
      </svg>
      <svg viewBox="-100 -100 200 200">
        <clipPath id={clip}>
          <circle r={62} />
        </clipPath>
        <circle r={62} className="badge-back" />
        <g clipPath={`url(#${clip})`}>
          <g transform="translate(0 -9) scale(1.14)">
            <Engineer face={face} />
          </g>
        </g>
        <path className="badge-ring" d={arc} strokeWidth={4} />
        <path className="badge-ring badge-sweep" d={arc} pathLength={1} strokeWidth={4} />
        <g className="badge-point">
          <circle cy={-72} r={5.5} />
        </g>
        <g transform="translate(0 20) scale(1.12)">
          <Car body={face.body} colour={face.car} />
        </g>
      </svg>
    </span>
  );
}

/** The start of the app: the badge, which opens its own editor, and the name. */
export function Logo({ model }: { model: Model }) {
  const [open, setOpen] = useState(false);
  const { driver, face } = model.settings;
  const car = hasName(model.car) ? model.car.name : null;
  return (
    <>
      <button className="logo" onClick={() => setOpen(true)} aria-label="Change the driver and car in the logo">
        <Badge face={face} />
      </button>
      <h1 className="wordmark">
        <b>Rift</b>Drive
      </h1>
      {(driver || car) && <p className="owner">{driver ? `${driver}’s ${car ?? 'car'}` : car}</p>}
      {open && <FaceEditor model={model} onClose={() => setOpen(false)} />}
    </>
  );
}

function FaceEditor({ model, onClose }: { model: Model; onClose: () => void }) {
  const face = model.settings.face;
  const set = (changes: Partial<Face>) => model.change({ face: { ...face, ...changes } });
  return (
    <Dialog title="Who’s driving?" onClose={onClose}>
      <div className="face-preview">
        <Badge face={face} />
      </div>
      <label>
        Your name
        <input autoComplete="off" maxLength={24} defaultValue={model.settings.driver} onChange={(event) => model.change({ driver: event.target.value.trim() })} />
      </label>
      <Setting name="Car">
        <Choice label="Car" value={face.body} options={[['hatchback', 'Hatchback'], ['saloon', 'Saloon'], ['estate', 'Estate'], ['suv', 'SUV'], ['coupe', 'Coupé'], ['van', 'Van']]} onChange={(body) => set({ body })} />
      </Setting>
      <Setting name="Car colour">
        <Dots label="Car colour" colours={CARS} value={face.car} onChange={(car) => set({ car })} />
      </Setting>
      <Setting name="Hair">
        <Choice label="Hair" value={face.hair} options={[['short', 'Short'], ['swept', 'Swept'], ['curly', 'Curly'], ['long', 'Long'], ['none', 'None']]} onChange={(hair) => set({ hair })} />
      </Setting>
      <Setting name="Beard">
        <Choice label="Beard" value={face.beard} options={[['none', 'None'], ['stubble', 'Stubble'], ['moustache', 'Moustache'], ['full', 'Full']]} onChange={(beard) => set({ beard })} />
      </Setting>
      <Setting name="Glasses">
        <Choice label="Glasses" value={face.glasses} options={[['none', 'None'], ['round', 'Round'], ['square', 'Square']]} onChange={(glasses) => set({ glasses })} />
      </Setting>
      <Setting name="Helmet">
        <Choice label="Helmet" value={face.helmet ? 'on' : 'off'} options={[['on', 'On'], ['off', 'Off']]} onChange={(on) => set({ helmet: on === 'on' })} />
      </Setting>
      <Setting name="Hair colour">
        <Dots label="Hair colour" colours={HAIR_COLOURS} value={face.hairColour} onChange={(hairColour) => set({ hairColour })} />
      </Setting>
      <Setting name="Skin">
        <Dots label="Skin" colours={SKINS} value={face.skin} onChange={(skin) => set({ skin })} />
      </Setting>
      <p className="soft">Your name and this drawing stay on this device.</p>
    </Dialog>
  );
}

function Dots({ label, colours, value, onChange }: { label: string; colours: [string, string][]; value: string; onChange: (colour: string) => void }) {
  return (
    <div className="dots" role="group" aria-label={label}>
      {colours.map(([colour, name]) => (
        <button key={colour} aria-label={name} aria-pressed={colour === value} onClick={() => onChange(colour)}>
          <i style={{ background: colour }} />
        </button>
      ))}
    </div>
  );
}
