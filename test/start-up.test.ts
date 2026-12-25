import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');
const RES = 'android/app/src/main/res/';
const IOS = 'ios/App/App/';

describe('the start-up picture', () => {
  test('is drawn from shapes on Android, so no screen has to stretch it', () => {
    expect(read(`${RES}values/styles.xml`)).toContain('windowSplashScreenAnimatedIcon">@drawable/splash_logo<');
    const logo = read(`${RES}drawable/splash_logo.xml`);
    expect(logo).toContain('<vector');
    // Android 6 cannot read these numbers and would stop the app at the start.
    expect(logo).not.toMatch(/\de[-+]?\d|NaN|undefined|Infinity/);
    expect(readdirSync(RES).filter((folder) => folder.startsWith('mipmap-') && readdirSync(RES + folder).some((file) => file.includes('foreground')))).toEqual([]);
  });

  test('has the exact size the iPhone shows it at', () => {
    const [, size] = /<image name="LaunchLogo" width="(\d+)"/.exec(read(`${IOS}Base.lproj/LaunchScreen.storyboard`))!;
    expect(read(`${IOS}Base.lproj/LaunchScreen.storyboard`)).toContain('contentMode="center"');
    for (const scale of [1, 2, 3]) {
      const png = readFileSync(`${IOS}Assets.xcassets/LaunchLogo.imageset/launch-logo@${scale}x.png`);
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([Number(size) * scale, Number(size) * scale]);
    }
  });

  test('has the same ground on both devices', () => {
    const ground = '#1a100a';
    expect(read('design/make-icons.tsx')).toContain(ground);
    expect(read('capacitor.config.ts')).toContain(`backgroundColor: '${ground}'`);
    expect(read(`${RES}values/ic_launcher_background.xml`).toLowerCase()).toContain(`>${ground}<`);
    const [, ...parts] = /<color key="backgroundColor" red="([\d.]+)" green="([\d.]+)" blue="([\d.]+)"/.exec(read(`${IOS}Base.lproj/LaunchScreen.storyboard`))!;
    expect(`#${parts.map((part) => Math.round(Number(part) * 255).toString(16).padStart(2, '0')).join('')}`).toBe(ground);
  });
});
