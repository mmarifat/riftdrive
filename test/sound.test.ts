import { expect, spyOn, test } from 'bun:test';
import { Capacitor } from '@capacitor/core';
import { alarm, bestVoice, speedWords, tones, usableVoices } from '../src/sound';

test('says the limit, and that it is still being exceeded', () => {
  expect(speedWords(30, false)).toBe('You’re a little over 30. Ease off when you can.');
  expect(speedWords(30, true)).toBe('Still a little over 30. Take it easy.');
});

test('prefers a downloaded natural voice in the owner’s kind of English', () => {
  const voice = (lang: string, quality: string) => ({ lang, voiceURI: `com.apple.voice.${quality}.${lang}.Someone` });
  const compact = [voice('en-GB', 'compact'), voice('en-US', 'compact')];
  expect(bestVoice(compact, 'en-GB')).toBeUndefined();
  expect(bestVoice([...compact, voice('de-DE', 'premium'), voice('en-US', 'enhanced'), voice('en-GB', 'enhanced')], 'en-GB')).toBe(4);
  expect(bestVoice([voice('en-GB', 'enhanced'), voice('en-US', 'premium')], 'en-GB')).toBe(1);
  expect(bestVoice([], 'en-GB')).toBeUndefined();
});

test('falls back to the softest built-in voice, and a downloaded one still wins', () => {
  const samantha = { lang: 'en-US', voiceURI: 'com.apple.voice.compact.en-US.Samantha' };
  const daniel = { lang: 'en-GB', voiceURI: 'com.apple.voice.compact.en-GB.Daniel' };
  expect(bestVoice([daniel, samantha], 'en-GB')).toBe(1);
  expect(bestVoice([samantha, { lang: 'en-AU', voiceURI: 'com.apple.voice.enhanced.en-AU.Karen' }], 'en-US')).toBe(1);
});

test('offers only offline English voices, without the joke and robot ones', () => {
  const voice = (name: string, voiceURI = name, lang = 'en-US', localService = true) => ({ name, voiceURI, lang, localService });
  const offered = usableVoices([
    voice('Samantha'),
    voice('Wobble'),
    voice('Fred', 'com.apple.speech.synthesis.voice.Fred'),
    voice('Reed', 'com.apple.eloquence.en-US.Reed'),
    voice('Anna', 'Anna', 'de-DE'),
    voice('Google UK English', 'Google UK English', 'en-GB', false),
  ]);
  expect(offered.map((v) => v.name)).toEqual(['Samantha']);
});

test('Android plays the tones itself and never opens the web engine’s sound output, which can stop a phone’s music', async () => {
  const seen: string[] = [];
  const node = { connect: () => node, gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, frequency: { value: 0 }, start: () => seen.push('tone'), stop: () => {} };
  class FakeAudio {
    state = 'suspended';
    currentTime = 0;
    createGain = () => node;
    createOscillator = () => node;
    resume = async () => void (seen.push('open'), (this.state = 'running'));
  }
  const before = globalThis.AudioContext;
  globalThis.AudioContext = FakeAudio as unknown as typeof AudioContext;
  const real = tones.plugin;
  tones.plugin = { play: async ({ notes }) => void seen.push(`android ${notes.map((n) => n.pitch).join(' ')}`) };
  const platform = spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
  try {
    alarm();
    expect(seen).toEqual(['android 880 660']);
    platform.mockReturnValue('ios');
    alarm();
    expect(seen.slice(1)).toEqual(['open', 'tone', 'tone']);
  } finally {
    platform.mockRestore();
    globalThis.AudioContext = before;
    tones.plugin = real;
  }
});
