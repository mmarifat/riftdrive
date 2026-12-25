import { look } from './look';
/** Drive with the gauges, for looking at them. Used by no part of the app. */
export async function gauges({ theme = 'night', id = '', speed = 72, rpm = 0, phone = false, coolant = 86 } = {}) {
  await look({ live: true, speed, home: !phone });
  const { model, car, frame, fit } = (window as any).sim;
  model.change({ stats: 'gauges', theme, ...(id ? { [theme]: id } : {}) });
  car.coolant = coolant;
  [...document.querySelectorAll<HTMLElement>('.nav-item')].find((b) => /Drive/.test(b.textContent + (b.getAttribute('aria-label') ?? '')))?.click();
  if (phone) frame();
  if (rpm) {
    const live = model.live.bind(model);
    model.live = (key: string) => (key === 'rpm' ? rpm : live(key));
  }
  await new Promise((r) => setTimeout(r, 1700));
  const cut = [...document.querySelectorAll<HTMLElement>('.meter *, .speed-now *, .glance *')].filter((e) => !e.children.length && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0).map((e) => e.textContent);
  return JSON.stringify([model.live('rpm'), document.querySelector('.gauges svg')?.getBoundingClientRect(), fit(), cut]);
}

/** Shows this speed on Drive and on Home, and says how far apart the parts beside it are. Below 0 they overlap. */
export async function gaps(speeds = [8, 88, 100, 104, 188], distance = 'mi') {
  const { model } = (window as any).sim;
  model.change({ distance });
  const own = model.live.bind(model);
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const text = (e: Element) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    return range.getBoundingClientRect();
  };
  const out: Record<string, unknown> = {};
  for (const [screen, number, beside] of [['Drive', '.speed-now strong', '.stats'], ['Home', '.launch-speed strong', '.launch-music']] as const) {
    [...document.querySelectorAll<HTMLElement>('.nav-item')].find((b) => (b.textContent + (b.getAttribute('aria-label') ?? '')).includes(screen))?.click();
    for (const speed of speeds) {
      model.live = (key: string) => (key === 'speed' ? speed * (distance === 'mi' ? 1.609344 : 1) : own(key));
      model.changed?.();
      await wait(1200);
      const [a, b] = [document.querySelector(number), document.querySelector(beside)];
      if (!a) { out[`${screen} ${speed}`] = 'no speed'; continue; }
      const [r, s] = [text(a), b?.getBoundingClientRect()];
      const shell = document.querySelector('.nav')!.getBoundingClientRect();
      const under = a.nextElementSibling?.getBoundingClientRect();
      out[`${screen} ${speed}`] = { shown: a.textContent, left: Math.round(r.left - shell.right), beside: s ? Math.round(s.left - r.right) : null, side: s && s.top < r.bottom && s.bottom > r.top, size: getComputedStyle(a).fontSize, under: under ? Math.round(under.top - r.bottom) : null };
    }
  }
  return JSON.stringify(out, null, 1);
}

/** Enlarges every text as Android's font size setting does inside an app. */
export function enlarge(factor: number): void {
  const grow = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule) {
        const size = rule.style.fontSize;
        if (size && !/^[\d.]+em$/.test(size)) rule.style.fontSize = `calc(${size} * ${factor})`;
        // The shorthand on the body, which the rest inherits.
        else if (rule.selectorText === 'body') rule.style.fontSize = `${16 * factor}px`;
      } else if ('cssRules' in rule) grow((rule as CSSMediaRule).cssRules);
    }
  };
  for (const sheet of document.styleSheets) grow(sheet.cssRules);
}

/** The free space between everything on Drive, from top to bottom, so nothing is crowded. */
export function rows(): string {
  const box = (s: string) => document.querySelector(s)?.getBoundingClientRect();
  const [ribbon, meters, tabs, cards, speed, limit] = ['.gauges .stats-plot svg', '.meters', '.stats-tabs', '.glance', '.speed-now strong', '.speed-now > :last-child'].map(box);
  const e = document.querySelector('.screen')!;
  return JSON.stringify({ ribbon: ribbon && [Math.round(ribbon.width), Math.round(ribbon.height)], toBars: Math.round(meters!.top - ribbon!.bottom), toButtons: Math.round(tabs!.top - meters!.bottom), toCards: Math.round(cards!.top - tabs!.bottom), speedTop: Math.round(speed!.top), limitToCards: Math.round(cards!.top - limit!.bottom), over: [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth] });
}

