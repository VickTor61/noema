import { el } from './dom';

/** Short, non-blocking notices at the top of the screen. */
export class Toasts {
  readonly root = el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });

  show(text: string, tone: 'info' | 'error' = 'info') {
    const t = el('div', { class: `toast ${tone}`, text });
    this.root.append(t);
    requestAnimationFrame(() => t.classList.add('in'));
    const ttl = tone === 'error' ? 7000 : 3500;
    setTimeout(() => {
      t.classList.remove('in');
      setTimeout(() => t.remove(), 400);
    }, ttl);
    while (this.root.children.length > 3) this.root.firstElementChild?.remove();
  }
}
