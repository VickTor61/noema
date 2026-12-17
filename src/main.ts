import '@fontsource-variable/inter';
import '@fontsource-variable/inter/wght-italic.css';
import '@fontsource-variable/inter-tight';
import './ui/styles.css';

import { Stage } from './scene/stage';
import { Conductor } from './core/conductor';
import { defaults, loadSettings, type Settings } from './core/settings';
import { LocalMind } from './brain/localMind';
import { BrowserEars } from './ears';
import { Hud } from './ui/hud';
import { Captions } from './ui/captions';
import { Toasts } from './ui/toast';
import { TranscriptPanel } from './ui/transcript';
import { SettingsPanel } from './ui/settingsPanel';

async function boot() {
  const caps = { webgpu: await LocalMind.supported(), speechRecognition: BrowserEars.supported() };
  const settings = reconcile(loadSettings(defaults(caps)), caps);

  // --- Visuals first: the presence is alive before anything else loads ---
  const stage = new Stage(document.getElementById('stage')!);
  stage.start();

  const conductor = new Conductor(settings);
  const hud = new Hud();
  const captions = new Captions();
  const toasts = new Toasts();
  const transcript = new TranscriptPanel();
  const panel = new SettingsPanel(caps, (s) => void conductor.apply(s));
  document.getElementById('ui')!.append(captions.root, hud.root, transcript.root, panel.root, toasts.root);

  // --- Conductor → view ---
  conductor.on('mood', (m) => {
    stage.setMood(m);
    hud.setMood(m);
    if (m === 'thinking' || m === 'listening') captions.lineEnd();
  });
  conductor.on('progress', (p) => hud.setProgress(p));
  conductor.on('user', ({ text, final }) => captions.user(text, final));
  conductor.on('line', ({ words }) => captions.assistantLine(words));
  conductor.on('word', (i) => captions.word(i));
  conductor.on('lineEnd', () => captions.lineEnd());
  conductor.on('mood', (m) => (m === 'idle' || m === 'listening') && captions.settle());
  conductor.on('notice', ({ text, tone }) => toasts.show(text, tone));
  conductor.on('transcript', (h) => transcript.render(h));
  transcript.render([]);
  hud.setMood('dormant');

  // Audio signals feed the visuals every frame.
  const pump = () => {
    const s = conductor.signals();
    stage.setSignals(s);
    hud.setMicLevel(s.mic);
    requestAnimationFrame(pump);
  };
  requestAnimationFrame(pump);

  // --- Actions ---
  const wake = async () => {
    const m = conductor.current.mind;
    if (m.kind === 'cloud' && !m.key && m.provider !== 'custom') {
      toasts.show(
        caps.webgpu
          ? 'Add an API key, or switch the mind to on-device.'
          : 'This browser has no WebGPU, so add a free API key to give Noema a mind.',
        'info',
      );
      panel.toggle(true, conductor.current);
      return;
    }
    hud.wakeBtn.disabled = true;
    try {
      await conductor.wake();
      hud.awaken();
    } catch {
      hud.dormant();
    }
  };

  const talk = () => {
    if (!conductor.isAwake) return void wake();
    if (conductor.state === 'listening') conductor.stopListening();
    else void conductor.listen();
  };

  hud.wakeBtn.addEventListener('click', wake);
  hud.micBtn.addEventListener('click', talk);
  hud.stopBtn.addEventListener('click', () => conductor.interrupt());
  hud.typeBtn.addEventListener('click', () => hud.toggleComposer());
  hud.settingsBtn.addEventListener('click', () => { transcript.toggle(false); panel.toggle(undefined, conductor.current); });
  hud.transcriptBtn.addEventListener('click', () => { panel.toggle(false); transcript.toggle(); });
  transcript.clear.addEventListener('click', () => conductor.clearMemory());

  hud.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = hud.input.value.trim();
    if (!text) return;
    hud.input.value = '';
    if (!conductor.isAwake) return void wake();
    void conductor.ask(text);
  });

  // Tap the presence itself to talk or to cut it off.
  document.getElementById('stage')!.addEventListener('click', () => {
    if (!conductor.isAwake) return;
    if (conductor.state === 'speaking' || conductor.state === 'thinking') conductor.interrupt();
    else talk();
  });

  addEventListener('keydown', (e) => {
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
    if (e.key === 'Escape') {
      const replying = conductor.state === 'speaking' || conductor.state === 'thinking';
      if (replying) conductor.interrupt();
      else if (panel.open) panel.toggle(false);
      else if (transcript.open) transcript.toggle(false);
      else if (!hud.form.hidden) hud.toggleComposer(false);
      else if (conductor.state === 'listening') conductor.stopListening();
      return;
    }
    if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) talk();
    } else if (e.key === '/') {
      e.preventDefault();
      if (conductor.isAwake) hud.toggleComposer(true);
    }
  });

  if (import.meta.env.DEV) Object.assign(window, { noema: { conductor, stage, captions } });
}

/** Saved settings may not fit this browser (e.g. no WebGPU here). */
function reconcile(s: Settings, caps: { webgpu: boolean; speechRecognition: boolean }): Settings {
  const fallback = defaults(caps);
  if (s.mind.kind === 'local' && !caps.webgpu) s.mind = fallback.mind;
  if (s.hearing === 'browser' && !caps.speechRecognition) s.hearing = 'local';
  return s;
}

void boot();
