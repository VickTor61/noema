import { Emitter } from './emitter';
import { SentenceStream } from './sentences';
import { saveSettings, type Settings } from './settings';
import type { ChatMessage, Mood, Signals } from './types';
import { createMind, type Mind } from '../brain';
import { GREETINGS, systemPrompt } from '../brain/persona';
import type { LoadProgress } from '../brain/types';
import { createEars, type Ears } from '../ears';
import { Mic } from '../audio/mic';
import { unlockAudio } from '../audio/context';
import { createVoice, Speaker, SystemVoice, type VoiceEngine } from '../voice';

export type Notice = { text: string; tone: 'info' | 'error' };

type Events = {
  mood: Mood;
  progress: LoadProgress | null;
  /** What the user is saying (partial) or said (final). Empty text clears. */
  user: { text: string; final: boolean };
  line: { text: string; words: string[] };
  word: number;
  lineEnd: void;
  notice: Notice;
  transcript: ChatMessage[];
};

const MAX_TURNS = 10;
/** If the mind goes silent this long, give up on the turn rather than hang. */
const FIRST_TOKEN_MS = 45_000;
const BETWEEN_TOKENS_MS = 20_000;

/**
 * The conversation loop: hearing → thinking → speaking → hearing.
 * Owns the engines and is the only place state transitions happen.
 */
export class Conductor extends Emitter<Events> {
  private mood: Mood = 'dormant';
  private mind: Mind;
  private ears: Ears;
  private voice: VoiceEngine;
  private readonly speaker: Speaker;
  private readonly mic = new Mic();
  private history: ChatMessage[] = [];
  private turn: AbortController | null = null;
  private spoken = '';
  /** Whether this turn's full reply is already in history. */
  private committed = false;
  private relisten = 0;
  /** The current speech is a scripted line (greeting), not part of the dialogue. */
  private scripted = false;
  private awake = false;
  private loading: Promise<void> | null = null;
  private unbindEars: (() => void)[] = [];

  constructor(private settings: Settings) {
    super();
    this.mind = createMind(settings.mind);
    this.ears = createEars(settings.hearing, this.mic);
    this.voice = createVoice(settings.voice);
    this.voice.setRate(settings.rate);
    this.voice.onSlow = this.onSlowVoice;
    this.speaker = new Speaker(this.voice);
    this.speaker.on('line', (l) => {
      this.setMood('speaking');
      if (!this.scripted) this.spoken += (this.spoken ? ' ' : '') + l.text;
      this.emit('line', l);
    });
    this.speaker.on('word', (i) => this.emit('word', i));
    this.speaker.on('lineEnd', () => this.emit('lineEnd', undefined));
    this.speaker.on('done', () => this.afterReply());
    this.bindEars();
  }

  get state(): Mood {
    return this.mood;
  }

  get isAwake() {
    return this.awake;
  }

  get current(): Settings {
    return this.settings;
  }

  signals(): Signals {
    return {
      voice: this.mood === 'speaking' ? this.voice.level() : 0,
      mic: this.mood === 'listening' ? this.mic.level() : 0,
    };
  }

  /** First interaction: unlock audio, ask for the mic, load every engine. */
  async wake() {
    if (this.loading) return this.loading;
    await unlockAudio();
    primeSpeechSynthesis();
    // Ask for the microphone now, while we still hold the user's gesture. In browser-hearing
    // mode the stream only feeds the level meter, and on phones a second capture can starve the
    // recogniser, so skip it there.
    const wantMic = this.settings.hearing === 'local' || !matchMedia('(pointer: coarse)').matches;
    const micReady = wantMic
      ? this.mic.open(this.settings.hearing === 'local').catch(() => {
          this.emit('notice', { text: 'No microphone access. You can still type to Noema.', tone: 'error' });
        })
      : Promise.resolve();
    this.loading = this.loadEngines().then(async () => {
      await micReady;
      this.awake = true;
      this.emit('progress', null);
      this.setMood('idle');
      // Not awaited: the user may cut the greeting short, and waking is already done.
      void this.say(GREETINGS[Math.floor(Math.random() * GREETINGS.length)]);
    });
    this.loading.catch((err: unknown) => {
      console.error('Wake failed', err);
      this.loading = null;
      this.mic.close();
      this.emit('progress', null);
      this.setMood('dormant');
      this.emit('notice', { text: errorText(err, 'Noema could not wake.'), tone: 'error' });
    });
    return this.loading;
  }

