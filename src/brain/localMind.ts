import type { WebWorkerMLCEngine } from '@mlc-ai/web-llm';
import type { ChatMessage } from '../core/types';
import type { LoadProgress, Mind } from './types';

/** Open-weight model running entirely on the user's GPU via WebGPU (WebLLM). */
export class LocalMind implements Mind {
  private engine: WebWorkerMLCEngine | null = null;
  private worker: Worker | null = null;

  constructor(private model: string, readonly label: string) {}

  static async supported(): Promise<boolean> {
    return !!(await adapter());
  }

  /** GPUs without 16-bit float shaders need the f32 build of the same weights. */
  private async resolveModel(): Promise<string> {
    const a = await adapter();
    return a && !a.features.has('shader-f16') ? this.model.replace('q4f16_1', 'q4f32_1') : this.model;
  }

  async load(onProgress: (p: LoadProgress) => void) {
    this.model = await this.resolveModel();
    // WebLLM is large; fetch it only when an on-device mind is actually used.
    const { CreateWebWorkerMLCEngine, hasModelInCache } = await import('@mlc-ai/web-llm');
    const cached = await hasModelInCache(this.model).catch(() => false);
    onProgress({ progress: 0, text: cached ? 'Recalling from memory' : 'Downloading open model weights' });
    this.worker = new Worker(new URL('./llm.worker.ts', import.meta.url), { type: 'module' });
    try {
      this.engine = await CreateWebWorkerMLCEngine(this.worker, this.model, {
        initProgressCallback: (r) => {
          const compiling = /shader|compil|gpu/i.test(r.text) && r.progress >= 0.99;
          onProgress({
            progress: r.progress,
            text: compiling ? 'Warming up the GPU' : cached ? 'Recalling from memory' : 'Downloading open model weights',
          });
        },
      });
    } catch (err) {
      this.dispose();
      const detail = err instanceof Error ? err.message : String(err ?? '');
      throw new Error(
        /memory|allocate|OOM|device.*lost/i.test(detail)
          ? 'Your GPU ran out of memory for this model. Pick a smaller one in Settings, or use a cloud key.'
          : `The on-device model could not start on this GPU. Try a smaller model or a cloud key in Settings.${detail ? ` (${detail.slice(0, 120)})` : ''}`,
      );
    }
  }

  async *stream(messages: ChatMessage[], signal: AbortSignal): AsyncIterable<string> {
    const engine = this.engine;
    if (!engine) throw new Error('Model not loaded');
    const onAbort = () => engine.interruptGenerate();
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      const chunks = await engine.chat.completions.create({
        messages,
        stream: true,
        temperature: 0.7,
        top_p: 0.9,
        max_tokens: 320,
      });
      if (signal.aborted) {
        engine.interruptGenerate();
        return;
      }
      for await (const chunk of chunks) {
        if (signal.aborted) break;
        const d = chunk.choices[0]?.delta?.content;
        if (d) yield d;
      }
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  }

  dispose() {
    this.engine?.unload().catch(() => {});
    this.worker?.terminate();
    this.engine = null;
    this.worker = null;
  }
}

type Adapter = { features: { has(f: string): boolean } };

async function adapter(): Promise<Adapter | null> {
  try {
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<Adapter | null> } }).gpu;
    return gpu ? await gpu.requestAdapter() : null;
  } catch {
    return null;
  }
}
