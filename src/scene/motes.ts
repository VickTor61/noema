import * as THREE from 'three';
import type { Tones } from './palette';
import vert from './shaders/motes.vert.glsl?raw';
import frag from './shaders/motes.frag.glsl?raw';

const COUNT = 14000;

/** Luminous dust orbiting the presence. All motion lives in the vertex shader. */
export class Motes {
  readonly points: THREE.Points;
  private readonly mat: THREE.ShaderMaterial;

  constructor(noise: THREE.Data3DTexture, tones: Tones) {
    const seed = new Float32Array(COUNT * 4);
    const props = new Float32Array(COUNT * 4);
    for (let i = 0; i < COUNT; i++) {
      const z = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      seed.set([r * Math.cos(a), z, r * Math.sin(a), Math.random()], i * 4);
      const bright = Math.random() < 0.06 ? 0.9 + Math.random() * 0.6 : 0.15 + Math.random() * 0.45;
      const size = bright > 0.8 ? 5 + Math.random() * 5 : 1.5 + Math.random() * 2.5;
      props.set([Math.random(), size, bright, 0.5 + Math.random()], i * 4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    geo.setAttribute('aProps', new THREE.BufferAttribute(props, 4));

    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uNoise: { value: noise },
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uVoice: { value: 0 },
        uMic: { value: 0 },
        uThink: { value: 0 },
        uListen: { value: 0 },
        uScale: { value: 1 },
        uTint: { value: tones.mid },
        uHot: { value: tones.hot },
      },
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
  }

  setPixelRatio(r: number) {
    this.mat.uniforms.uPixelRatio.value = r;
  }

  update(time: number, voice: number, mic: number, think: number, listen: number, scale: number) {
    const u = this.mat.uniforms;
    u.uTime.value = time;
    u.uVoice.value = voice;
    u.uMic.value = mic;
    u.uThink.value = think;
    u.uListen.value = listen;
    u.uScale.value = scale;
  }
}
