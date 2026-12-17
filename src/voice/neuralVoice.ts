import type { LoadProgress } from '../brain/types';
import { analyserLevel, audioContext } from '../audio/context';
import type { Prepared, VoiceEngine } from './types';
import { words, wordStarts } from './timing';

interface NeuralLine extends Prepared {
  buffer: AudioBuffer;
}

/**
 * Kokoro-82M, an open-weight neural TTS running in a worker (ONNX/WASM).
 * Real audio flows through Web Audio, so the visuals react to the actual voice.
 */
export class NeuralVoice implements VoiceEngine<NeuralLine> {
  readonly label = 'Kokoro neural voice';
  private worker: Worker | null = null;
  private pending = new Map<number, { resolve: (l: NeuralLine) => void; reject: (e: Error) => void; text: string }>();
  private nextId = 1;
  private epoch = 0;
  private rate = 1;
  private slowStreak = 0;
  onSlow?: () => void;

  private input: GainNode;
  private analyser: AnalyserNode;
  private levelBuf = new Float32Array(512);
  private source: AudioBufferSourceNode | null = null;
  private ticker = 0;
  private finish: (() => void) | null = null;
  private safety = 0;
  private out: GainNode;

  constructor(private voice: string) {
    const ctx = audioContext();
    // Voice chain: gentle warmth + presence, a whisper of space, then a meter.
    this.input = ctx.createGain();
    const warm = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 180, gain: 2.5 });
    const air = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 6500, gain: 1.5 });
    const room = new ConvolverNode(ctx, { buffer: impulse(ctx, 1.6, 3.2) });
    const wet = new GainNode(ctx, { gain: 0.16 });
    const out = (this.out = new GainNode(ctx, { gain: 0.95 }));
    this.analyser = new AnalyserNode(ctx, { fftSize: 512, smoothingTimeConstant: 0.2 });
    this.input.connect(warm).connect(air).connect(out);
    air.connect(room).connect(wet).connect(out);
    out.connect(this.analyser).connect(ctx.destination);
  }

  setVoice(v: string) {
    this.voice = v;
  }

  setRate(r: number) {
    this.rate = r;
  }

  load(onProgress: (p: LoadProgress) => void): Promise<void> {
    if (this.worker) return Promise.resolve();
    this.worker = new Worker(new URL('./tts.worker.ts', import.meta.url), { type: 'module' });
    return new Promise((resolve, reject) => {
      this.worker!.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'progress') onProgress({ progress: m.progress, text: 'Finding a voice' });
        else if (m.type === 'ready') resolve();
        else if (m.type === 'audio') {
          const p = this.pending.get(m.id);
          if (!p) return;
          this.pending.delete(m.id);
          const ctx = audioContext();
          const buffer = ctx.createBuffer(1, m.audio.length, m.sampleRate);
          buffer.copyToChannel(m.audio, 0);
          if (import.meta.env.DEV) console.debug(`[voice] ${m.ms} ms for ${buffer.duration.toFixed(1)} s · threads=${crossOriginIsolated}`);
          this.slowStreak = m.ms > buffer.duration * 1000 * 1.15 ? this.slowStreak + 1 : 0;
          if (this.slowStreak === 3) this.onSlow?.();
          p.resolve({ text: p.text, buffer });
        } else if (m.type === 'error') {
          if (m.id == null) {
            // Allow a later retry instead of pretending to be ready.
            this.worker?.terminate();
            this.worker = null;
            reject(new Error(m.message));
          }
          else {
            this.pending.get(m.id)?.reject(new Error(m.message));
            this.pending.delete(m.id);
          }
        }
      };
      this.worker!.postMessage({ type: 'load' });
    });
  }

  prepare(text: string): Promise<NeuralLine> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, text });
      this.worker!.postMessage({ type: 'speak', id, epoch: this.epoch, text, voice: this.voice, speed: this.rate });
    });
  }

  async play(line: NeuralLine, onWord: (i: number) => void): Promise<void> {
    this.stop();
    const ctx = audioContext();
    if (ctx.state !== 'running') await ctx.resume().catch(() => {});
    const src = ctx.createBufferSource();
    src.buffer = line.buffer;
    src.connect(this.input);
    const starts = wordStarts(words(line.text));
    // Kokoro pads lines with a little silence; map words into the voiced span.
    const lead = 0.06, span = Math.max(0.1, line.buffer.duration - 0.18);
    const t0 = ctx.currentTime + 0.02;
    src.start(t0);
    this.source = src;
    let last = -1;
    onWord(0);
    this.ticker = window.setInterval(() => {
      const t = (ctx.currentTime - t0 - lead) / span;
      let i = last;
      while (i + 1 < starts.length && starts[i + 1] <= t) i++;
      if (i !== last && i >= 0) onWord((last = i));
    }, 30);
    return new Promise((resolve) => {
      this.finish = resolve;
      src.onended = () => this.stop();
      // If the audio clock stalls (device switch, phone call), never hang the conversation.
      this.safety = window.setTimeout(() => this.finish === resolve && this.stop(), (line.buffer.duration + 1.5) * 1000);
    });
  }

  stop() {
    clearInterval(this.ticker);
    clearTimeout(this.safety);
    if (this.source) {
      this.source.onended = null;
      try { this.source.stop(); } catch { /* not started */ }
      this.source.disconnect();
      this.source = null;
    }
    const f = this.finish;
    this.finish = null;
    f?.();
  }

  /** Stop speaking and drop every line still waiting to be synthesised. */
  cancel() {
    this.stop();
    this.epoch++;
    this.worker?.postMessage({ type: 'flush' });
    this.pending.forEach((p) => p.reject(new Error('cancelled')));
    this.pending.clear();
  }

  level() {
    return this.source ? analyserLevel(this.analyser, this.levelBuf) : 0;
  }

  dispose() {
    this.cancel();
    this.worker?.terminate();
    this.worker = null;
    this.out.disconnect();
    this.input.disconnect();
  }
}

/** Synthetic stereo room: decaying filtered noise. */
function impulse(ctx: BaseAudioContext, seconds: number, decay: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      lp = lp * 0.6 + (Math.random() * 2 - 1) * 0.4;
      d[i] = lp * (1 - i / len) ** decay;
    }
  }
  return buf;
}
