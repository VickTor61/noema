import { Emitter } from '../core/emitter';
import type { Prepared, VoiceEngine } from './types';
import { words } from './timing';

type SpeakerEvents = {
  line: { text: string; words: string[] };
  word: number;
  lineEnd: void;
  /** Queue empty and the producer has finished. */
  done: void;
};

/**
 * Plays sentences in order as they arrive, synthesising ahead so the next
 * line is ready the moment the current one ends.
 */
export class Speaker extends Emitter<SpeakerEvents> {
  private queue: Promise<Prepared>[] = [];
  private closed = false;
  private running = false;
  private epoch = 0;

  constructor(private engine: VoiceEngine) {
    super();
  }

  setEngine(engine: VoiceEngine) {
    this.cancel();
    this.engine = engine;
  }

  /** Begin a new reply. */
  open() {
    this.cancel();
    this.closed = false;
  }

  push(text: string) {
    const p = this.engine.prepare(text);
    p.catch(() => {}); // surfaced when played
    this.queue.push(p);
    if (!this.running) void this.run(this.epoch);
  }

  /** No more lines are coming for this reply. */
  close() {
    this.closed = true;
    if (!this.running && this.queue.length === 0) this.emit('done', undefined);
  }

  cancel() {
    this.epoch++;
    this.queue = [];
    this.running = false;
    this.engine.cancel();
  }

  get busy() {
    return this.running || this.queue.length > 0;
  }

  private async run(epoch: number) {
    this.running = true;
    while (this.queue.length && epoch === this.epoch) {
      const next = this.queue.shift()!;
      let line: Prepared;
      try {
        line = await next;
      } catch (err) {
        if (epoch === this.epoch) console.warn('Voice failed to render a line', err);
        continue;
      }
      if (epoch !== this.epoch) return;
      this.emit('line', { text: line.text, words: words(line.text) });
      await this.engine.play(line, (i) => epoch === this.epoch && this.emit('word', i));
      if (epoch !== this.epoch) return;
      this.emit('lineEnd', undefined);
    }
    if (epoch !== this.epoch) return;
    this.running = false;
    if (this.closed) this.emit('done', undefined);
  }
}
