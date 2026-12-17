import { CLOUD_PRESETS, LOCAL_MODELS, type MindSetting } from '../core/settings';
import { CloudMind } from './cloudMind';
import { LocalMind } from './localMind';
import type { Mind } from './types';

export function createMind(s: MindSetting): Mind {
  if (s.kind === 'local') {
    const m = LOCAL_MODELS.find((x) => x.id === s.model) ?? LOCAL_MODELS[0];
    return new LocalMind(m.id, m.label);
  }
  const preset = CLOUD_PRESETS[s.provider];
  const extra: Record<string, unknown> = {};
  if (s.provider === 'gemini') extra.reasoning_effort = 'minimal';
  if (/gpt-oss/.test(s.model)) extra.reasoning_effort = 'low';
  return new CloudMind({
    baseUrl: s.baseUrl || preset.baseUrl,
    model: s.model || preset.model,
    key: s.key,
    label: preset.label.split(' (')[0],
    extra,
    headers: s.provider === 'openrouter' ? { 'X-Title': 'Noema' } : undefined,
  });
}

export type { Mind } from './types';
