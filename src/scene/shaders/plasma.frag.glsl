// Volumetric plasma: emission-only raymarch through a domain-warped,
// ridged noise field shaped into a flattened ellipsoid with an equatorial disc.
precision highp float;
precision highp sampler3D;

uniform sampler3D uNoise;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uCamPos;
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
uniform mat3 uSpin;
uniform int uSteps;

uniform float uEnergy;   // overall excitation 0..1
uniform float uVoice;    // assistant voice envelope 0..1
uniform float uMic;      // user mic envelope 0..1
uniform float uThink;    // thinking weight 0..1
uniform float uListen;   // listening weight 0..1

uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uHot;

in vec2 vUv;
out vec4 fragColor;

const vec3 SHAPE = vec3(1.0, 1.55, 1.0); // squash Y -> wide, flat body

float tap(vec3 p, int ch) {
  vec4 n = texture(uNoise, p);
  return (ch == 0 ? n.r : ch == 1 ? n.g : ch == 2 ? n.b : n.a) * 2.0 - 1.0;
}

vec3 warp(vec3 p, float t) {
  vec4 a = texture(uNoise, p * 0.11 + vec3(0.0, t * 0.010, t * 0.006));
  vec4 b = texture(uNoise, p * 0.23 - vec3(t * 0.013, 0.0, t * 0.008));
  return (a.rgb - 0.5) * 1.4 + (b.gba - 0.5) * 0.6;
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 sphereHit(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float h = b * b - c;
  if (h < 0.0) return vec2(-1.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec4 view = uInvProj * vec4(ndc, 1.0, 1.0);
  vec3 rd = normalize((uCamWorld * vec4(normalize(view.xyz / view.w), 0.0)).xyz);
  vec3 ro = uCamPos;

  float breathe = 1.0 + 0.035 * sin(uTime * 0.6) + 0.10 * uVoice + 0.05 * uMic - 0.06 * uListen;
  float R = 2.0 * breathe;
  vec2 hit = sphereHit(ro, rd, R);
  if (hit.y < 0.0) { fragColor = vec4(0.0); return; }

  float t0 = max(hit.x, 0.0);
  float t1 = hit.y;
  int steps = uSteps;
  float dt = (t1 - t0) / float(steps);
  float t = t0 + dt * hash12(gl_FragCoord.xy + fract(uTime * 7.31) * 97.0);

  float time = uTime * (1.0 + 1.6 * uThink + 0.6 * uVoice);
  float warpAmt = 0.55 + 0.35 * uThink + 0.25 * uVoice;
  float sharp = mix(7.0, 5.0, uEnergy);

  vec3 acc = vec3(0.0);
  float trans = 1.0;

  for (int i = 0; i < 96; i++) {
    if (i >= steps || trans < 0.02) break;
    vec3 p = uSpin * ((ro + rd * t) / breathe);
    vec3 q = p * SHAPE;
    float r = length(q);

    // Shell falloff and a thin equatorial disc for the horizontal band
    float body = smoothstep(1.85, 0.2, r);
    float haze = smoothstep(1.9, 0.0, r);
    float disc = exp(-abs(p.y) * (16.0 - 6.0 * uVoice)) * smoothstep(1.9, 0.0, length(p.xz));

    vec3 w = warp(p, time) * warpAmt;
    vec3 sp = p * 0.26 + w * 0.2;

    // Ridged multi-scale filaments
    float f1 = 1.0 - abs(tap(sp + vec3(0.0, 0.0, time * 0.004), 0));
    float f2 = 1.0 - abs(tap(sp * 1.7 + vec3(time * 0.006, 0.0, 0.0), 1));
    float f3 = 1.0 - abs(tap(sp * 3.3 - vec3(0.0, time * 0.008, 0.0), 2));
    float fil = pow(f1, sharp) + 0.6 * pow(f2, sharp + 3.0) + 0.35 * pow(f3, sharp + 5.0) * smoothstep(1.6, 0.4, r);

    // Swirl lanes while thinking
    float ang = atan(p.z, p.x);
    float lanes = 0.5 + 0.5 * sin(ang * 3.0 - time * 1.4 + r * 6.0);
    fil *= 1.0 + uThink * lanes * 0.6;

    float dens = fil * body * (0.95 + 0.25 * uEnergy) + disc * (0.15 + 0.9 * fil) * (0.6 + 0.3 * uEnergy);
    dens *= 1.0 + 0.35 * uVoice + 0.3 * uMic;

    // Colour ramps from deep to hot with density and proximity to the core
    float heat = clamp(fil * 0.7 + (0.9 - r) * 0.5 + disc * 0.3, 0.0, 1.0);
    vec3 col = mix(uDeep, uMid, smoothstep(0.05, 0.6, heat));
    col = mix(col, uHot, smoothstep(0.72, 1.15, heat));

    // Inner glow: inverse-square light from the core scattering through the gas
    float core = 0.006 / (dot(q, q) + 0.015);
    vec3 em = col * dens * 0.42 + uDeep * haze * 0.16 + uMid * core * (0.12 + 0.22 * uVoice + 0.08 * uEnergy) * (0.1 + dens);

    acc += em * trans * dt;
    trans *= exp(-dens * 0.55 * dt);
    t += dt;
  }

  fragColor = vec4(acc, 1.0 - trans);
}