/** How far the ink of each digit reaches past the room it gets, in thousandths of the font size. Above 0 it is cut or touches the next one. */
export async function digits(): Promise<string> {
  const { model } = (window as any).sim;
  model.change({ distance: 'km' });
  const own = model.live.bind(model);
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const out: Record<string, unknown> = {};
  const pen = document.createElement('canvas').getContext('2d')!;
  for (const [screen, place] of [['Drive', '.speed-now strong'], ['Home', '.launch-speed strong']] as const) {
    [...document.querySelectorAll<HTMLElement>('.nav-item')].find((b) => (b.textContent + (b.getAttribute('aria-label') ?? '')).includes(screen))?.click();
    for (const speed of [0, 8, 100]) {
      model.live = (key: string) => (key === 'speed' ? speed : own(key));
      model.changed?.();
      await wait(900);
      const strong = document.querySelector<HTMLElement>(place)!;
      const slot = strong.querySelector<HTMLElement>('.figures-row > span')!;
      const size = parseFloat(getComputedStyle(slot).fontSize);
      const room = slot.getBoundingClientRect().width;
      const old = slot.textContent;
      const each = [...'0123456789'].map((digit) => {
        slot.textContent = digit;
        const range = document.createRange();
        range.selectNodeContents(slot);
        return [digit, Math.round((range.getBoundingClientRect().width / size) * 1000)] as const;
      });
      slot.textContent = old;
      const style = getComputedStyle(slot);
      pen.font = `${style.fontWeight} 100px ${style.fontFamily}`;
      out[`${screen} ${speed}`] = { size: Math.round(size), room: Math.round((room / size) * 1000), widest: Math.max(...each.map((e) => e[1])), each: each.map((e) => e.join(':')).join(' ') };
    }
  }
  return JSON.stringify(out, null, 1);
}

/**
 * Enlarges the letters but not the boxes measured in em, which is what Android's font size setting really does
 * inside an app. Call it before `gauges`.
 */
export async function androidText(percent: number): Promise<number> {
  let count = 0;
  for (const sheet of document.styleSheets) {
    for (const rule of sheet.cssRules) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const read = (name: string) => rule.style.getPropertyValue(name);
      const face = new FontFace(read('font-family').replace(/["']/g, ''), read('src'), { weight: read('font-weight'), stretch: read('font-stretch'), unicodeRange: read('unicode-range') || 'U+0-10FFFF', sizeAdjust: `${percent}%` } as FontFaceDescriptors);
      document.fonts.add(face);
      await face.load().then(() => count++, () => {});
    }
  }
  return count;
}

/** The least colour left and right of any digit on Drive, in pixels. Below 0 a digit is cut off. */
export async function spare(): Promise<string> {
  const { model } = (window as any).sim;
  const own = model.live.bind(model);
  const out: Record<string, [number, number, string]> = {};
  for (const speed of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 40, 88, 90, 100, 140, 200]) {
    model.live = (key: string) => (key === 'speed' ? speed * 1.609344 : own(key));
    model.changed?.();
    await new Promise((r) => setTimeout(r, 350));
    const strong = document.querySelector<HTMLElement>('.speed-now strong')!;
    const box = strong.getBoundingClientRect();
    const edges = [...strong.querySelectorAll('.figures-row > span')].map((slot) => {
      const range = document.createRange();
      range.selectNodeContents(slot);
      return range.getBoundingClientRect();
    });
    const beside = document.querySelector('.stats')!.getBoundingClientRect();
    out[speed] = [Math.round(Math.min(...edges.map((e) => e.left)) - box.left), Math.round(box.right - Math.max(...edges.map((e) => e.right))), `${strong.textContent} ${Math.round(beside.left - box.right)}`];
  }
  return JSON.stringify({ least: Math.min(...Object.values(out).flatMap((v) => [v[0], v[1]])), toGauge: Math.min(...Object.values(out).map((v) => Number(v[2].split(' ')[1]))), out });
}

/** Makes each service the next one on the start screen in turn, and lists texts that are cut off there. Call it after `picture('start')`. */
export async function services(): Promise<string> {
  const { model } = (window as any).sim;
  const screen = document.querySelector('.screen')!;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const cut: string[] = [];
  let [tallest, chart, over] = [0, 9999, 0];
  const all = model.records.service as { id: string; name: string }[];
  // Just done, nearly due and long overdue: the last gives the longest text.
  for (const [km, days] of [[3000, 100], [16000, 340], [120_000, 2400]] as const) {
    for (const { id } of all) {
      model.update('service', all.map((i) => ({ ...i, lastKm: i.id === id ? model.odometer - km : null, lastAt: i.id === id ? Date.now() - days * 86_400_000 : null })));
      await wait(60);
      for (const e of document.querySelectorAll<HTMLElement>('.home strong, .home span')) {
        if (e.clientWidth && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 6)) cut.push(e.textContent!);
      }
      tallest = Math.max(tallest, document.querySelector('.home')!.getBoundingClientRect().height);
      chart = Math.min(chart, document.querySelector('.stats svg')!.getBoundingClientRect().height);
      over = Math.max(over, screen.scrollHeight - screen.clientHeight, screen.scrollWidth - screen.clientWidth);
    }
  }
  return JSON.stringify({ size: [innerWidth, innerHeight], cut: [...new Set(cut)], tallest: Math.round(tallest), smallestChart: Math.round(chart), over });
}