  private async loadEngines() {
    const parts = { mind: 0, voice: 0, ears: 0 };
    const weight = this.settings.mind.kind === 'local' ? { mind: 0.86, voice: 0.1, ears: 0.04 } : { mind: 0.05, voice: 0.85, ears: 0.1 };
    let label = 'Waking';
    const report = (key: keyof typeof parts) => (p: LoadProgress) => {
      parts[key] = p.progress ?? parts[key];
      if (key === 'mind' || parts.mind >= 1) label = p.text;
      const total = parts.mind * weight.mind + parts.voice * weight.voice + parts.ears * weight.ears;
      this.emit('progress', { progress: Math.min(1, total), text: label });
    };
    this.emit('progress', { progress: 0, text: label });

    const voice = this.voice.load(report('voice')).catch(async (err) => {
      // A neural voice is a luxury; never let it block the conversation.
      console.warn(err);
      this.emit('notice', { text: 'Neural voice unavailable here; using the system voice.', tone: 'info' });
      this.swapVoice(new SystemVoice(''));
      await this.voice.load(() => {});
    });
    const ears = this.ears.load(report('ears')).catch((err: Error) => {
      this.emit('notice', { text: `Hearing unavailable: ${err.message}`, tone: 'error' });
    });
    await Promise.all([this.mind.load(report('mind')), voice, ears]);
    parts.mind = parts.voice = parts.ears = 1;
  }

  /** Speak a scripted line outside the model (greeting, errors). */
  private say(text: string): Promise<void> {
    return new Promise((resolve) => {
      this.turn?.abort();
      this.speaker.open();
      this.scripted = true;
      const off = this.speaker.on('done', () => { off(); resolve(); });
      this.speaker.push(text);
      this.speaker.close();
    });
  }

  async listen() {
    if (!this.awake) return;
    this.interrupt(false);
    this.setMood('listening');
    this.emit('user', { text: '', final: false });
    try {
      await this.ears.start();
    } catch (err) {
      this.setMood('idle');
      this.emit('notice', { text: (err as Error).message || 'Could not start listening.', tone: 'error' });
    }
  }

  stopListening() {
    this.ears.stop();
    if (this.mood === 'listening') this.setMood('idle');
    this.emit('user', { text: '', final: false });
  }

  /** Stop whatever Noema is doing. Keeps what was already said in memory. */
  interrupt(toIdle = true) {
    const wasReplying = this.mood === 'thinking' || this.mood === 'speaking';
    this.turn?.abort();
    this.turn = null;
    this.speaker.cancel();
    this.ears.stop();
    if (wasReplying && !this.scripted) {
      // Memory holds only what the user actually heard; an unanswered question is dropped
      // so the next request never carries two user turns in a row.
      const heard = this.spoken ? this.spoken + ' —' : '';
      if (this.committed) {
        if (heard) this.history[this.history.length - 1].content = heard;
        else this.history.pop();
      } else if (heard) this.history.push({ role: 'assistant', content: heard });
      if (!heard && this.history.at(-1)?.role === 'user') this.history.pop();
      this.emit('transcript', this.history);
    }
    this.spoken = '';
    this.committed = false;
    this.scripted = false;
    if (toIdle && this.awake) this.setMood('idle');
  }

  /** One full turn: user text in, spoken reply out. */
  async ask(text: string) {
    text = text.trim();
    if (!text || !this.awake) return;
    this.interrupt(false);
    this.emit('user', { text, final: true });
    this.history.push({ role: 'user', content: text });
    this.emit('transcript', this.history);
    this.setMood('thinking');

    const turn = new AbortController();
    this.turn = turn;
    this.spoken = '';
    this.speaker.open();
    const sentences = new SentenceStream();
    let full = '';
    let watchdog = 0;
    const arm = (ms: number) => {
      clearTimeout(watchdog);
      watchdog = window.setTimeout(() => {
        if (this.turn !== turn) return;
        this.interrupt();
        if (this.history.at(-1)?.role === 'user') this.history.pop();
        this.emit('notice', { text: 'The mind stopped responding. Try again, or pick another model in Settings.', tone: 'error' });
      }, ms);
    };
    arm(FIRST_TOKEN_MS);

    try {
      const messages = [systemPrompt(), ...this.history.slice(-MAX_TURNS * 2)];
      for await (const delta of this.mind.stream(messages, turn.signal)) {
        if (turn.signal.aborted) break;
        arm(BETWEEN_TOKENS_MS);
        full += delta;
        for (const s of sentences.push(delta)) this.speaker.push(s);
      }
      clearTimeout(watchdog);
      if (turn.signal.aborted) return;
      for (const s of sentences.flush()) this.speaker.push(s);
      const reply = sentencesToText(full);
      if (!reply) throw new Error('The model returned nothing. Try again.');
      this.commitAssistant(reply);
      this.committed = true;
      this.speaker.close();
    } catch (err) {
      clearTimeout(watchdog);
      if (turn.signal.aborted) return;
      this.speaker.cancel();
      this.emit('notice', { text: errorText(err, 'Something went wrong.'), tone: 'error' });
      this.history.pop();
      this.setMood('idle');
    }
  }

