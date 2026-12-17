import type { ChatMessage } from '../core/types';

export interface LoadProgress {
  /** 0..1, or null when indeterminate */
  progress: number | null;
  text: string;
}

/** A language model that can stream a reply. */
export interface Mind {
  readonly label: string;
  load(onProgress: (p: LoadProgress) => void): Promise<void>;
  /** Streams text deltas. Aborting the signal must end the stream promptly. */
  stream(messages: ChatMessage[], signal: AbortSignal): AsyncIterable<string>;
  dispose(): void;
}
