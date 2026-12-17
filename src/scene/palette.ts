import * as THREE from 'three';
import type { Mood } from '../core/types';

/** One colour triple per mood; blended continuously by mood weights. */
export interface Tones {
  deep: THREE.Color;
  mid: THREE.Color;
  hot: THREE.Color;
}

const tones = (deep: string, mid: string, hot: string): Tones => ({
  deep: new THREE.Color(deep),
  mid: new THREE.Color(mid),
  hot: new THREE.Color(hot),
});

export const PALETTE: Record<Mood, Tones> = {
  dormant: tones('#05072a', '#1b2a9e', '#8fa6ff'),
  idle: tones('#070b45', '#2240ff', '#d7e2ff'),
  listening: tones('#041a4f', '#1f86ff', '#e9f8ff'),
  thinking: tones('#140a52', '#5b3dff', '#efe6ff'),
  speaking: tones('#080f5e', '#3557ff', '#ffffff'),
};

export function blendTones(weights: Record<Mood, number>, out: Tones): Tones {
  out.deep.setRGB(0, 0, 0);
  out.mid.setRGB(0, 0, 0);
  out.hot.setRGB(0, 0, 0);
  let sum = 0;
  for (const mood of Object.keys(weights) as Mood[]) {
    const w = weights[mood];
    if (w <= 0) continue;
    sum += w;
    const t = PALETTE[mood];
    out.deep.r += t.deep.r * w; out.deep.g += t.deep.g * w; out.deep.b += t.deep.b * w;
    out.mid.r += t.mid.r * w; out.mid.g += t.mid.g * w; out.mid.b += t.mid.b * w;
    out.hot.r += t.hot.r * w; out.hot.g += t.hot.g * w; out.hot.b += t.hot.b * w;
  }
  if (sum > 0) {
    out.deep.multiplyScalar(1 / sum);
    out.mid.multiplyScalar(1 / sum);
    out.hot.multiplyScalar(1 / sum);
  }
  return out;
}
