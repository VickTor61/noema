import type { Mic } from '../audio/mic';
import type { HearingSetting } from '../core/settings';
import { BrowserEars } from './browserEars';
import { LocalEars } from './localEars';
import type { Ears } from './types';

export function createEars(kind: HearingSetting, mic: Mic): Ears {
  return kind === 'browser' && BrowserEars.supported() ? new BrowserEars() : new LocalEars(mic);
}

export { BrowserEars, LocalEars };
export type { Ears };
