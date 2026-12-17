import { Ears } from './types';

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

const Ctor = (globalThis as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition })
  .SpeechRecognition ?? (globalThis as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition;

const COMMIT_AFTER_FINAL_MS = 900;
const COMMIT_AFTER_INTERIM_MS = 1800;

/** The browser's built-in recogniser (Chrome, Edge, Safari). Fast, streaming partials. */
export class BrowserEars extends Ears {
  readonly label = 'Browser speech recognition';
  private rec: Recognition | null = null;
  private listening = false;
  private finalText = '';
  private interim = '';
  private timer = 0;

  static supported() {
    return !!Ctor;
  }

  async load() {
    if (!Ctor) throw new Error('This browser has no built-in speech recognition.');
  }

  async start() {
    if (this.listening) return;
    this.listening = true;
    this.finalText = '';
    this.interim = '';
    this.spawn();
  }

  private spawn() {
    const rec = new Ctor!();
    rec.lang = navigator.language || 'en-US';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) this.finalText += r[0].transcript + ' ';
        else interim += r[0].transcript;
      }
      this.interim = interim;
      const text = (this.finalText + interim).replace(/\s+/g, ' ').trim();
      if (text) this.emit('partial', text);
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.commit(), interim ? COMMIT_AFTER_INTERIM_MS : COMMIT_AFTER_FINAL_MS);
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      this.listening = false;
      const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
      const msg =
        (e.error === 'not-allowed' || e.error === 'service-not-allowed') && activation && !activation.isActive
          ? 'Tap the mic to talk.'
          : e.error === 'not-allowed' || e.error === 'service-not-allowed'
          ? 'Microphone access was blocked. Allow it in the address bar, then try again.'
          : e.error === 'network'
            ? 'Browser speech recognition needs a connection. Switch Hearing to on-device in settings.'
            : `Speech recognition error: ${e.error}`;
      this.emit('error', msg);
    };
    rec.onend = () => {
      // Chrome ends sessions on its own; keep the ear open while we are listening.
      if (this.listening && this.rec === rec) setTimeout(() => this.listening && this.rec === rec && this.safeStart(rec), 120);
    };
    this.rec = rec;
    this.safeStart(rec);
  }

  private safeStart(rec: Recognition) {
    try {
      rec.start();
    } catch {
      /* already started */
    }
  }

  private commit() {
    const text = (this.finalText + this.interim).replace(/\s+/g, ' ').trim();
    this.finalText = '';
    this.interim = '';
    if (!text || !this.listening) return;
    this.stop();
    this.emit('utterance', text);
  }

  stop() {
    this.listening = false;
    clearTimeout(this.timer);
    const rec = this.rec;
    this.rec = null;
    try {
      rec?.abort();
    } catch {
      /* ignore */
    }
  }

  dispose() {
    this.stop();
  }
}
