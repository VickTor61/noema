import type { LoadProgress } from '../brain/types';

/** A line rendered (or ready to be rendered) to sound. */
export interface Prepared {
  text: string;
}

/** A speech engine. prepare() may run ahead of play() so lines flow without gaps. */
export interface VoiceEngine<P extends Prepared = Prepared> {
  readonly label: string;
  load(onProgress: (p: LoadProgress) => void): Promise<void>;
  prepare(text: string): Promise<P>;
  /** Resolves when the line has finished or was stopped. onWord gets the index of the word being spoken. */
  play(line: P, onWord: (index: number) => void): Promise<void>;
  /** Stop the current line. */
  stop(): void;
  /** Stop and discard every prepared or in-flight line. */
  cancel(): void;
  /** Loudness of the voice right now, 0..1. */
  level(): number;
  setRate(rate: number): void;
  /** Called once if synthesis cannot keep up with playback on this device. */
  onSlow?: () => void;
  dispose(): void;
}
