import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { Capacitor, registerPlugin } from '@capacitor/core';

/** Warning tones and the spoken speed warning. */

/** Times in seconds. A soft note fades out over its whole length. */
interface Note {
  at: number;
  pitch: number;
  length: number;
  volume: number;
  isSoft?: boolean;
}

/** See TonesPlugin.java. */
interface TonesPlugin {
  play(options: { notes: Note[] }): Promise<void>;
}

/** Tests put their own in here. */
export const tones = { plugin: registerPlugin<TonesPlugin>('Tones') };

let audio: AudioContext | null = null;

function prepare(): AudioContext {
  audio ??= new AudioContext();
  if (audio.state !== 'running') void audio.resume();
  return audio;
}

/** On a head unit an open sound output can stop the music of a phone, and Android needs none to be ready. */
const isAndroid = (): boolean => Capacitor.getPlatform() === 'android';

// An iPhone only allows sound after a touch, so the first touch anywhere prepares it.
if (typeof document !== 'undefined') document.addEventListener('pointerdown', () => !isAndroid() && attempt(prepare), { passive: true });

/** Sound is a bonus: what is on the screen is the real warning. */
function attempt(play: () => void): void {
  try {
    play();
  } catch {
    // no sound on this device
  }
}

function play(notes: Note[]): void {
  if (isAndroid()) {
    tones.plugin.play({ notes }).catch(() => {});
    return;
  }
  attempt(() => {
    const context = prepare();
    for (const { at, pitch, length, volume, isSoft } of notes) {
      const tone = context.createOscillator();
      const gain = context.createGain();
      const start = context.currentTime + at;
      if (isSoft) {
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(volume, start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
      } else {
        gain.gain.value = volume;
      }
      tone.frequency.value = pitch;
      tone.connect(gain).connect(context.destination);
      tone.start(start);
      tone.stop(start + length);
    }
  });
}

const beeps = (...notes: [at: number, pitch: number][]): void => play(notes.map(([at, pitch]) => ({ at, pitch, length: 0.14, volume: 0.3 })));

export const alarm = (): void => beeps([0, 880], [0.22, 660]);
/** Higher and quicker than the alarm, so the two are told apart by ear. */
export const speedBeep = (): void => beeps([0, 1320], [0.18, 1320], [0.36, 1320]);

/** What the voice says. Short, because it talks to someone who is driving. */
export const speedWords = (limit: number, again: boolean): string =>
  again ? `Still a little over ${limit}. Take it easy.` : `You’re a little over ${limit}. Ease off when you can.`;

export interface Voice {
  name: string;
  lang: string;
  voiceURI: string;
  localService: boolean;
}

/** The place in the list of the most natural voice: one the owner has downloaded, else Apple's softest built-in one. Undefined means the device's usual one. */
export function bestVoice(voices: Pick<Voice, 'lang' | 'voiceURI'>[], region: string): number | undefined {
  let best: number | undefined;
  let top = 0;
  voices.forEach(({ lang, voiceURI }, i) => {
    const quality = /premium/i.test(voiceURI) ? 4 : /enhanced/i.test(voiceURI) ? 2 : /samantha/i.test(voiceURI) ? 0.5 : 0;
    if (!quality || !/^en\b/i.test(lang)) return;
    const score = quality + (lang.toLowerCase() === region.toLowerCase() ? 1 : 0);
    if (score > top) [best, top] = [i, score];
  });
  return best;
}

const english = (): string => (/^en\b/i.test(navigator.language) ? navigator.language : 'en-GB');

const JOKES = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|eddy|flo|fred|good news|grandma|grandpa|jester|junior|kathy|organ|ralph|reed|rocko|sandy|shelley|superstar|trinoids|whisper|wobble|zarvox)\b/i;

/** English voices on this device that work offline, without the joke and robot ones Apple includes. */
export function usableVoices(voices: Voice[]): Voice[] {
  return voices.filter((v) => /^en\b/i.test(v.lang) && v.localService && !JOKES.test(v.name) && !/eloquence|speech\.synthesis\.voice/i.test(v.voiceURI));
}

export async function listVoices(): Promise<Voice[]> {
  try {
    return usableVoices((await TextToSpeech.getSupportedVoices()).voices);
  } catch {
    return [];
  }
}

/** Two soft notes, so the voice does not come out of nowhere. */
const chime = (): void => play([[0, 587], [0.16, 880]].map(([at, pitch]) => ({ at: at!, pitch: pitch!, length: 0.62, volume: 0.16, isSoft: true })));

/** Says it with the voice built into the device, which needs no internet. Beeps when there is none. */
export async function speakSpeed(limit: number, chosen: string | null, again = false): Promise<void> {
  try {
    const { voices } = await TextToSpeech.getSupportedVoices();
    const own = voices.findIndex((v) => v.voiceURI === chosen);
    const voice = own >= 0 ? own : bestVoice(voices, english());
    chime();
    await new Promise((resolve) => setTimeout(resolve, 650));
    // A touch slower than normal speech sounds calmer.
    await TextToSpeech.speak({ text: speedWords(limit, again), lang: voices[voice ?? -1]?.lang ?? english(), voice, rate: 0.92 });
  } catch {
    speedBeep();
  }
}
