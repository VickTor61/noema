// Final grade: radial chromatic aberration, vignette, lifted blacks, film grain.
precision highp float;

uniform sampler2D tDiffuse;
uniform vec2 uRes;
uniform float uTime;
uniform float uAberration;
uniform float uGrain;
uniform vec3 uLift;

varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

void main() {
  vec2 c = vUv - 0.5;
  float r2 = dot(c, c);
  vec2 off = c * r2 * uAberration;
  vec3 col;
  col.r = texture2D(tDiffuse, vUv - off).r;
  col.g = texture2D(tDiffuse, vUv).g;
  col.b = texture2D(tDiffuse, vUv + off).b;

  col = aces(col * 1.05);
  col += uLift;

  float vig = smoothstep(0.95, 0.18, length(c * vec2(1.0, 0.85)));
  col *= mix(0.35, 1.0, vig);

  col = pow(col, vec3(1.0 / 2.2));
  float g = hash(vUv * uRes + fract(uTime * 13.7) * 100.0) - 0.5;
  col += g * uGrain * (0.35 + col);
  gl_FragColor = vec4(col, 1.0);
}
