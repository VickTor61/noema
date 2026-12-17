uniform vec3 uTint;
uniform vec3 uHot;

varying float vAlpha;
varying float vHot;

void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  if (r2 > 1.0) discard;
  float core = exp(-r2 * 9.0);
  float halo = exp(-r2 * 2.5) * 0.35;
  vec3 col = mix(uTint, uHot, core * vHot);
  gl_FragColor = vec4(col * (core + halo) * vAlpha, 1.0);
}
