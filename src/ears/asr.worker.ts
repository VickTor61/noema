import { pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

const MODEL = 'onnx-community/moonshine-base-ONNX';
let asr: AutomaticSpeechRecognitionPipeline | null = null;

type In = { type: 'load' } | { type: 'transcribe'; id: number; audio: Float32Array };

self.onmessage = async (e: MessageEvent<In>) => {
  const msg = e.data;
  try {
    if (msg.type === 'load') {
      asr ??= (await pipeline('automatic-speech-recognition', MODEL, {
        device: 'wasm',
        dtype: 'q8',
        progress_callback: (p: { status: string; progress?: number }) => {
          if (p.status === 'progress_total') self.postMessage({ type: 'progress', progress: (p.progress ?? 0) / 100 });
        },
      })) as AutomaticSpeechRecognitionPipeline;
      self.postMessage({ type: 'ready' });
    } else if (msg.type === 'transcribe') {
      if (!asr) throw new Error('ASR not loaded');
      const out = (await asr(msg.audio)) as { text: string };
      self.postMessage({ type: 'text', id: msg.id, text: out.text.trim() });
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: (msg as { id?: number }).id, message: String((err as Error)?.message ?? err) });
  }
};
