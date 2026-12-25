import { useEffect, useState } from 'react';
import type { Settings } from '../model';

export type Scheme = 'day' | 'night';

/** Every colour the app draws with. Each becomes a CSS variable of the same name. */
export interface Colours {
  ground: string;
  panel: string;
  raised: string;
  line: string;
  ink: string;
  soft: string;
  /** What is selected. Ink is always readable on it. */
  field: string;
  /** The light on the paint behind everything, at its brightest, and a second one low down. */
  sheen: string;
  reflection: string;
  /** Takes the ground's place above the speed limit. */
  over: string;
  /** The metal of this set: needles, selected lines, main buttons, lines and bars in charts. */
  trace: string;
  zone: string;
  good: string;
  warn: string;
  bad: string;
}

export interface Theme {
  id: string;
  name: string;
  scheme: Scheme;
  colours: Colours;
}

const DAY = { over: '#f2aca4', good: '#125a34', warn: '#7f3504', bad: '#a01a1a' };
const NIGHT = { over: '#a3141f', good: '#7fdca4', warn: '#ffc46b', bad: '#ff9a90' };

/** Each set is one paint, the light on it and one metal, the way a car is trimmed. */
export const THEMES: Theme[] = [
  { id: 'porcelain', name: 'Porcelain', scheme: 'day', colours: { ...DAY, ground: '#eef0f3', panel: '#ffffff', raised: '#e1e4e8', line: '#c6ccd3', ink: '#14171a', soft: '#454c55', field: '#d0d6dd', zone: '#727d89', trace: '#36414d', sheen: '#c3d3e6', reflection: '#ead7c2' } },
  { id: 'glacier', name: 'Glacier', scheme: 'day', colours: { ...DAY, ground: '#dde7f0', panel: '#eef4f9', raised: '#cbd9e6', line: '#abbdce', ink: '#0c1927', soft: '#36485a', field: '#b1c8dd', zone: '#547594', trace: '#17417a', sheen: '#a6c9ec', reflection: '#cfc9ef' } },
  { id: 'sand', name: 'Sand and green', scheme: 'day', colours: { ...DAY, ground: '#ebe4d7', panel: '#f6f1e7', raised: '#dad2c2', line: '#bdb39f', ink: '#1b1a16', soft: '#4a4435', field: '#cbc1ac', zone: '#5a7060', trace: '#17463a', sheen: '#d3c39f', reflection: '#b4cfbb' } },
  { id: 'sterling', name: 'Sterling and burgundy', scheme: 'day', colours: { ...DAY, ground: '#dcdfe3', panel: '#eceef1', raised: '#cbd0d6', line: '#abb2ba', ink: '#15181b', soft: '#3f464d', field: '#b9c0c8', zone: '#835d67', trace: '#7a1828', sheen: '#b8c2ce', reflection: '#e2bfc4' } },
  { id: 'obsidian', name: 'Obsidian', scheme: 'night', colours: { ...NIGHT, ground: '#0b0c0f', panel: '#17191d', raised: '#25282e', line: '#3a3f47', ink: '#f5f4f1', soft: '#ccd1d7', field: '#363c45', zone: '#838b95', trace: '#d9dee4', sheen: '#34475e', reflection: '#573a23' } },
  { id: 'midnight', name: 'Midnight', scheme: 'night', colours: { ...NIGHT, ground: '#071327', panel: '#10213d', raised: '#1a3155', line: '#2f4d78', ink: '#f1f5fa', soft: '#cbd9ea', field: '#234a7c', zone: '#7597bf', trace: '#c9dcf2', sheen: '#174a9a', reflection: '#0b525d' } },
  { id: 'racing-green', name: 'Racing green', scheme: 'night', colours: { ...NIGHT, ground: '#04231a', panel: '#0c3528', raised: '#154636', line: '#2c624e', ink: '#f6f3ea', soft: '#cde0d6', field: '#1b5a45', zone: '#96ad8f', trace: '#e3cb94', sheen: '#0a5c40', reflection: '#55471a' } },
  { id: 'oxblood', name: 'Oxblood', scheme: 'night', colours: { ...NIGHT, ground: '#22070c', panel: '#371017', raised: '#4b1a22', line: '#6d323b', ink: '#fbf1ec', soft: '#e9d1cb', field: '#672530', zone: '#b68473', trace: '#edbf9c', sheen: '#871b2c', reflection: '#6e3a1c' } },
];

/** The sets of earlier versions, and what comes closest to each now. */
const EARLIER: Record<string, string> = {
  copper: 'porcelain', ice: 'glacier', emerald: 'sand', violet: 'sterling',
  'copper-night': 'obsidian', 'ice-night': 'midnight', 'emerald-night': 'racing-green', 'violet-night': 'oxblood',
};

export const ofScheme = (scheme: Scheme): Theme[] => THEMES.filter((t) => t.scheme === scheme);

/** The colours in use. An unknown name, from a newer version's settings, falls back to the first. */
export function themeFor(scheme: Scheme, s: Settings): Theme {
  const saved = scheme === 'day' ? s.dayTheme : s.nightTheme;
  const wanted = EARLIER[saved] ?? saved;
  const themes = ofScheme(scheme);
  return themes.find((t) => t.id === wanted) ?? themes[0]!;
}

const LIGHT = '(prefers-color-scheme: light)';

/** Light or dark, following the device while the setting is automatic. */
export function useScheme(setting: Settings['theme']): Scheme {
  const [light, setLight] = useState(() => window.matchMedia(LIGHT).matches);
  useEffect(() => {
    const query = window.matchMedia(LIGHT);
    const update = () => setLight(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return setting === 'auto' ? (light ? 'day' : 'night') : setting;
}
