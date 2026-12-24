/** Light the machine makes. All of it is added to the picture, never laid over it. */
/**
 * Drawn straight to the screen, light is added to finished colours rather than to true brightness,
 * where it would count for far more. This brings both routes to the same look.
 */
const SCREEN = `#ifdef TONE_MAPPING
  gl_FragColor.rgb = pow(min(gl_FragColor.rgb, vec3(1.6)), vec3(0.78)) * 0.7;
  #endif`;
const NOISE = /* glsl */ `
float hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}`;

export const FLAT_VERTEX = /* glsl */ `
varying vec2 vAt, vUv;
void main() { vAt = position.xy; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export const PLASMA_VERTEX = /* glsl */ `
uniform float uTime, uEnergy;
varying vec3 vN, vV, vP;
${NOISE}
void main() {
  float bulge = noise3(position * 2.4 + uTime * 1.6) - 0.5;
  vec3 at = position * (1.0 + bulge * 0.34);
  vec4 w = modelViewMatrix * vec4(at, 1.0);
  vP = position;
  vN = normalize(normalMatrix * normal);
  vV = normalize(-w.xyz);
  gl_Position = projectionMatrix * w;
}`;
export const PLASMA_FRAGMENT = /* glsl */ `
uniform float uTime, uEnergy;
uniform vec3 uTint;
varying vec3 vN, vV, vP;
${NOISE}
void main() {
  // Threads of light: the places where two drifting fields cross.
  vec3 p = vP * 2.1 + vec3(0.0, uTime * 0.7, uTime * 0.4);
  p += noise3(p * 1.4 - uTime) * 1.1;
  float a = abs(noise3(p) - 0.5), b = abs(noise3(p * 2.3 + 9.0) - 0.5);
  float thread = pow(1.0 - min(1.0, a * 5.0), 5.0) + pow(1.0 - min(1.0, b * 5.5), 6.0) * 0.7;
  float facing = max(dot(vN, vV), 0.0);
  float rim = pow(1.0 - facing, 2.2);
  float heart = pow(facing, 5.0);
  vec3 col = uTint * (rim * 0.6 + thread * 0.95) + mix(uTint, vec3(1.0), 0.6) * (heart * 0.5 + thread * thread * 0.55);
  gl_FragColor = vec4(col * uEnergy * smoothstep(0.0, 0.12, facing), 1.0);
  ${SCREEN}
}`;

export const ARC_FRAGMENT = /* glsl */ `
uniform float uTime, uEnergy, uSeed;
uniform vec3 uTint;
varying vec2 vAt, vUv;
${NOISE}
void main() {
  // One jagged path with a fork, pinned at both ends.
  float x = vUv.x, pin = sin(x * 3.14159);
  float path = (noise3(vec3(x * 5.0, uSeed, uTime * 3.0)) - 0.5) * 0.62 + (noise3(vec3(x * 19.0, uSeed + 4.0, uTime * 9.0)) - 0.5) * 0.24;
  float d = abs(vUv.y - 0.5 - path * pin);
  float fork = abs(vUv.y - 0.5 - path * pin - max(0.0, x - 0.45) * (noise3(vec3(uSeed)) - 0.5) * 1.3);
  float line = 0.0035 / (d + 0.0025) + step(0.45, x) * 0.0014 / (fork + 0.003);
  float fall = smoothstep(0.0, 0.05, x) * smoothstep(1.0, 0.9, x) * smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.8, vUv.y);
  vec3 col = mix(uTint, vec3(1.0), min(1.0, line * 0.8)) * line * fall * uEnergy * 0.85;
  gl_FragColor = vec4(min(col, vec3(3.0)), 1.0);
  ${SCREEN}
}`;

export const PORTAL_FRAGMENT = /* glsl */ `
uniform float uTime, uEnergy, uBurst;
uniform vec3 uTint;
varying vec2 vAt, vUv;
${NOISE}
void main() {
  // A thin film of energy, wound toward the middle.
  float r = length(vAt) / 2.42, a = atan(vAt.y, vAt.x);
  float turn = a + 2.6 / (r + 0.35) - uTime * 0.9;
  vec2 c = vec2(cos(turn), sin(turn));
  float n = noise3(vec3(c * 2.2, r * 5.0 + uTime * 1.3)) * 0.65 + noise3(vec3(c * 5.0, r * 12.0 + uTime * 2.1)) * 0.35;
  float film = pow(smoothstep(0.38, 0.86, n), 1.6) * smoothstep(0.0, 0.3, r) * smoothstep(1.0, 0.82, r);
  float wave = pow(0.5 + 0.5 * sin(r * 26.0 - uTime * 9.0), 10.0) * smoothstep(1.0, 0.4, r) * 0.22;
  float edge = exp(-abs(r - 0.955) * 60.0) * 0.8;
  float tunnel = pow(noise3(vec3(c * 14.0, r * 1.2 - uTime * 5.0)), 6.0) * 9.0 * uBurst;
  vec3 col = uTint * (film * 0.3 + wave * 0.8 + edge * 0.7) + mix(uTint, vec3(1.0), 0.6) * tunnel;
  gl_FragColor = vec4(col * uEnergy, 1.0);
  ${SCREEN}
}`;

/** Instruments: hour ticks, the day so far, and the minute hand's own arc, all in real time. */
export const HOLO_FRAGMENT = /* glsl */ `
uniform float uTime, uEnergy, uLayer, uDay, uMinute, uGain, uDraw;
uniform vec3 uTint;
varying vec2 vAt, vUv;
float line(float d, float w) { float px = fwidth(d) * 1.1; return smoothstep(w + px, w, abs(d)); }
float ticks(float a, float n, float r, float width) {
  float s = (fract(a * n + 0.5) - 0.5) / n * 6.2831853 * r;
  return smoothstep(width + fwidth(r) * 1.1, width, abs(s));
}
float band(float r, float a, float b) { float px = fwidth(r); return smoothstep(a - px, a + px, r) * smoothstep(b + px, b - px, r); }
float part(float a, float from, float len) { return step(fract(a - from), len); }
void main() {
  float r = length(vAt), a = fract(atan(vAt.x, vAt.y) / 6.2831853);
  float spin = uTime * (0.012 + uEnergy * 0.16);
  float reach = uEnergy * 0.16;
  float g = 0.0, gold = 0.0;
  if (uLayer < 0.5) {
    // The day so far, and daylight itself, on two fine tracks.
    float track = 3.66 + reach;
    g += line(r - track, 0.004) * 0.35;
    g += line(r - track, 0.008) * step(a, uDay) * 0.9;
    g += ticks(a, 24.0, r, 0.006) * band(r, track + 0.05, track + 0.13) * 0.75;
    g += ticks(a, 144.0, r, 0.0025) * band(r, track + 0.05, track + 0.085) * 0.4;
    gold += line(r - track + 0.06, 0.006) * step(0.229, a) * step(a, 0.767) * 0.7;
    // A marker at now.
    float off = (fract(a - uDay + 0.5) - 0.5) * 6.2831853 * r;
    float up = r - track - 0.17;
    g += step(abs(off), up * 0.6) * band(r, track + 0.17, track + 0.27) * 1.2;
    // Brackets that travel round.
    for (int i = 0; i < 3; i++) {
      float f = float(i) / 3.0 + spin * 0.7;
      g += line(r - track - 0.36, 0.005) * part(a, f, 0.07) * 0.8;
    }
  } else {
    float track = 3.92 + reach * 2.0;
    g += line(r - track, 0.005) * part(a, -spin, 0.31) * 0.7;
    g += line(r - track, 0.005) * part(a, 0.5 - spin, 0.17) * 0.7;
    g += line(r - track - 0.12, 0.016) * step(0.5, fract(a * 90.0 + spin * 40.0)) * part(a, spin * 1.6, 0.22) * 0.55;
    // The minutes of this hour.
    g += line(r - 1.72, 0.009) * step(a, uMinute) * 0.5 * (1.0 - uEnergy);
    g += ticks(a, 60.0, r, 0.004) * band(r, 1.74, 1.79) * 0.32 * (1.0 - uEnergy);
  }
  // A bright front sweeps round while it works; at the start the instruments draw themselves.
  float sweep = exp(-fract(uTime * 0.55 - a) * 7.0) * uEnergy;
  float drawn = smoothstep(uDraw * 1.02, uDraw * 1.02 - 0.03, a);
  vec3 col = uTint * g * (1.0 + sweep * 2.2) + vec3(1.0, 0.66, 0.26) * gold;
  gl_FragColor = vec4(col * uGain * drawn, 1.0);
  ${SCREEN}
}`;

export const BEAM_FRAGMENT = /* glsl */ `
uniform float uTime, uEnergy;
uniform vec3 uTint;
varying vec2 vAt, vUv;
${NOISE}
void main() {
  float x = abs(vAt.x), y = abs(vAt.y);
  float wide = exp(-x * 3.4) * 0.16, core = exp(-x * 30.0) * 0.8;
  float flow = 0.62 + 0.38 * noise3(vec3(vAt.x * 9.0, vAt.y * 0.7 - uTime * 9.0 * sign(vAt.y), uTime));
  float fall = exp(-y * 0.085) * smoothstep(0.35, 1.3, y);
  vec3 col = (uTint * wide + mix(uTint, vec3(1.0), 0.45) * core) * flow * fall;
  gl_FragColor = vec4(col * uEnergy * smoothstep(1.2, 0.7, x), 1.0);
  ${SCREEN}
}`;