  private commitAssistant(text: string) {
    this.history.push({ role: 'assistant', content: text });
    this.emit('transcript', this.history);
  }

  private afterReply() {
    if (this.turn && !this.turn.signal.aborted) this.turn = null;
    this.spoken = '';
    this.committed = false;
    this.scripted = false;
    if (!this.awake) return;
    if (this.settings.handsFree && (this.mic.active || this.settings.hearing === 'browser')) {
      // Let the voice's reverb tail fade so Noema doesn't hear itself.
      this.setMood('idle');
      clearTimeout(this.relisten);
      this.relisten = window.setTimeout(() => this.mood === 'idle' && this.awake && void this.listen(), 450);
    } else this.setMood('idle');
  }

  private bindEars() {
    this.unbindEars.forEach((f) => f());
    this.unbindEars = [
      this.ears.on('partial', (t) => this.mood === 'listening' && this.emit('user', { text: t, final: false })),
      this.ears.on('utterance', (t) => void this.ask(t)),
      this.ears.on('error', (m) => {
        this.emit('notice', { text: m, tone: 'error' });
        if (this.mood === 'listening') this.setMood('idle');
      }),
    ];
  }

  private onSlowVoice = () =>
    this.emit('notice', { text: 'This device renders the neural voice slowly. For instant replies, choose System voice in Settings.', tone: 'info' });

  private swapVoice(v: VoiceEngine) {
    this.voice.dispose();
    this.voice = v;
    this.voice.onSlow = this.onSlowVoice;
    this.voice.setRate(this.settings.rate);
    this.speaker.setEngine(v);
  }

  /** Apply new settings, reloading only the engines that changed. */
  async apply(next: Settings) {
    // Never tear engines down mid-load: let waking finish (or fail) first.
    if (this.loading && !this.awake) await this.loading.catch(() => {});
    const prev = this.settings;
    this.settings = next;
    saveSettings(next);
    this.interrupt();
    this.voice.setRate(next.rate);
    if (!this.awake && !this.loading) {
      this.mind.dispose();
      this.mind = createMind(next.mind);
      this.ears.dispose();
      this.ears = createEars(next.hearing, this.mic);
      this.bindEars();
      this.swapVoice(createVoice(next.voice));
      return;
    }

    const tasks: Promise<unknown>[] = [];
    const progress = (p: LoadProgress) => this.emit('progress', p);
    if (JSON.stringify(prev.mind) !== JSON.stringify(next.mind)) {
      this.mind.dispose();
      this.mind = createMind(next.mind);
      tasks.push(this.mind.load(progress));
    }
    if (prev.hearing !== next.hearing) {
      this.ears.dispose();
      this.ears = createEars(next.hearing, this.mic);
      this.bindEars();
      if (next.hearing === 'local') tasks.push(this.mic.open(true).catch(() => {}));
      tasks.push(this.ears.load(progress));
    }
    if (JSON.stringify(prev.voice) !== JSON.stringify(next.voice)) {
      this.swapVoice(createVoice(next.voice));
      tasks.push(this.voice.load(progress));
    }
    if (!tasks.length) return;
    this.setMood('thinking');
    try {
      await Promise.all(tasks);
      this.emit('progress', null);
      if (this.mood === 'thinking') this.setMood('idle');
      this.emit('notice', { text: 'Settings applied.', tone: 'info' });
    } catch (err) {
      this.emit('progress', null);
      if (this.mood === 'thinking') this.setMood('idle');
      this.emit('notice', { text: errorText(err, 'Could not apply settings.'), tone: 'error' });
    }
  }

  clearMemory() {
    this.interrupt();
    this.history = [];
    this.emit('transcript', this.history);
  }

  private setMood(m: Mood) {
    if (m === this.mood) return;
    this.mood = m;
    this.emit('mood', m);
  }
}

const sentencesToText = (s: string) => s.replace(/<think>[\s\S]*?(?:<\/think>|$)/g, '').trim();

/** iOS only lets speech start inside a gesture; an empty utterance unlocks it for later. */
function primeSpeechSynthesis() {
  if (!('speechSynthesis' in globalThis)) return;
  try {
    const u = new SpeechSynthesisUtterance('');
    u.volume = 0;
    speechSynthesis.speak(u);
  } catch {
    /* not supported */
  }
}

/** A readable message from anything thrown. */
export function errorText(err: unknown, fallback: string): string {
  const m = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  return m.trim() || fallback;
}
