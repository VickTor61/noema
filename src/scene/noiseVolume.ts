import * as THREE from 'three';

/**
 * Bakes a tileable 3D noise volume once at startup.
 * Sampling a hardware-filtered 3D texture is an order of magnitude cheaper
 * than evaluating analytic simplex noise per raymarch step.
 *
 * Channels hold independent periodic gradient noise at different lattice
 * periods so the shader can build domain-warped fBm from a few taps.
 */

const SIZE = 64;
const PERIODS = [4, 8, 16, 6] as const; // lattice cells per tile, one per RGBA channel

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeGradients(period: number, rand: () => number) {
  const n = period ** 3;
  const g = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const z = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    g[i * 3] = r * Math.cos(a);
    g[i * 3 + 1] = r * Math.sin(a);
    g[i * 3 + 2] = z;
  }
  return g;
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

function periodicPerlin(x: number, y: number, z: number, p: number, g: Float32Array) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = fade(xf), v = fade(yf), w = fade(zf);
  let out = 0;
  for (let c = 0; c < 8; c++) {
    const dx = c & 1, dy = (c >> 1) & 1, dz = (c >> 2) & 1;
    const gx = (xi + dx) % p, gy = (yi + dy) % p, gz = (zi + dz) % p;
    const k = ((gz * p + gy) * p + gx) * 3;
    const dot = g[k] * (xf - dx) + g[k + 1] * (yf - dy) + g[k + 2] * (zf - dz);
    out += dot * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  }
  return out; // roughly [-0.87, 0.87]
}

export function createNoiseVolume(): THREE.Data3DTexture {
  const data = new Uint8Array(SIZE ** 3 * 4);
  const rand = rng(1337);
  PERIODS.forEach((p, ch) => {
    const g = makeGradients(p, rand);
    const s = p / SIZE;
    let i = ch;
    for (let z = 0; z < SIZE; z++)
      for (let y = 0; y < SIZE; y++)
        for (let x = 0; x < SIZE; x++, i += 4) {
          const n = periodicPerlin(x * s, y * s, z * s, p, g);
          data[i] = Math.max(0, Math.min(255, Math.round((n * 0.62 + 0.5) * 255)));
        }
  });

  const tex = new THREE.Data3DTexture(data, SIZE, SIZE, SIZE);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}
