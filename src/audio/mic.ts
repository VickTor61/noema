import { analyserLevel, audioContext } from './context';

/** addModule must run once per context; registerProcessor throws on a repeat. */
const workletAdded = new WeakSet<BaseAudioContext>();

const WORKLET = `
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor('noema-tap', Tap);
`;

/**
 * Microphone with a level meter and an optional 16 kHz PCM tap
 * for on-device speech recognition.
 */
export class Mic {
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private tap: AudioWorkletNode | null = null;
  private buf = new Float32Array(1024);
  private pcmListener: ((pcm16k: Float32Array) => void) | null = null;
  private tail = new Float32Array(0);
  private phase = 0;

  private opening: Promise<void> | null = null;
  private tapping: Promise<void> | null = null;

  get active() {
    return !!this.stream;
  }

  /** Safe to call repeatedly and concurrently. */
  async open(withPcm = false) {
    this.opening ??= this.start().catch((err) => {
      this.opening = null;
      throw err;
    });
    await this.opening;
    if (withPcm) {
      this.tapping ??= this.attachTap().catch((err) => {
        this.tapping = null;
        throw err;
      });
      await this.tapping;
    }
  }

  private async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    const ctx = audioContext();
    this.source = ctx.createMediaStreamSource(this.stream);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.source.connect(this.analyser);
  }

  private async attachTap() {
    const ctx = audioContext();
    if (!workletAdded.has(ctx)) {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      workletAdded.add(ctx);
    }
    this.tap = new AudioWorkletNode(ctx, 'noema-tap');
    const ratio = ctx.sampleRate / 16000;
    this.tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (!this.pcmListener) return;
      this.pcmListener(this.downsample(e.data, ratio));
    };
    this.source!.connect(this.tap);
    // Worklets only run when connected to the graph's output; keep it silent.
    const mute = ctx.createGain();
    mute.gain.value = 0;
    this.tap.connect(mute).connect(ctx.destination);
  }

  /** Box-filter decimation with carried remainder; adequate for speech recognition. */
  private downsample(input: Float32Array, ratio: number): Float32Array {
    if (ratio === 1) return input;
    const data = new Float32Array(this.tail.length + input.length);
    data.set(this.tail);
    data.set(input, this.tail.length);
    const out = new Float32Array(Math.max(0, Math.floor((data.length - this.phase) / ratio)));
    let pos = this.phase;
    let n = 0;
    while (pos + ratio <= data.length && n < out.length) {
      const a = Math.floor(pos), b = Math.floor(pos + ratio);
      let sum = 0;
      for (let i = a; i < b; i++) sum += data[i];
      out[n++] = sum / Math.max(1, b - a);
      pos += ratio;
    }
    const used = Math.floor(pos);
    this.tail = data.slice(used);
    this.phase = pos - used;
    return out.subarray(0, n);
  }

  onPcm(fn: ((pcm16k: Float32Array) => void) | null) {
    this.pcmListener = fn;
  }

  level(): number {
    return this.analyser ? analyserLevel(this.analyser, this.buf) : 0;
  }

  close() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.source?.disconnect();
    this.tap?.disconnect();
    this.stream = null;
    this.source = null;
    this.analyser = null;
    this.tap = null;
    this.pcmListener = null;
    this.opening = null;
    this.tapping = null;
  }
}
