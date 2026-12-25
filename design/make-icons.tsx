// Draws the app icon and start-up pictures from the logo in the app. Run on a Mac: bun design/make-icons.tsx
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Car, GEAR } from '../src/ui/Badge';

const ARC = 'M-62.4 36A72 72 0 1 1 62.4 36';

const mark = (
  <>
    <path d={GEAR} fillRule="evenodd" fill="#a8795a" />
    <circle r={81} fill="#120c08" />
    <path d={ARC} fill="none" stroke="#4a3222" strokeWidth={9} strokeLinecap="round" />
    <path d="M-62.4 36A72 72 0 0 1 53.5 -48.2" fill="none" stroke="#ffb57e" strokeWidth={9} strokeLinecap="round" />
    <circle cx={53.5} cy={-48.2} r={8.5} fill="#f7f1ea" />
    <g transform="translate(0 -30) scale(1.3)">
      <Car body="hatchback" colour="#c9d0d6" />
    </g>
  </>
);

/** `room` is how much of the picture the logo fills. */
function picture(room: number, ground?: ReactNode) {
  return renderToStaticMarkup(
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200" width={1024} height={1024}>
      <defs>
        <radialGradient id="glow" cx="0" cy="0" r="125" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#7a4a2b" />
          <stop offset="1" stopColor="#1a100a" />
        </radialGradient>
      </defs>
      {ground}
      <g transform={`scale(${room})`}>{mark}</g>
    </svg>,
  );
}

const dir = mkdtempSync(join(tmpdir(), 'icons-'));
const jobs: string[] = [];
function draw(name: string, svg: string, files: [string, number][]) {
  const file = join(dir, `${name}.svg`);
  writeFileSync(file, svg);
  for (const [path, size] of files) jobs.push(file, path, String(size));
}

const RES = 'android/app/src/main/res/mipmap-';
const DENSITIES: [string, number][] = [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]];
const IOS = 'ios/App/App/Assets.xcassets/';

draw('square', picture(0.86, <rect data-solid="" x={-100} y={-100} width={200} height={200} fill="url(#glow)" />), [
  [`${IOS}AppIcon.appiconset/AppIcon-512@2x.png`, 1024],
  ['public/icon.png', 256],
  ...DENSITIES.map(([d, x]): [string, number] => [`${RES}${d}/ic_launcher.png`, 48 * x]),
]);
draw('round', picture(0.84, <circle r={100} fill="url(#glow)" />), DENSITIES.map(([d, x]) => [`${RES}${d}/ic_launcher_round.png`, 48 * x]));
// Android crops this one to a shape of its own, so the logo keeps to the middle.
draw('foreground', picture(0.6), DENSITIES.map(([d, x]) => [`${RES}${d}/ic_launcher_foreground.png`, 108 * x]));
draw('splash', picture(0.13, <rect data-solid="" x={-100} y={-100} width={200} height={200} fill="#080706" />), ['', '-1', '-2'].map((n) => [`${IOS}Splash.imageset/splash-2732x2732${n}.png`, 2732]));

const { exitCode, stderr } = Bun.spawnSync(['swift', join(import.meta.dir, 'render.swift'), ...jobs]);
if (exitCode !== 0) throw new Error(stderr.toString());
console.log(`Drew ${jobs.length / 3} pictures`);
