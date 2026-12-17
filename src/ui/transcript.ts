import type { ChatMessage } from '../core/types';
import { button, el } from './dom';

/** Slide-over history of the conversation. */
export class TranscriptPanel {
  readonly root = el('aside', { class: 'sheet sheet-left', 'aria-label': 'Conversation', 'aria-hidden': 'true' });
  private readonly list = el('ol', { class: 'tx-list' });
  private readonly empty = el('p', { class: 'tx-empty', text: 'Nothing said yet. Speak, or press / to type.' });
  readonly clear = el('button', { class: 'text-btn', type: 'button', text: 'Forget conversation' });

  constructor() {
    const close = button('Close conversation', 'close');
    close.addEventListener('click', () => this.toggle(false));
    this.root.append(
      el('header', { class: 'sheet-head' }, el('h2', { text: 'Conversation' }), close),
      this.empty,
      this.list,
      el('footer', { class: 'sheet-foot' }, this.clear),
    );
  }

  render(history: ChatMessage[]) {
    this.empty.hidden = history.length > 0;
    this.list.replaceChildren(
      ...history.map((m) =>
        el('li', { class: `tx ${m.role}` }, el('span', { class: 'tx-who', text: m.role === 'user' ? 'You' : 'Noema' }), el('p', { text: m.content })),
      ),
    );
    this.list.lastElementChild?.scrollIntoView({ block: 'end' });
  }

  get open() {
    return this.root.classList.contains('open');
  }

  toggle(force?: boolean) {
    const open = force ?? !this.open;
    this.root.classList.toggle('open', open);
    this.root.setAttribute('aria-hidden', String(!open));
    if (open) this.list.lastElementChild?.scrollIntoView({ block: 'end' });
  }
}
