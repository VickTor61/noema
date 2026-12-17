// Singularity: hot point, soft bloom body and an anamorphic horizontal streak.
precision highp float;

uniform vec2 uRes;
uniform vec2 uCenter;    // screen-space centre (0..1)
uniform float uTime;
uniform float uIntensity;
uniform float uVoice;
uniform float uThink;
uniform vec3 uHot;
uniform vec3 uMid;

in vec2 vUv;
out vec4 fragColor;

void main() {
  float aspect = uRes.x / uRes.y;
  vec2 d = (vUv - uCenter) * vec2(aspect, 1.0);
  float r = length(d);

  float flicker = 1.0 + 0.06 * sin(uTime * 23.0) * uThink + 0.04 * sin(uTime * 3.1);
  float I = uIntensity * flicker;

  float point = exp(-r * r * 9000.0) * 3.0;
  float body = exp(-r * 38.0) * 0.7 + exp(-r * 9.0) * 0.12;

  // Anamorphic streak: very wide, very thin; widens with the voice.
  float width = 0.9 + 0.8 * uVoice;
  float streak = exp(-abs(d.y) * (520.0 - 180.0 * uVoice)) * exp(-abs(d.x) / width * 2.4);
  float streak2 = exp(-abs(d.y) * 90.0) * exp(-abs(d.x) * 3.2) * 0.25;

  // Faint ghost ring
  float ring = exp(-pow((r - 0.11 - 0.02 * uVoice) * 60.0, 2.0)) * 0.05 * (0.4 + uVoice);

  vec3 col = uHot * (point + body * 0.85) + mix(uMid, uHot, 0.55) * (streak + streak2) + uMid * ring;
  fragColor = vec4(col * I, 1.0);
}
