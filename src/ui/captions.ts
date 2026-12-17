import { el } from './dom';

const HOLD_AFTER_REPLY_MS = 4200;

/**
 * Cinematic subtitles. The assistant's line appears whole but dim, and each
 * word lights as it is spoken; the user's words stream in as they are heard.
 */
export class Captions {
  readonly root = el('div', { class: 'captions', 'aria-live': 'polite', role: 'log' });
  private readonly speaker = el('div', { class: 'cap-speaker' });
  private readonly line = el('p', { class: 'cap-line' });
  private spans: HTMLSpanElement[] = [];
  private fadeTimer = 0;
  private lit = -1;

  constructor() {
    this.root.append(this.speaker, this.line);
  }

  /** Show what the user is saying. */
  user(text: string, final: boolean) {
    clearTimeout(this.fadeTimer);
    if (!text) {
      if (this.root.dataset.who === 'you') this.hide();
      return;
    }
    this.root.dataset.who = 'you';
    this.root.classList.toggle('pending', !final);
    this.speaker.textContent = '[You]';
    this.line.textContent = text;
    this.spans = [];
    this.show();
  }

  /** A new line from Noema; words start dim. */
  assistantLine(words: string[]) {
    clearTimeout(this.fadeTimer);
    this.root.dataset.who = 'noema';
    this.root.classList.remove('pending');
    this.speaker.textContent = '[Noema]';
    this.line.replaceChildren();
    this.spans = words.map((w, i) => {
      const s = el('span', { class: 'w', text: w });
      s.style.setProperty('--i', String(i));
      return s;
    });
    this.spans.forEach((s, i) => this.line.append(s, i < this.spans.length - 1 ? ' ' : ''));
    this.lit = -1;
    // Restart the line-in animation.
    this.line.classList.remove('enter');
    void this.line.offsetWidth;
    this.line.classList.add('enter');
    this.show();
  }

  word(i: number) {
    for (let k = this.lit + 1; k <= i && k < this.spans.length; k++) this.spans[k].classList.add('on');
    this.lit = Math.max(this.lit, i);
  }

  lineEnd() {
    this.word(this.spans.length - 1);
  }

  /** The reply is over; let the last line linger, then fade. */
  settle() {
    clearTimeout(this.fadeTimer);
    this.fadeTimer = window.setTimeout(() => this.hide(), HOLD_AFTER_REPLY_MS);
  }

  /** A line that is not dialogue (status, errors). */
  system(text: string) {
    clearTimeout(this.fadeTimer);
    this.root.dataset.who = 'system';
    this.root.classList.remove('pending');
    this.speaker.textContent = '';
    this.line.textContent = text;
    this.spans = [];
    this.show();
    this.fadeTimer = window.setTimeout(() => this.hide(), 5000);
  }

  private show() {
    this.root.classList.add('visible');
  }

  hide() {
    this.root.classList.remove('visible');
  }
}
