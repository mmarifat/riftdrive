import { launcher } from '../src/launcher';
import { connectSim } from './browser-check';
import { actAsHeadUnit, HEAD_UNIT_APPS } from './fake-android';

/** Prepares a browser tab for looking at the home screen. Used by no part of the app. */
export async function look({ live = false, speed = 100, many = false, access = true, home = true, song = undefined as string | undefined } = {}) {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  await wait(300);
  [...document.querySelectorAll('button')].find((b) => b.textContent === 'Get started')?.click();
  const unit = await actAsHeadUnit(launcher, { isHome: home, canSeeMusic: access, ...(song && { music: { playing: true, title: song, artist: 'The Example Band', owner: 'com.syu.music' } }) });
  if (live) {
    const { model } = await connectSim(speed, false);
    if (many) model.change({ shortcuts: HEAD_UNIT_APPS.slice(0, 7).map((a) => a.id) });
    await wait(2500);
    model.message = '';
  }
  await wait(500);
  return Object.assign(window, { unit, wait, launcher, cut: cutTexts });
}

/** Texts that do not fit their box, and how far the screen overflows. */
export function cutTexts(): string {
  const screen = document.querySelector('.screen')!;
  const cut = [...document.querySelectorAll<HTMLElement>('.shell *')].filter((e) => e.children.length === 0 && e.textContent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow === 'hidden').map((e) => e.textContent);
  return JSON.stringify({ over: [screen.scrollHeight - screen.clientHeight, screen.scrollWidth - screen.clientWidth], cut });
}
