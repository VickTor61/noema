import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

import { MOODS, type Mood, type Signals } from '../core/types';
import { createNoiseVolume } from './noiseVolume';
import { blendTones, PALETTE, type Tones } from './palette';
import { Motes } from './motes';
import { Quality } from './quality';

import fullscreenVert from './shaders/fullscreen.vert.glsl?raw';
import plasmaFrag from './shaders/plasma.frag.glsl?raw';
import coreFrag from './shaders/core.frag.glsl?raw';
import gradeFrag from './shaders/grade.frag.glsl?raw';

/** Exponential smoothing that is frame-rate independent. */
const damp = (a: number, b: number, lambda: number, dt: number) => a + (b - a) * (1 - Math.exp(-lambda * dt));

const fullscreenQuad = () => new THREE.PlaneGeometry(2, 2);

/**
 * Owns the renderer and every visual layer. Everything visual is a pure
 * function of (time, mood weights, audio signals), so the rest of the app
 * only ever calls setMood() and setSignals().
 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 50);
  private readonly scene = new THREE.Scene();
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;

  private readonly plasmaTarget: THREE.WebGLRenderTarget;
  private readonly plasmaScene = new THREE.Scene();
  private readonly plasmaMat: THREE.ShaderMaterial;
  private readonly coreMat: THREE.ShaderMaterial;
  private readonly motes: Motes;
  private readonly quality = new Quality();

  private readonly timer = new THREE.Timer();
  private readonly tones: Tones = blendTones({ ...PALETTE_WEIGHTS_ZERO, dormant: 1 }, emptyTones());
  private readonly spin = new THREE.Matrix3();
  private readonly spinEuler = new THREE.Euler();
  private readonly spinMat4 = new THREE.Matrix4();
  private readonly projected = new THREE.Vector3();

  private mood: Mood = 'dormant';
  private weights: Record<Mood, number> = { ...PALETTE_WEIGHTS_ZERO, dormant: 1 };
  private signals: Signals = { voice: 0, mic: 0 };
  private smooth = { voice: 0, mic: 0, energy: 0, awake: 0 };
  private pointer = new THREE.Vector2();
  private pointerSmooth = new THREE.Vector2();
  private time = 0;
  private running = false;
  private reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: false });
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.toneMapping = THREE.NoToneMapping;
    host.appendChild(this.renderer.domElement);

    const noise = createNoiseVolume();

    // --- Plasma volume (rendered at reduced resolution, then upsampled) ---
    this.plasmaTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.plasmaMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: fullscreenVert,
      fragmentShader: plasmaFrag,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uNoise: { value: noise },
        uRes: { value: new THREE.Vector2() },
        uTime: { value: 0 },
        uCamPos: { value: this.camera.position },
        uInvProj: { value: this.camera.projectionMatrixInverse },
        uCamWorld: { value: this.camera.matrixWorld },
        uSpin: { value: this.spin },
        uSteps: { value: 48 },
        uEnergy: { value: 0 },
        uVoice: { value: 0 },
        uMic: { value: 0 },
        uThink: { value: 0 },
        uListen: { value: 0 },
        uDeep: { value: this.tones.deep },
        uMid: { value: this.tones.mid },
        uHot: { value: this.tones.hot },
      },
    });
    const plasmaQuad = new THREE.Mesh(fullscreenQuad(), this.plasmaMat);
    plasmaQuad.frustumCulled = false;
    this.plasmaScene.add(plasmaQuad);

    // --- Main scene: plasma composite, motes, singular core ---
    const composite = new THREE.Mesh(
      fullscreenQuad(),
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: fullscreenVert,
        fragmentShader: /* glsl */ `
          precision highp float;
          uniform sampler2D uPlasma;
          in vec2 vUv;
          out vec4 fragColor;
          void main() { fragColor = vec4(texture(uPlasma, vUv).rgb, 1.0); }
        `,
        uniforms: { uPlasma: { value: this.plasmaTarget.texture } },
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        transparent: true,
      }),
    );
    composite.frustumCulled = false;
    composite.renderOrder = 0;
    this.scene.add(composite);

    this.motes = new Motes(noise, this.tones);
    this.motes.points.renderOrder = 1;
    this.scene.add(this.motes.points);

    this.coreMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: fullscreenVert,
      fragmentShader: coreFrag,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      transparent: true,
      uniforms: {
        uRes: { value: new THREE.Vector2() },
        uCenter: { value: new THREE.Vector2(0.5, 0.5) },
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uVoice: { value: 0 },
        uThink: { value: 0 },
        uHot: { value: this.tones.hot },
        uMid: { value: this.tones.mid },
      },
    });
    const core = new THREE.Mesh(fullscreenQuad(), this.coreMat);
    core.frustumCulled = false;
    core.renderOrder = 2;
    this.scene.add(core);

    // --- Post ---
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.6, 0.45, 0.42);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uRes: { value: new THREE.Vector2() },
        uTime: { value: 0 },
        uAberration: { value: 0.018 },
        uGrain: { value: 0.022 },
        uLift: { value: new THREE.Vector3(0.0006, 0.0009, 0.0035) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: gradeFrag,
    });
    this.composer.addPass(this.grade);

    this.camera.position.set(0, 0, 4.9);

    addEventListener('resize', this.resize);
    addEventListener('pointermove', this.onPointer, { passive: true });
    this.timer.connect(document); // pauses time while the tab is hidden
    this.resize();
  }

  setMood(mood: Mood) {
    this.mood = mood;
  }

  setSignals(s: Signals) {
    this.signals = s;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.renderer.setAnimationLoop(this.frame);
  }

  private onPointer = (e: PointerEvent) => {
    this.pointer.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
  };

  private resize = () => {
    const w = this.host.clientWidth || innerWidth;
    const h = this.host.clientHeight || innerHeight;
    const dpr = Math.min(devicePixelRatio, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    // Keep the presence fully framed on portrait screens.
    this.camera.fov = w / h < 0.8 ? 62 : w / h < 1.2 ? 48 : 38;
    this.camera.updateProjectionMatrix();
    this.bloom.resolution.set(w * dpr * 0.5, h * dpr * 0.5);
    (this.grade.uniforms.uRes.value as THREE.Vector2).set(w * dpr, h * dpr);
    (this.coreMat.uniforms.uRes.value as THREE.Vector2).set(w, h);
    this.motes.setPixelRatio(dpr);
    this.resizePlasma();
  };

  private resizePlasma() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const s = this.quality.level.scale / Math.min(devicePixelRatio, 2);
    const w = Math.max(64, Math.round(size.x * s));
    const h = Math.max(64, Math.round(size.y * s));
    this.plasmaTarget.setSize(w, h);
    (this.plasmaMat.uniforms.uRes.value as THREE.Vector2).set(w, h);
    this.plasmaMat.uniforms.uSteps.value = this.quality.level.steps;
  }

  private frame = (now: number) => {
    this.timer.update(now);
    const rawDt = Math.min(this.timer.getDelta(), 0.1);
    const dt = this.reducedMotion ? rawDt * 0.35 : rawDt;
    this.time += dt;

    if (this.quality.sample(rawDt)) this.resizePlasma();

    // Mood weights glide; colours, speeds and shapes follow.
    for (const m of MOODS) this.weights[m] = damp(this.weights[m], m === this.mood ? 1 : 0, 3.2, rawDt);
    blendTones(this.weights, this.tones);

    const s = this.smooth;
    s.voice = damp(s.voice, this.signals.voice, this.signals.voice > s.voice ? 28 : 9, rawDt);
    s.mic = damp(s.mic, this.signals.mic, this.signals.mic > s.mic ? 24 : 6, rawDt);
    const targetEnergy = 0.25 * this.weights.idle + 0.55 * this.weights.listening + 0.5 * this.weights.thinking + 0.6 * this.weights.speaking;
    s.energy = damp(s.energy, targetEnergy + s.voice * 0.4, 2.5, rawDt);
    s.awake = damp(s.awake, 1 - this.weights.dormant * 0.6, 1.2, rawDt);

    // Camera: slow drift plus a little pointer parallax.
    this.pointerSmooth.lerp(this.pointer, 1 - Math.exp(-2 * rawDt));
    const drift = this.time * 0.05;
    this.camera.position.set(
      Math.sin(drift) * 0.25 + this.pointerSmooth.x * 0.35,
      -0.05 + Math.sin(drift * 0.7) * 0.08 - this.pointerSmooth.y * 0.2,
      4.9,
    );
    this.camera.lookAt(0, -0.32, 0);
    this.camera.updateMatrixWorld();

    this.spinEuler.set(0.18 + Math.sin(this.time * 0.05) * 0.06, this.time * (0.035 + 0.09 * this.weights.thinking), 0.04);
    this.spinMat4.makeRotationFromEuler(this.spinEuler);
    this.spin.setFromMatrix4(this.spinMat4).transpose();

    const think = this.weights.thinking;
    const listen = this.weights.listening;

    const pu = this.plasmaMat.uniforms;
    pu.uTime.value = this.time;
    pu.uEnergy.value = s.energy;
    pu.uVoice.value = s.voice;
    pu.uMic.value = s.mic * listen;
    pu.uThink.value = think;
    pu.uListen.value = listen;

    this.motes.update(this.time, s.voice, s.mic * listen, think, listen, 0.92 + 0.08 * s.awake);

    this.projected.set(0, 0, 0).project(this.camera);
    const cu = this.coreMat.uniforms;
    (cu.uCenter.value as THREE.Vector2).set(this.projected.x * 0.5 + 0.5, this.projected.y * 0.5 + 0.5);
    cu.uTime.value = this.time;
    cu.uVoice.value = s.voice;
    cu.uThink.value = think;
    cu.uIntensity.value = (0.5 + 0.3 * s.energy + 0.5 * s.voice + 0.3 * s.mic * listen) * (0.35 + 0.65 * s.awake);

    this.bloom.strength = 0.55 + 0.2 * s.voice + 0.1 * think;
    this.grade.uniforms.uTime.value = this.time;
    this.grade.uniforms.uAberration.value = 0.016 + 0.03 * s.voice;

    this.renderer.setRenderTarget(this.plasmaTarget);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(this.plasmaScene, this.camera);
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(0x000000, 1);

    this.composer.render(rawDt);
  };
}

const PALETTE_WEIGHTS_ZERO: Record<Mood, number> = { dormant: 0, idle: 0, listening: 0, thinking: 0, speaking: 0 };

function emptyTones(): Tones {
  return { deep: PALETTE.idle.deep.clone(), mid: PALETTE.idle.mid.clone(), hot: PALETTE.idle.hot.clone() };
}
