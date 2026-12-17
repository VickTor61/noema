import {
  CLOUD_PRESETS,
  LOCAL_MODELS,
  NEURAL_VOICES,
  type CloudProvider,
  type Settings,
} from '../core/settings';
import { SystemVoice } from '../voice';
import { button, el } from './dom';

export interface Capabilities {
  webgpu: boolean;
  speechRecognition: boolean;
}

/** Slide-over settings. Edits a draft; nothing changes until Apply. */
export class SettingsPanel {
  readonly root = el('aside', { class: 'sheet sheet-right', 'aria-label': 'Settings', 'aria-hidden': 'true' });
  private readonly body = el('div', { class: 'sheet-body' });
  private readonly applyBtn = el('button', { class: 'primary-btn', type: 'button', text: 'Apply' });
  private draft!: Settings;
  private systemVoices: SpeechSynthesisVoice[] = [];

  constructor(
    private readonly caps: Capabilities,
    private readonly onApply: (s: Settings) => void,
  ) {
    const close = button('Close settings', 'close');
    close.addEventListener('click', () => this.toggle(false));
    this.applyBtn.addEventListener('click', () => {
      this.onApply(structuredClone(this.draft));
      this.toggle(false);
    });
    this.root.append(
      el('header', { class: 'sheet-head' }, el('h2', { text: 'Settings' }), close),
      this.body,
      el('footer', { class: 'sheet-foot' }, el('p', { class: 'fine', text: 'Models download once and are cached by your browser. Keys stay in this browser.' }), this.applyBtn),
    );
    if ('speechSynthesis' in globalThis) SystemVoice.voices().then((v) => { this.systemVoices = v; if (this.open) this.render(); });
  }

  get open() {
    return this.root.classList.contains('open');
  }

  toggle(force: boolean | undefined, current?: Settings) {
    const open = force ?? !this.open;
    if (open && current) {
      this.draft = structuredClone(current);
      this.render();
    }
    this.root.classList.toggle('open', open);
    this.root.setAttribute('aria-hidden', String(!open));
    if (open) (this.root.querySelector('button, input, select') as HTMLElement | null)?.focus();
  }

  private render() {
    const d = this.draft;
    this.body.replaceChildren(
      this.section('Mind', 'The language model that thinks and replies.',
        this.segmented('mind-kind', [
          ['local', 'On this device', !this.caps.webgpu],
          ['cloud', 'Cloud, with your key', false],
        ], d.mind.kind, (v) => {
          d.mind = v === 'local'
            ? { kind: 'local', model: LOCAL_MODELS[0].id }
            : { kind: 'cloud', provider: 'groq', model: CLOUD_PRESETS.groq.model, key: this.savedKey('groq') };
          this.render();
        }),
        d.mind.kind === 'local' ? this.localMind() : this.cloudMind(),
      ),
      this.section('Voice', 'How Noema sounds.',
        this.segmented('voice-kind', [
          ['neural', 'Neural, on device', false],
          ['system', 'System voice', !('speechSynthesis' in globalThis)],
        ], d.voice.kind, (v) => {
          d.voice = v === 'neural' ? { kind: 'neural', voice: NEURAL_VOICES[0].id } : { kind: 'system', voiceURI: '' };
          this.render();
        }),
        d.voice.kind === 'neural'
          ? this.select('voice-neural', 'Character', NEURAL_VOICES.map((v) => [v.id, `${v.label} · ${v.note}`]), d.voice.voice, (v) => {
              d.voice = { kind: 'neural', voice: v };
            })
          : this.select('voice-system', 'System voice',
              [['', 'Best available'], ...this.systemVoices.filter((v) => /^en/i.test(v.lang)).map((v) => [v.voiceURI, `${v.name} (${v.lang})`] as [string, string])],
              d.voice.voiceURI, (v) => { d.voice = { kind: 'system', voiceURI: v }; }),
        this.range('rate', 'Pace', 0.8, 1.3, 0.05, d.rate, (v) => { d.rate = v; }),
      ),
      this.section('Hearing', 'How your speech becomes text.',
        this.segmented('hearing', [
          ['browser', 'Browser, fastest', !this.caps.speechRecognition],
          ['local', 'On device, private', false],
        ], d.hearing, (v) => { d.hearing = v as Settings['hearing']; this.render(); }),
        el('p', { class: 'fine', text: d.hearing === 'browser'
          ? 'Uses your browser\u2019s recogniser, which may send audio to its vendor.'
          : 'Moonshine runs in this tab. A 60 MB download on first use.' }),
      ),
      this.section('Conversation', '',
        this.toggleRow('hands-free', 'Keep listening after each reply', d.handsFree, (v) => { d.handsFree = v; }),
      ),
    );
  }

