import type { ChatMessage } from '../core/types';
import type { LoadProgress, Mind } from './types';

export interface CloudConfig {
  baseUrl: string;
  model: string;
  key: string;
  label: string;
  /** Extra JSON merged into the request (e.g. reasoning_effort). */
  extra?: Record<string, unknown>;
  headers?: Record<string, string>;
}

/** Any OpenAI-compatible chat endpoint, streamed over SSE straight from the browser. */
export class CloudMind implements Mind {
  readonly label: string;
  constructor(private readonly cfg: CloudConfig) {
    this.label = cfg.label;
  }

  async load(onProgress: (p: LoadProgress) => void) {
    onProgress({ progress: 1, text: `Connecting to ${this.cfg.label}` });
  }

  async *stream(messages: ChatMessage[], signal: AbortSignal): AsyncIterable<string> {
    const res = await fetch(this.cfg.baseUrl.replace(/\/$/, '') + '/chat/completions', {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        ...(this.cfg.key ? { Authorization: `Bearer ${this.cfg.key}` } : {}),
        ...this.cfg.headers,
      },
      body: JSON.stringify({
        model: this.cfg.model,
        messages,
        stream: true,
        temperature: 0.7,
        max_tokens: 400,
        ...this.cfg.extra,
      }),
    });
    if (!res.ok || !res.body) throw new Error(await describeError(res, this.cfg.label));

    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') return;
          try {
            const d = JSON.parse(data).choices?.[0]?.delta?.content;
            if (d) yield d as string;
          } catch {
            /* keep-alive or partial line */
          }
        }
      }
    } finally {
      reader.cancel().catch(() => {});
    }
  }

  dispose() {}
}

async function describeError(res: Response, label: string): Promise<string> {
  let detail = '';
  try {
    const j = await res.json();
    detail = j?.error?.message ?? j?.message ?? '';
  } catch {
    /* not JSON */
  }
  if (res.status === 401 || res.status === 403) return `${label} rejected the API key.`;
  if (res.status === 429) return `${label} is rate limiting requests. Try again in a moment.`;
  return `${label} error ${res.status}${detail ? `: ${detail}` : ''}`;
}
