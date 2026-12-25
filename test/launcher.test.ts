import { describe, expect, test } from 'bun:test';
import { Launcher, musicApp, shortcutsOf, suggestShortcuts, type InstalledApp } from '../src/launcher';
import { Model } from '../src/model';
import { MemoryBackend } from '../src/store/backend';
import { fakeAndroid, HEAD_UNIT_APPS } from './fake-android';

(globalThis as { document?: unknown }).document ??= { addEventListener() {}, visibilityState: 'visible' };
const names = (apps: InstalledApp[]) => apps.map((a) => a.name);
const list = (...apps: [string, string][]): InstalledApp[] => apps.map(([id, name]) => ({ id, name }));

describe('shortcuts', () => {
  test('begin with maps, music, phone and radio', () => {
    expect(names(shortcutsOf(null, HEAD_UNIT_APPS))).toEqual(['Maps', 'Music', 'Bluetooth', 'Radio']);
  });
  test('take the head unit’s own apps when there is nothing better', () => {
    const own = list(['com.ts.navi/.Main', 'Navigation'], ['com.ts.MainUI/.media', 'Music'], ['com.ts.dialer/.Main', 'BT Phone'], ['com.ts.fm/.Main', 'FM Radio']);
    expect(names(shortcutsOf(null, own))).toEqual(['Navigation', 'Music', 'BT Phone', 'FM Radio']);
  });
  test('choose the device’s own player over any streaming app, and one of those only without it', () => {
    const music = (...apps: InstalledApp[]) => apps.find((a) => a.id === suggestShortcuts(apps).music)?.name;
    const spotify = { id: 'com.spotify.music/.MainActivity', name: 'Spotify' };
    const youtube = { id: 'com.google.android.apps.youtube.music/.Main', name: 'YT Music', isBuiltIn: true };
    const own = { id: 'com.maker.player/.Main', name: 'Local Music', isBuiltIn: true };
    const vendor = { id: 'com.maker.music/.Main', name: 'Musik', isBuiltIn: true };
    expect(music(spotify, youtube, own)).toBe('Local Music');
    expect(music(spotify, vendor)).toBe('Musik');
    expect(music(spotify, { ...youtube, isBuiltIn: false })).toBe('YT Music');
    expect(music(spotify)).toBe('Spotify');
    expect(music(spotify, { id: 'com.maker.bt/.Main', name: 'Bluetooth music', isBuiltIn: true })).toBe('Spotify');
  });
  test('never take an app that only sounds alike, or one app twice', () => {
    expect(suggestShortcuts(list(['a.b/.C', 'Keymapper'], ['a.c/.C', 'Phone manager'], ['a.d/.C', 'Calculator']))).toEqual({});
    const one = suggestShortcuts(list(['com.x.bt/.M', 'Bluetooth music']));
    expect(Object.values(one)).toHaveLength(1);
  });
  test('the owner’s order wins, an empty choice stays empty, and removed apps drop out', () => {
    const ids = [HEAD_UNIT_APPS[8]!.id, 'gone.app/.Main', HEAD_UNIT_APPS[0]!.id];
    expect(names(shortcutsOf(ids, HEAD_UNIT_APPS))).toEqual(['Spotify', 'Car settings']);
    expect(shortcutsOf([], HEAD_UNIT_APPS)).toEqual([]);
  });
  test('the cover opens the app that is playing, else the usual music app', () => {
    expect(musicApp({ playing: true, owner: 'com.syu.radio' }, HEAD_UNIT_APPS)?.name).toBe('Radio');
    expect(musicApp({ playing: true, owner: 'not.installed' }, HEAD_UNIT_APPS)?.name).toBe('Music');
    expect(musicApp(null, HEAD_UNIT_APPS)?.name).toBe('Music');
    expect(musicApp(null, [])).toBeUndefined();
    // Opening the music app would stop what a phone plays over Bluetooth.
    const overBluetooth = { playing: true, owner: 'com.android.bluetooth' };
    expect(musicApp(overBluetooth, HEAD_UNIT_APPS)?.name).toBe('Bluetooth');
    expect(musicApp(overBluetooth, HEAD_UNIT_APPS.filter((a) => a.name !== 'Bluetooth'))).toBeUndefined();
    expect(musicApp({ playing: true, fromPhone: true }, HEAD_UNIT_APPS)?.name).toBe('Bluetooth');
    expect(musicApp({ playing: false, fromPhone: true }, HEAD_UNIT_APPS)?.name).toBe('Bluetooth');
    expect(musicApp({ playing: true }, HEAD_UNIT_APPS)).toBeUndefined();
  });
});

