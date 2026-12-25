// Draws the app icon and start-up pictures from the logo in the app. Run on a Mac: bun design/make-icons.tsx
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Fragment, isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Car, GEAR } from '../src/ui/Badge';

// The ground, #1a100a, is also in capacitor.config.ts, LaunchScreen.storyboard and
// ic_launcher_background.xml.

const mark = (
  <>
    <path d={GEAR} fillRule="evenodd" fill="#a8795a" />
    <circle r={81} fill="#120c08" />
    <path d="M53.5 -48.2A72 72 0 0 1 62.4 36" fill="none" stroke="#4a3222" strokeWidth={9} strokeLinecap="round" />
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

/** The same logo as an Android drawing, which stays sharp at any size. `room` is as in `picture`, `dp` the size it is made for. */
function drawing(room: number, dp: number): string {
  const number = (n: number) => String(Math.round(n * 1000) / 1000);
  const shape = (d: string, p: Record<string, any>) => {
    const has = (paint: unknown) => typeof paint === 'string' && paint !== 'none';
    // A shape without a colour is black in SVG and invisible on Android.
    if (!has(p.fill) && !has(p.stroke)) throw new Error(`No colour for ${d}`);
    return `<path android:pathData="${d}"${has(p.fill) ? ` android:fillColor="${p.fill}" android:fillAlpha="${p.fillOpacity ?? 1}"` : ''}${has(p.stroke) ? ` android:strokeColor="${p.stroke}" android:strokeAlpha="${p.strokeOpacity ?? 1}" android:strokeWidth="${p.strokeWidth ?? 1}" android:strokeLineCap="${p.strokeLinecap ?? 'butt'}"` : ''}/>`;
  };
  const walk = (node: ReactNode): string => {
    if (Array.isArray(node)) return node.map(walk).join('');
    if (!isValidElement<Record<string, any>>(node)) return '';
    const { type, props: p } = node;
    if (typeof type === 'function') return walk((type as (props: unknown) => ReactNode)(p));
    if (type === Fragment) return walk(p.children);
    if (type === 'path') return shape(p.d, p);
    if (type === 'circle') {
      const [x, y, r] = [p.cx ?? 0, p.cy ?? 0, p.r];
      return shape(`M${number(x - r)} ${number(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`, p);
    }
    if (type === 'rect') {
      const [w, h] = [p.width, p.height];
      const r = Math.min(p.rx ?? 0, w / 2, h / 2);
      const corner = (x: number, y: number) => `a${number(r)} ${number(r)} 0 0 1 ${number(x)} ${number(y)}`;
      return shape(`M${number(p.x + r)} ${number(p.y)}h${number(w - 2 * r)}${corner(r, r)}v${number(h - 2 * r)}${corner(-r, r)}h${number(2 * r - w)}${corner(-r, -r)}v${number(2 * r - h)}${corner(r, -r)}Z`, p);
    }
    if (type === 'g') {
      const [, x = 0, y = 0] = /translate\((\S+) (\S+)\)/.exec(p.transform ?? '') ?? [];
      const [, sx = 1, sy = sx] = /scale\(([^\s)]+)(?: ([^)]+))?\)/.exec(p.transform ?? '') ?? [];
      return `<group android:translateX="${x}" android:translateY="${y}" android:scaleX="${sx}" android:scaleY="${sy}">${walk(p.children)}</group>`;
    }
    throw new Error(`Cannot draw <${String(type)}> on Android`);
  };
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Made by design/make-icons.tsx -->
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="${dp}dp" android:height="${dp}dp" android:viewportWidth="200" android:viewportHeight="200">
  <group android:translateX="100" android:translateY="100" android:scaleX="${room}" android:scaleY="${room}">${walk(mark)}</group>
</vector>
`;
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
// Drawn at exactly the size it is shown, so the iPhone has nothing to stretch or shrink.
mkdirSync(`${IOS}LaunchLogo.imageset`, { recursive: true });
draw('launch', picture(1), [1, 2, 3].map((x) => [`${IOS}LaunchLogo.imageset/launch-logo@${x}x.png`, 176 * x]));

// Android crops these to a circle, so the logo keeps to the middle.
writeFileSync('android/app/src/main/res/drawable/ic_launcher_foreground.xml', drawing(0.6, 108));
writeFileSync('android/app/src/main/res/drawable/splash_logo.xml', drawing(0.62, 288));

const { exitCode, stderr } = Bun.spawnSync(['swift', join(import.meta.dir, 'render.swift'), ...jobs]);
if (exitCode !== 0) throw new Error(stderr.toString());
console.log(`Drew ${jobs.length / 3} pictures`);
