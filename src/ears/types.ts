import { Emitter } from '../core/emitter';
import type { LoadProgress } from '../brain/types';

export type EarsEvents = {
  /** Best guess of what is being said right now (replaces the previous partial). */
  partial: string;
  /** A complete user turn. */
  utterance: string;
  error: string;
};

/** Turns the user's voice into complete utterances. */
export abstract class Ears extends Emitter<EarsEvents> {
  abstract readonly label: string;
  abstract load(onProgress: (p: LoadProgress) => void): Promise<void>;
  /** Begin listening for one or more utterances. Must be called from a gesture the first time. */
  abstract start(): Promise<void>;
  /** Stop listening and discard anything unfinished. */
  abstract stop(): void;
  abstract dispose(): void;
}
