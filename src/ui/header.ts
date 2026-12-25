import { Capacitor, registerPlugin } from '@capacitor/core';

/** See HeaderPlugin.java. */
interface HeaderPlugin {
  paint(options: { color: string; isLight: boolean; isHidden: boolean }): Promise<void>;
}
const plugin = registerPlugin<HeaderPlugin>('Header');

/** Gives the bar with Android's clock the colour of the app below it, or puts it away. */
export function paintHeader(color: string, isLight: boolean, isHidden: boolean): void {
  if (Capacitor.getPlatform() === 'android') plugin.paint({ color, isLight, isHidden }).catch(() => {});
}
