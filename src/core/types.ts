/** The presence's emotional/operational state; drives visuals and UI. */
export type Mood = 'dormant' | 'idle' | 'listening' | 'thinking' | 'speaking';

export const MOODS: readonly Mood[] = ['dormant', 'idle', 'listening', 'thinking', 'speaking'];

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Live audio-derived signals, each 0..1, sampled every frame. */
export interface Signals {
  voice: number;
  mic: number;
}
