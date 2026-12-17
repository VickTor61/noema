import { KokoroTTS } from 'kokoro-js';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
let tts: KokoroTTS | null = null;
let chain: Promise<unknown> = Promise.resolve();
let epoch = 0;

type In =
  | { type: 'load' }
  | { type: 'flush' }
  | { type: 'speak'; id: number; epoch: number; text: string; voice: string; speed: number };

self.onmessage = (e: MessageEvent<In>) => {
  const msg = e.data;
  if (msg.type === 'load') {
    void load();
    return;
  }
  if (msg.type === 'flush') {
    epoch++;
    return;
  }
  // Serialise synthesis: one sentence at a time, in arrival order.
  chain = chain.then(async () => {
    try {
      if (msg.epoch < epoch) throw new Error('cancelled');
      if (!tts) throw new Error('Voice not loaded');
      const t0 = performance.now();
      const out = await tts.generate(msg.text, { voice: msg.voice as never, speed: msg.speed });
      const ms = Math.round(performance.now() - t0);
      const audio = out.audio as Float32Array;
      self.postMessage({ type: 'audio', id: msg.id, audio, sampleRate: out.sampling_rate, ms }, { transfer: [audio.buffer] });
    } catch (err) {
      self.postMessage({ type: 'error', id: msg.id, message: String((err as Error)?.message ?? err) });
    }
  });
};

async function load() {
  try {
    const loaded = new Map<string, [number, number]>();
    tts ??= await KokoroTTS.from_pretrained(MODEL, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (p: { status: string; file?: string; loaded?: number; total?: number }) => {
        if (p.status === 'progress' && p.file && p.total) {
          loaded.set(p.file, [p.loaded ?? 0, p.total]);
          let a = 0, b = 0;
          loaded.forEach(([l, t]) => { a += l; b += t; });
          self.postMessage({ type: 'progress', progress: a / b });
        }
      },
    });
    // Warm the graph and phonemiser so the first real line starts quickly.
    await tts.generate('Ready.', { voice: 'af_heart' });
    self.postMessage({ type: 'ready' });
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err as Error)?.message ?? err) });
  }
}
