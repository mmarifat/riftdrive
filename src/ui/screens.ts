export type Screen = 'home' | 'drive' | 'codes' | 'trips' | 'care' | 'setup';
export type Entry = { id: Screen; label: string; icon?: 'car' };

export const SCREENS: Entry[] = [
  { id: 'drive', label: 'Drive' },
  { id: 'codes', label: 'Health' },
  { id: 'trips', label: 'Trips' },
  { id: 'care', label: 'Care' },
  { id: 'setup', label: 'Setup' },
];

export const isAboutCar = (screen: Screen): boolean => screen !== 'home' && screen !== 'setup';

/**
 * What the sidebar offers. As a head unit's home screen without the adapter, the app is only a home screen:
 * one button leads to the car's saved records, and its screens are listed once that is open.
 */
export function entriesFor({ isHome, isLinked, isCarOpen }: { isHome: boolean; isLinked: boolean; isCarOpen: boolean }): Entry[] {
  if (!isHome) return SCREENS;
  const home: Entry = { id: 'home', label: 'Home' };
  if (isLinked || isCarOpen) return [home, ...SCREENS];
  return [home, { id: 'drive', label: 'Your car', icon: 'car' }, SCREENS.at(-1)!];
}
