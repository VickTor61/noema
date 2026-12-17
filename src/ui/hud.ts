import type { LoadProgress } from '../brain/types';
import type { Mood } from '../core/types';
import { button, el, icon } from './dom';

const MOOD_LABEL: Record<Mood, string> = {
  dormant: 'Dormant',
  idle: 'Present',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
};

/** Wordmark, status, wake gate, loading line, control dock and composer. */
export class Hud {
  readonly root = el('div', { class: 'hud' });

  readonly transcriptBtn = button('Conversation', 'transcript');
  readonly settingsBtn = button('Settings', 'settings');
  readonly micBtn = el('button', { class: 'mic', type: 'button', 'aria-label': 'Talk', title: 'Talk (Space)' });
  readonly typeBtn = button('Type instead', 'keyboard');
  readonly stopBtn = button('Interrupt', 'stop');
  readonly wakeBtn = el('button', { class: 'wake-btn', type: 'button', text: 'Begin' });
  readonly form = el('form', { class: 'composer', autocomplete: 'off' });
  readonly input = el('input', { id: 'composer-input', type: 'text', placeholder: 'Say something to Noema…', 'aria-label': 'Message', enterkeyhint: 'send' });

  private readonly status = el('span', { class: 'status', text: MOOD_LABEL.dormant });
  private readonly gate = el('div', { class: 'gate' });
  private readonly progress = el('div', { class: 'progress', hidden: '' });
  private readonly progressBar = el('i');
  private readonly progressText = el('span', { class: 'progress-text' });
  private readonly progressPct = el('span', { class: 'progress-pct' });
  private readonly dock = el('div', { class: 'dock' });

  constructor() {
    const top = el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark', text: 'Noema' }), this.status),
      el('div', { class: 'top-actions' }, this.transcriptBtn, this.settingsBtn),
    );

    this.gate.append(
      el('p', { class: 'gate-line', text: 'A presence you can talk to.' }),
      el('p', { class: 'gate-sub', text: 'Voice in, voice out. Open-source models running in your browser.' }),
      this.wakeBtn,
      el('p', { class: 'gate-fine', text: 'Needs your microphone. Best in Chrome or Edge on a laptop or desktop.' }),
    );

    this.progress.append(
      el('div', { class: 'progress-row' }, this.progressText, this.progressPct),
      el('div', { class: 'progress-track' }, this.progressBar),
    );

    this.micBtn.append(el('span', { class: 'mic-ring' }), icon('mic'));
    const send = button('Send', 'send', 'icon-btn send');
    send.setAttribute('type', 'submit');
    this.form.append(this.input, send);
    this.form.hidden = true;

    this.dock.append(this.typeBtn, this.micBtn, this.stopBtn, el('p', { class: 'keys', text: 'Space to talk · Esc to interrupt · / to type' }));
    this.dock.hidden = true;

    this.root.append(top, this.gate, this.progress, el('div', { class: 'bottom' }, this.form, this.dock));
  }

  setMood(m: Mood) {
    document.documentElement.dataset.mood = m;
    this.status.textContent = MOOD_LABEL[m];
    this.micBtn.setAttribute('aria-label', m === 'listening' ? 'Stop listening' : 'Talk');
    this.micBtn.classList.toggle('live', m === 'listening');
    this.stopBtn.disabled = !(m === 'thinking' || m === 'speaking');
  }

  setProgress(p: LoadProgress | null) {
    if (!p) {
      this.progress.hidden = true;
      return;
    }
    this.gate.hidden = true;
    this.progress.hidden = false;
    this.progressText.textContent = p.text;
    const pct = p.progress == null ? null : Math.round(p.progress * 100);
    this.progressPct.textContent = pct == null ? '' : `${pct}%`;
    this.progressBar.style.transform = `scaleX(${pct == null ? 0.15 : Math.max(0.01, p.progress!)})`;
    this.progress.classList.toggle('indeterminate', pct == null);
  }

  /** Called once engines are up. */
  awaken() {
    this.gate.hidden = true;
    this.dock.hidden = false;
    document.documentElement.classList.add('awake');
  }

  /** Back to the gate (e.g. loading failed). */
  dormant() {
    if (document.documentElement.classList.contains('awake')) return;
    this.gate.hidden = false;
    this.wakeBtn.disabled = false;
    this.wakeBtn.textContent = 'Try again';
  }

  /** Mic level drives the ring around the talk button (0..1). */
  setMicLevel(v: number) {
    this.micBtn.style.setProperty('--level', v.toFixed(3));
  }

  toggleComposer(force?: boolean) {
    const open = force ?? !!this.form.hidden;
    this.form.hidden = !open;
    this.typeBtn.classList.toggle('on', open);
    if (open) this.input.focus();
  }
}
