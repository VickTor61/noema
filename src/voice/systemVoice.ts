import type { LoadProgress } from '../brain/types';
import type { Prepared, VoiceEngine } from './types';
import { words, wordStarts } from './timing';

/**
 * The operating system's voices via speechSynthesis. Instant, no download.
 * Its audio cannot be metered, so the level is synthesised from word timing.
 */
export class SystemVoice implements VoiceEngine {
  readonly label = 'System voice';
  private rate = 1;
  private voice: SpeechSynthesisVoice | null = null;
  private speaking = false;
  private wordAt = 0;
  private fallback = 0;
  private finish: (() => void) | null = null;

  constructor(private voiceURI: string) {}

  static voices(): Promise<SpeechSynthesisVoice[]> {
    const synth = speechSynthesis;
    const now = synth.getVoices();
    if (now.length) return Promise.resolve(now);
    return new Promise((resolve) => {
      const done = () => resolve(synth.getVoices());
      synth.addEventListener('voiceschanged', done, { once: true });
      setTimeout(done, 1500);
    });
  }

  /** Prefer high-quality local English voices. */
  static pick(voices: SpeechSynthesisVoice[], uri: string): SpeechSynthesisVoice | null {
    const exact = voices.find((v) => v.voiceURI === uri);
    if (exact) return exact;
    const en = voices.filter((v) => /^en/i.test(v.lang));
    const rank = (v: SpeechSynthesisVoice) =>
      (/natural|neural|premium|enhanced/i.test(v.name) ? 4 : 0) + (/google|samantha|daniel|aria|jenny|guy/i.test(v.name) ? 2 : 0) + (v.localService ? 1 : 0);
    return en.sort((a, b) => rank(b) - rank(a))[0] ?? voices[0] ?? null;
  }

  async load(_: (p: LoadProgress) => void) {
    if (!('speechSynthesis' in globalThis)) throw new Error('This browser cannot speak.');
    this.voice = SystemVoice.pick(await SystemVoice.voices(), this.voiceURI);
  }

  setRate(r: number) {
    this.rate = r;
  }

  async prepare(text: string): Promise<Prepared> {
    return { text };
  }

  play(line: Prepared, onWord: (i: number) => void): Promise<void> {
    this.stop();
    const ws = words(line.text);
    // Map character offsets (boundary events) to word indices.
    const offsets: number[] = [];
    let pos = 0;
    for (const w of ws) {
      pos = line.text.indexOf(w, pos);
      offsets.push(pos);
      pos += w.length;
    }

    const u = new SpeechSynthesisUtterance(line.text);
    if (this.voice) u.voice = this.voice;
    u.rate = this.rate;
    u.pitch = 0.95;

    let gotBoundary = false;
    const mark = (i: number) => {
      this.wordAt = performance.now();
      onWord(i);
    };
    u.onboundary = (e) => {
      if (e.name && e.name !== 'word') return;
      gotBoundary = true;
      clearInterval(this.fallback);
      let i = 0;
      while (i + 1 < offsets.length && offsets[i + 1] <= e.charIndex) i++;
      mark(i);
    };
    u.onstart = () => {
      this.speaking = true;
      mark(0);
      // Network voices often emit no boundaries: estimate instead.
      const starts = wordStarts(ws);
      const est = Math.max(0.8, (line.text.length / 14.5) / this.rate) * 1000;
      const t0 = performance.now();
      let last = 0;
      this.fallback = window.setInterval(() => {
        if (gotBoundary) return;
        const t = (performance.now() - t0) / est;
        let i = last;
        while (i + 1 < starts.length && starts[i + 1] <= t) i++;
        if (i !== last) mark((last = i));
      }, 40);
    };

    return new Promise((resolve) => {
      this.finish = resolve;
      const end = () => this.finish === resolve && this.stop();
      u.onend = end;
      u.onerror = end;
      speechSynthesis.speak(u);
      // Chrome occasionally never fires onstart for a queued utterance; never hang.
      setTimeout(() => !this.speaking && this.finish === resolve && end(), Math.max(4000, line.text.length * 140));
    });
  }

  stop() {
    clearInterval(this.fallback);
    this.speaking = false;
    if (this.finish) {
      const f = this.finish;
      this.finish = null;
      speechSynthesis.cancel();
      f();
    }
  }

  cancel() {
    this.stop();
    speechSynthesis.cancel();
  }

  /** A syllable-like envelope that peaks on each word onset. */
  level() {
    if (!this.speaking) return 0;
    const since = (performance.now() - this.wordAt) / 1000;
    const onset = Math.exp(-since * 7);
    const syllable = 0.5 + 0.5 * Math.sin(performance.now() / 1000 * 2 * Math.PI * 4.2);
    return Math.min(1, 0.25 + 0.45 * onset + 0.2 * syllable);
  }

  dispose() {
    this.cancel();
  }
}
