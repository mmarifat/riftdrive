import type { HomeScreenPlugin, InstalledApp, Launcher, Music } from '../src/launcher';

/** Apps as Android head units list them, in no order. */
export const HEAD_UNIT_APPS: InstalledApp[] = [
  ['com.syu.settings/.Main', 'Car settings'], ['com.google.android.youtube/.app.honeycomb.Shell$HomeActivity', 'YouTube'], ['com.syu.bt/.BtMain', 'Bluetooth'],
  ['com.syu.radio/.Launch', 'Radio'], ['com.android.chrome/com.google.android.apps.chrome.Main', 'Chrome'], ['com.google.android.apps.maps/com.google.android.maps.MapsActivity', 'Maps'],
  ['com.android.settings/.Settings', 'Settings'], ['com.syu.music/.MainActivity', 'Music'], ['com.spotify.music/.MainActivity', 'Spotify'], ['com.android.vending/.AssetBrowserActivity', 'Play Store'],
  ['com.zjinnova.zlink/.main.view.MainActivity', 'ZLINK5'], ['com.syu.video/.VideoActivity', 'Video'], ['com.waze/.FreeMapAppActivity', 'Waze'], ['com.estrongs.android.pop/.view.FileExplorerActivity', 'File manager'],
  ['com.syu.dvr/.Main', 'Front camera'], ['com.syu.eq/.Main', 'Equaliser'],
].map(([id, name]) => ({ id: id!, name: name!, isBuiltIn: /^com\.(syu|google|android)\./.test(id!) }));

const SONG: Music = { playing: true, title: 'A made-up song with quite a long title', artist: 'The Example Band', owner: 'com.spotify.music' };

/** Stands in for HomeScreenPlugin.java. */
export function fakeAndroid({ isHome = true, canSeeMusic = true, apps = HEAD_UNIT_APPS, music = SONG as Music | null } = {}) {
  const listeners = new Map<string, (event?: unknown) => void>();
  const state = { isHome, isOffered: isHome, canSeeMusic, is24Hour: true };
  const calls: string[] = [];
  const plugin: HomeScreenPlugin = {
    state: async () => ({ ...state }),
    becomeHome: async () => void (calls.push('becomeHome'), (state.isOffered = true)),
    chooseHome: async () => void calls.push('chooseHome'),
    leaveHome: async () => void (calls.push('leaveHome'), (state.isHome = state.isOffered = false)),
    apps: async () => ({ apps: [...apps] }),
    icon: async ({ id }) => {
      const hue = [...id].reduce((sum, c) => sum + c.charCodeAt(0) * 7, 0) % 360;
      const name = apps.find((a) => a.id === id)!.name;
      return { image: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><circle cx="24" cy="24" r="23" fill="hsl(${hue} 60% 45%)"/><text x="24" y="32" font-size="22" font-family="sans-serif" fill="#fff" text-anchor="middle">${name[0]}</text></svg>`)}` };
    },
    open: async ({ id }) => {
      if (!apps.some((a) => a.id === id)) throw new Error('That app could not be opened.');
      calls.push(`open ${id}`);
    },
    music: async () => listeners.get('music')?.(canSeeMusic && music ? music : { playing: false }),
    control: async ({ action }) => void calls.push(action),
    askMusicAccess: async () => void calls.push('askMusicAccess'),
    musicDetails: async () => ({ text: 'Android 6.0 (23), 8227L_demo\nBluetooth apps:\n  com.syu.bt 1.0\nMusic service: none\nSong messages: 2\n  com.syu.bt.MUSIC_INFO [bt_state, position]\nOther messages: 1\n  com.syu.bt.report [state]\nCould announce: 3 about music, 41 others\n  com.syu.bt.MUSIC_INFO\n  com.syu.bt.MUSIC_PLAY_STATE\n  com.syu.bt.TRACK_CHANGED\nRemote control: yes\nPlayers: none' }),
    addListener: async (event: string, listener: (event?: any) => void) => {
      listeners.set(event, listener);
      return { remove: async () => void listeners.delete(event) };
    },
  };
  return { plugin, calls, state, send: (event: string, data?: unknown) => listeners.get(event)?.(data) };
}

/** Puts the app in a browser tab on a pretend head unit. */
export async function actAsHeadUnit(launcher: Launcher, options?: Parameters<typeof fakeAndroid>[0]) {
  const fake = fakeAndroid(options);
  (launcher as unknown as { plugin: HomeScreenPlugin }).plugin = fake.plugin;
  await launcher.start();
  return fake;
}