  private localMind() {
    const d = this.draft.mind as Extract<Settings['mind'], { kind: 'local' }>;
    return el('div', { class: 'stack' },
      this.select('local-model', 'Model', LOCAL_MODELS.map((m) => [m.id, `${m.label} · ${m.size} · ${m.note}`]), d.model, (v) => { d.model = v; }),
      el('p', { class: 'fine', text: 'Runs on your GPU with WebGPU. Nothing you say leaves this device.' }),
    );
  }

  private cloudMind() {
    const d = this.draft.mind as Extract<Settings['mind'], { kind: 'cloud' }>;
    const preset = CLOUD_PRESETS[d.provider];
    const link = preset.keyUrl ? el('a', { href: preset.keyUrl, target: '_blank', rel: 'noopener', text: `Get a free ${preset.label} key` }) : null;
    return el('div', { class: 'stack' },
      this.select('cloud-provider', 'Provider', (Object.keys(CLOUD_PRESETS) as CloudProvider[]).map((k) => [k, CLOUD_PRESETS[k].label]), d.provider, (v) => {
        const p = v as CloudProvider;
        this.draft.mind = { kind: 'cloud', provider: p, model: CLOUD_PRESETS[p].model, key: this.savedKey(p), baseUrl: p === 'custom' ? CLOUD_PRESETS.custom.baseUrl : undefined };
        this.render();
      }),
      this.input('cloud-key', 'API key', 'password', d.key, d.provider === 'custom' ? 'Optional' : 'Paste your key', (v) => { d.key = v.trim(); }),
      this.input('cloud-model', 'Model', 'text', d.model, preset.model, (v) => { d.model = v.trim(); }),
      d.provider === 'custom' ? this.input('cloud-url', 'Endpoint', 'url', d.baseUrl ?? preset.baseUrl, preset.baseUrl, (v) => { d.baseUrl = v.trim(); }) : null,
      link ? el('p', { class: 'fine' }, link) : null,
    );
  }

  /** Reuse a key the user already entered for this provider. */
  private savedKey(p: CloudProvider): string {
    try {
      const s = JSON.parse(localStorage.getItem('noema.settings.v1') ?? '{}') as Partial<Settings>;
      return s.mind?.kind === 'cloud' && s.mind.provider === p ? s.mind.key : '';
    } catch {
      return '';
    }
  }

  private section(title: string, hint: string, ...children: (Node | null)[]) {
    return el('section', { class: 'set' }, el('h3', { text: title }), hint ? el('p', { class: 'hint', text: hint }) : null, ...children);
  }

  private segmented(id: string, options: [string, string, boolean][], value: string, onChange: (v: string) => void) {
    const group = el('div', { class: 'seg', role: 'radiogroup', id });
    for (const [v, label, disabled] of options) {
      const b = el('button', { type: 'button', role: 'radio', 'aria-checked': String(v === value), text: label });
      b.disabled = disabled;
      if (disabled) b.title = 'Not supported in this browser';
      b.addEventListener('click', () => onChange(v));
      group.append(b);
    }
    return group;
  }

  private select(id: string, label: string, options: [string, string][], value: string, onChange: (v: string) => void) {
    const s = el('select', { id });
    for (const [v, t] of options) {
      const o = el('option', { value: v, text: t });
      o.selected = v === value;
      s.append(o);
    }
    s.addEventListener('change', () => onChange(s.value));
    return el('label', { class: 'field', for: id }, el('span', { text: label }), s);
  }

  private input(id: string, label: string, type: string, value: string, placeholder: string, onChange: (v: string) => void) {
    const i = el('input', { id, type, placeholder, autocomplete: 'off', spellcheck: 'false' });
    i.value = value;
    i.addEventListener('input', () => onChange(i.value));
    return el('label', { class: 'field', for: id }, el('span', { text: label }), i);
  }

  private range(id: string, label: string, min: number, max: number, step: number, value: number, onChange: (v: number) => void) {
    const out = el('output', { text: `${value.toFixed(2)}×` });
    const i = el('input', { id, type: 'range', min: String(min), max: String(max), step: String(step) });
    i.value = String(value);
    i.addEventListener('input', () => { onChange(+i.value); out.textContent = `${(+i.value).toFixed(2)}×`; });
    return el('label', { class: 'field', for: id }, el('span', {}, label, ' ', out), i);
  }

  private toggleRow(id: string, label: string, value: boolean, onChange: (v: boolean) => void) {
    const i = el('input', { id, type: 'checkbox', role: 'switch' });
    i.checked = value;
    i.addEventListener('change', () => onChange(i.checked));
    return el('label', { class: 'switch', for: id }, el('span', { text: label }), i);
  }
}
