/** User preferences, persisted locally. Keys never leave the browser except to their own provider. */

export type CloudProvider = 'groq' | 'gemini' | 'openrouter' | 'custom';

export type MindSetting =
  | { kind: 'local'; model: string }
  | { kind: 'cloud'; provider: CloudProvider; model: string; key: string; baseUrl?: string };

export type VoiceSetting = { kind: 'neural'; voice: string } | { kind: 'system'; voiceURI: string };

export type HearingSetting = 'browser' | 'local';

export interface Settings {
  mind: MindSetting;
  voice: VoiceSetting;
  hearing: HearingSetting;
  handsFree: boolean;
  rate: number;
}

const KEY = 'noema.settings.v1';

export const LOCAL_MODELS = [
  { id: 'Qwen3.5-2B-q4f16_1-MLC', label: 'Qwen 3.5 · 2B', size: '1.1 GB', note: 'Balanced' },
  { id: 'Qwen3.5-4B-q4f16_1-MLC', label: 'Qwen 3.5 · 4B', size: '2.4 GB', note: 'Sharpest, needs a strong GPU' },
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 · 1B', size: '0.7 GB', note: 'Light' },
  { id: 'Qwen3.5-0.8B-q4f16_1-MLC', label: 'Qwen 3.5 · 0.8B', size: '0.45 GB', note: 'Tiny, for older GPUs' },
] as const;

export const CLOUD_PRESETS: Record<CloudProvider, { label: string; baseUrl: string; model: string; keyUrl: string }> = {
  groq: { label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', keyUrl: 'https://console.groq.com/keys' },
  gemini: { label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-3.5-flash-lite', keyUrl: 'https://aistudio.google.com/apikey' },
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'google/gemma-4-26b-a4b-it:free', keyUrl: 'https://openrouter.ai/keys' },
  custom: { label: 'Custom (Ollama, LM Studio…)', baseUrl: 'http://localhost:11434/v1', model: 'llama3.2', keyUrl: '' },
};

export const NEURAL_VOICES = [
  { id: 'af_heart', label: 'Heart', note: 'warm, female' },
  { id: 'am_michael', label: 'Michael', note: 'calm, male' },
  { id: 'bm_george', label: 'George', note: 'deep, British' },
  { id: 'af_bella', label: 'Bella', note: 'bright, female' },
  { id: 'bf_emma', label: 'Emma', note: 'soft, British' },
] as const;

export function defaults(caps: { webgpu: boolean; speechRecognition: boolean }): Settings {
  return {
    mind: caps.webgpu
      ? { kind: 'local', model: LOCAL_MODELS[0].id }
      : { kind: 'cloud', provider: 'groq', model: CLOUD_PRESETS.groq.model, key: '' },
    voice: { kind: 'neural', voice: 'af_heart' },
    hearing: caps.speechRecognition ? 'browser' : 'local',
    handsFree: true,
    rate: 1,
  };
}

export function loadSettings(fallback: Settings): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return fallback;
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: settings last for this visit only */
  }
}