describe('the Android side', () => {
  test('is absent on an iPhone', async () => {
    const launcher = new Launcher(null);
    await launcher.start();
    expect(launcher.state).toBeNull();
  });
  test('lists apps and music only while it is the home screen', async () => {
    const phone = fakeAndroid({ isHome: false });
    const launcher = new Launcher(phone.plugin);
    await launcher.start();
    expect(launcher.state).toMatchObject({ isHome: false });
    expect(launcher.apps).toEqual([]);

    // The owner says yes to Android's question and comes back.
    await launcher.becomeHome();
    expect(launcher.state).toMatchObject({ isHome: false, isOffered: true });
    phone.state.isHome = true;
    phone.send('resumed');
    await Bun.sleep(5);
    expect(names(launcher.apps).slice(0, 3)).toEqual(['Bluetooth', 'Car settings', 'Chrome']);
    expect(launcher.music).toMatchObject({ artist: 'The Example Band' });

    await launcher.leaveHome();
    expect(launcher.state).toMatchObject({ isHome: false, isOffered: false });
  });
  test('music is on screen only while it plays, and a little longer so a pause can be undone', async () => {
    const phone = fakeAndroid({ music: null });
    const launcher = new Launcher(phone.plugin);
    launcher.linger = 40;
    await launcher.start();
    expect(launcher.showsMusic).toBe(false);
    phone.send('music', { playing: true, owner: 'com.android.bluetooth', title: 'From the phone' });
    expect(launcher.showsMusic).toBe(true);
    phone.send('music', { playing: false, title: 'From the phone' });
    await Bun.sleep(15);
    expect(launcher.showsMusic).toBe(true);
    phone.send('music', { playing: true, title: 'The next one' });
    await Bun.sleep(60);
    expect(launcher.showsMusic).toBe(true);
    phone.send('music', { playing: false, title: 'The next one' });
    await Bun.sleep(25);
    phone.send('music', { playing: false }); // a repeated "not playing" does not start the wait again
    await Bun.sleep(30);
    expect(launcher.showsMusic).toBe(false);
    phone.send('music', { playing: false, title: 'Paused elsewhere' });
    expect(launcher.showsMusic).toBe(false);
  });
  test('passes on Home, Back and the music buttons', async () => {
    const phone = fakeAndroid();
    const launcher = new Launcher(phone.plugin);
    await launcher.start();
    const seen: string[] = [];
    launcher.onHome = () => seen.push('home');
    launcher.onBack = () => seen.push('back');
    phone.send('home');
    phone.send('back');
    expect(seen).toEqual(['home', 'back']);
    await launcher.control('next');
    expect(phone.calls).toEqual(['next']);
    await expect(launcher.open('gone.app/.Main')).rejects.toThrow('could not be opened');
  });
  test('a no to Android’s question changes nothing but can be tried again or taken back', async () => {
    const phone = fakeAndroid({ isHome: false });
    const launcher = new Launcher(phone.plugin);
    await launcher.start();
    await launcher.becomeHome();
    phone.send('resumed');
    await Bun.sleep(5);
    expect(launcher.state).toMatchObject({ isHome: false, isOffered: true });
    expect(launcher.apps).toEqual([]);
    await launcher.chooseHome();
    await launcher.leaveHome();
    expect(phone.calls).toEqual(['becomeHome', 'chooseHome', 'leaveHome']);
    expect(launcher.state).toMatchObject({ isOffered: false });
  });
  test('the adapter is let go before the old home screen returns, but cannot hold it up', async () => {
    const phone = fakeAndroid();
    const launcher = new Launcher(phone.plugin);
    await launcher.start();
    launcher.onLeave = async () => {
      await Bun.sleep(20);
      phone.calls.push('let go');
    };
    await launcher.leaveHome();
    expect(phone.calls).toEqual(['let go', 'leaveHome']);

    for (const onLeave of [() => new Promise<void>(() => {}), () => Promise.reject(new Error('no'))]) {
      phone.calls.length = 0;
      launcher.patience = 30;
      launcher.onLeave = onLeave;
      await launcher.leaveHome();
      expect(phone.calls).toEqual(['leaveHome']);
    }
  });
  test('a head unit that refuses everything leaves the app working', async () => {
    const { plugin } = fakeAndroid();
    const launcher = new Launcher({ ...plugin, state: () => Promise.reject(new Error('no')) });
    await launcher.start();
    expect(launcher.state).toBeNull();
  });
});

describe('first use and deleting', () => {
  test('the welcome shows once', async () => {
    const backend = new MemoryBackend();
    const model = new Model(backend);
    await model.init();
    expect(model.isNew).toBe(true);
    model.finishWelcome('mi');
    expect(model.settings).toMatchObject({ distance: 'mi', economy: 'mpg' });
    await model['store']['queue'];
    const again = new Model(backend);
    await again.init();
    expect(again.isNew).toBe(false);
  });
  test('deleting everything leaves nothing behind, also for the other cars', async () => {
    const backend = new MemoryBackend();
    const model = new Model(backend);
    await model.init();
    model.finishWelcome('mi');
    model.setOdometer(1000);
    model.change({ driver: 'Someone', shortcuts: ['a/.B'] });
    await backend.write('other-trips', '[]');
    await model.deleteEverything();
    expect((backend as unknown as { data: Map<string, string> }).data.size).toBe(0);
    expect(model).toMatchObject({ isNew: true, odometer: null, settings: { driver: '', shortcuts: null } });
    expect(model.cars).toHaveLength(1);
  });
  test('a failed delete is admitted', async () => {
    const backend = new MemoryBackend();
    const model = new Model(backend);
    await model.init();
    model.finishWelcome('km');
    backend.clear = () => Promise.reject(new Error('busy'));
    await model.deleteEverything();
    expect(model.isNew).toBe(false);
    expect(model.message).toContain('Not everything could be deleted');
  });
});
