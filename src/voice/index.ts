import type { VoiceSetting } from '../core/settings';
import { NeuralVoice } from './neuralVoice';
import { SystemVoice } from './systemVoice';
import type { VoiceEngine } from './types';

export function createVoice(s: VoiceSetting): VoiceEngine {
  return s.kind === 'neural' ? new NeuralVoice(s.voice) : new SystemVoice(s.voiceURI);
}

export { Speaker } from './speaker';
export { SystemVoice, NeuralVoice };
export type { VoiceEngine };
