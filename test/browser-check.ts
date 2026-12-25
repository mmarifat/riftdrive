/** Connects the app in a browser tab to the simulated car, for looking at screens. Used by no part of the app. */
import type { Model } from '../src/model';
import { SIM_CIVIC, SIM_NAMELESS, SimCar, SimTransport } from './sim';

export async function connectSim(speed = 0, isCivic = false): Promise<{ model: Model; car: SimCar; click: (label: string) => string; fit: () => number[]; frame: () => void }> {
  const root = document.getElementById('root') as unknown as Record<string, any>;
  let node = root[Object.keys(root).find((k) => k.startsWith('__reactContainer'))!];
  while (node && !node.memoizedProps?.value?.records) node = node.child;
  const model = node.memoizedProps.value as Model;
  const car = new SimCar(isCivic ? SIM_CIVIC : { ...SIM_NAMELESS, stored: ['P0420'], pending: [] });
  car.coolant = 86;
  car.speed = speed;
  void model['open'](() => new SimTransport({ car, replyMs: 35, startupMs: 200 }));
  while (model.session?.state !== 'live') await new Promise((r) => setTimeout(r, 50));
  const click = (label: string) => {
    const button = [...document.querySelectorAll<HTMLButtonElement>('button:not(.nav-item)')].find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label')?.startsWith(label));
    button?.click();
    return button ? `ok ${label}` : `missing ${label}`;
  };
  /** How far the screen overflows, down and across. Both should be 0 on Drive. */
  const fit = () => {
    const e = document.querySelector('.screen')!;
    return [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth];
  };
  return Object.assign(window, { sim: { model, car, click, fit, frame: frame15Pro } }).sim;
}

/** Draws what an iPhone 15 Pro covers, so a 393 by 852 (or 852 by 393) tab shows what would be hidden. */
export function frame15Pro(): void {
  document.getElementById('phone-frame')?.remove();
  const wide = innerWidth > innerHeight;
  const insets = wide ? { top: 0, right: 59, bottom: 21, left: 59 } : { top: 59, right: 0, bottom: 34, left: 0 };
  for (const [side, px] of Object.entries(insets)) document.documentElement.style.setProperty(`--safe-area-inset-${side}`, `${px}px`);
  const island = wide ? 'left:11px;top:50%;width:37px;height:125px;margin-top:-62px' : 'top:11px;left:50%;width:125px;height:37px;margin-left:-62px';
  document.body.insertAdjacentHTML('beforeend', `<div id="phone-frame" style="position:fixed;inset:0;z-index:99;pointer-events:none"><i style="position:absolute;${island};border-radius:20px;background:#000;outline:1px solid #555"></i><i style="position:absolute;bottom:8px;left:50%;width:${wide ? 250 : 139}px;height:5px;transform:translateX(-50%);border-radius:3px;background:#8888"></i></div>`);
}
