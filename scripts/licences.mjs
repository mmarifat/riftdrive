// Writes public/licences.txt, which the app shows under Setup: every library inside the app, with its licence.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const packages = new Map();

function add(name) {
  if (packages.has(name) || !existsSync(new URL(`node_modules/${name}/package.json`, root))) return;
  const { version, license, dependencies = {} } = JSON.parse(read(`node_modules/${name}/package.json`));
  const file = readdirSync(new URL(`node_modules/${name}/`, root)).find((f) => /^licen[cs]e/i.test(f));
  if (!file) throw new Error(`${name} has no licence file. Check it by hand.`);
  packages.set(name, { version, license, text: read(`node_modules/${name}/${file}`).trim() });
  Object.keys(dependencies).forEach(add);
}
Object.keys(JSON.parse(read('package.json')).dependencies).forEach(add);

const apache = read('node_modules/typescript/LICENSE').trim();
if (!/Apache License\s+Version 2\.0/.test(apache)) throw new Error('The Apache licence text has moved.');

const parts = [
  `RiftDrive\n\n${read('LICENSE').trim()}`,
  ...[...packages].sort(([a], [b]) => a.localeCompare(b)).map(([name, p]) => `${name} ${p.version} (${p.license})\n\n${p.text}`),
  `Ionic file system libraries for Android and iOS (MIT)\n\n${packages.get('@capacitor/filesystem').text}`,
  `AndroidX, Kotlin, kotlinx.coroutines, Guava ListenableFuture, JSpecify and Apache Cordova, in the Android app (Apache-2.0)\n\n${apache}`,
];
writeFileSync(new URL('public/licences.txt', root), `${parts.join(`\n\n${'-'.repeat(40)}\n\n`)}\n`);
console.log(`${packages.size} libraries listed in public/licences.txt`);
