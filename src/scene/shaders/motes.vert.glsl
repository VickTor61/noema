// GPU-animated dust: differential orbit + noise drift, sized by depth.
precision highp sampler3D;

uniform sampler3D uNoise;
uniform float uTime;
uniform float uPixelRatio;
uniform float uVoice;
uniform float uMic;
uniform float uThink;
uniform float uListen;
uniform float uScale;

attribute vec4 aSeed;   // xyz: unit direction, w: radius 0..1
attribute vec4 aProps;  // x: phase, y: size, z: brightness, w: speed

varying float vAlpha;
varying float vHot;

void main() {
  float rad = pow(aSeed.w, 0.65) * 1.55;
  vec3 dir = aSeed.xyz;

  // Flatten towards the equatorial plane; more so while thinking.
  float flatten = mix(0.62, 0.22, uThink);
  vec3 p = dir * rad;
  p.y *= flatten;

  // Differential rotation: inner orbits faster (Keplerian-ish).
  float w = aProps.w * (0.05 + 0.10 / (0.25 + rad)) * (1.0 + 2.4 * uThink);
  float a = uTime * w + aProps.x * 6.2831;
  float c = cos(a), s = sin(a);
  p.xz = mat2(c, -s, s, c) * p.xz;

  // Curl-ish drift sampled from the shared noise volume.
  vec3 n = texture(uNoise, p * 0.18 + vec3(uTime * 0.004)).rgb - 0.5;
  p += n * (0.35 + 0.25 * uVoice);

  // Voice pushes outward, listening draws inward.
  p *= 1.0 + 0.10 * uVoice + 0.05 * uMic - 0.08 * uListen;
  p *= uScale;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;

  float twinkle = 0.55 + 0.45 * sin(uTime * (1.5 + aProps.w * 3.0) + aProps.x * 40.0);
  float falloff = smoothstep(1.7, 0.2, rad);
  vHot = aProps.z;
  vAlpha = aProps.z * twinkle * falloff * (0.7 + 0.6 * uVoice + 0.3 * uThink);

  gl_PointSize = aProps.y * uPixelRatio * (1.0 + 0.6 * aProps.z * uVoice) * (3.2 / -mv.z);
}
