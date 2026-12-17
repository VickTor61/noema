import type { LoadProgress } from '../brain/types';
import type { Mic } from '../audio/mic';
import { Ears } from './types';

const FRAME = 480; // 30 ms at 16 kHz
const PREROLL_FRAMES = 10; // 300 ms kept before speech onset
const HANG_MS = 750; // silence that ends a turn
const MIN_SPEECH_MS = 250;
const MAX_MS = 20000;
const PARTIAL_EVERY_MS = 900;

/**
 * Private, on-device recognition: an energy VAD with an adaptive noise floor
 * segments the mic stream; Moonshine (ONNX, in a worker) transcribes each turn.
 */
export class LocalEars extends Ears {
  readonly label = 'On-device recognition (Moonshine)';
  private worker: Worker | null = null;
  private pending = new Map<number, (text: string) => void>();
  private nextId = 1;
  private listening = false;

  private carry = new Float32Array(0);
  private preroll: Float32Array[] = [];
  private speech: Float32Array[] = [];
  private inSpeech = false;
  private speechMs = 0;
  private silenceMs = 0;
  private noiseFloor = 0.004;
  private lastPartial = 0;
  private partialBusy = false;
  private generation = 0;

  constructor(private readonly mic: Mic) {
    super();
  }

  load(onProgress: (p: LoadProgress) => void): Promise<void> {
    if (this.worker) return Promise.resolve();
    this.worker = new Worker(new URL('./asr.worker.ts', import.meta.url), { type: 'module' });
    return new Promise((resolve, reject) => {
      this.worker!.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'progress') onProgress({ progress: m.progress, text: 'Tuning hearing' });
        else if (m.type === 'ready') resolve();
        else if (m.type === 'text') { this.pending.get(m.id)?.(m.text); this.pending.delete(m.id); }
        else if (m.type === 'error') {
          if (m.id) { this.pending.get(m.id)?.(''); this.pending.delete(m.id); }
          else {
            this.worker?.terminate();
            this.worker = null;
            reject(new Error(m.message));
          }
        }
      };
      this.worker!.postMessage({ type: 'load' });
    });
  }

  private transcribe(audio: Float32Array): Promise<string> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.worker!.postMessage({ type: 'transcribe', id, audio }, [audio.buffer]);
    });
  }

  async start() {
    await this.mic.open(true);
    this.reset();
    this.listening = true;
    this.mic.onPcm((pcm) => this.ingest(pcm));
  }

  private reset() {
    this.generation++;
    this.carry = new Float32Array(0);
    this.preroll = [];
    this.speech = [];
    this.inSpeech = false;
    this.speechMs = 0;
    this.silenceMs = 0;
  }

  private ingest(pcm: Float32Array) {
    if (!this.listening) return;
    const data = new Float32Array(this.carry.length + pcm.length);
    data.set(this.carry);
    data.set(pcm, this.carry.length);
    let off = 0;
    for (; off + FRAME <= data.length; off += FRAME) this.frame(data.slice(off, off + FRAME));
    this.carry = data.slice(off);
  }

  private frame(f: Float32Array) {
    let sum = 0;
    for (let i = 0; i < f.length; i++) sum += f[i] * f[i];
    const rms = Math.sqrt(sum / f.length);
    const voiced = rms > Math.max(0.012, this.noiseFloor * 3.2);
    if (!voiced) this.noiseFloor = this.noiseFloor * 0.97 + rms * 0.03;

    if (!this.inSpeech) {
      this.preroll.push(f);
      if (this.preroll.length > PREROLL_FRAMES) this.preroll.shift();
      if (voiced) {
        this.inSpeech = true;
        this.speech = [...this.preroll];
        this.preroll = [];
        this.speechMs = 0;
        this.silenceMs = 0;
      }
      return;
    }

    this.speech.push(f);
    this.speechMs += 30;
    this.silenceMs = voiced ? 0 : this.silenceMs + 30;

    const now = performance.now();
    if (!this.partialBusy && now - this.lastPartial > PARTIAL_EVERY_MS && this.speechMs > 500) {
      this.lastPartial = now;
      this.partialBusy = true;
      const gen = this.generation;
      this.transcribe(concat(this.speech)).then((t) => {
        this.partialBusy = false;
        if (t && this.listening && gen === this.generation && this.inSpeech) this.emit('partial', t);
      });
    }

    if (this.silenceMs >= HANG_MS || this.speechMs >= MAX_MS) this.finish();
  }

  private async finish() {
    const voicedMs = this.speechMs - this.silenceMs;
    const audio = concat(this.speech);
    const gen = ++this.generation;
    this.inSpeech = false;
    this.speech = [];
    if (voicedMs < MIN_SPEECH_MS) return;
    this.emit('partial', '…');
    const text = await this.transcribe(audio);
    if (gen !== this.generation || !this.listening) return;
    if (!text || /^[\s.…]*$/.test(text)) {
      this.emit('partial', '');
      return;
    }
    this.stop();
    this.emit('utterance', text);
  }

  stop() {
    this.listening = false;
    this.generation++;
    this.mic.onPcm(null);
  }

  dispose() {
    this.stop();
    this.worker?.terminate();
    this.worker = null;
  }
}

function concat(chunks: Float32Array[]): Float32Array {
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

