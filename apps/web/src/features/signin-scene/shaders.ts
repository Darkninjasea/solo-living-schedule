/** The sky is painted once into a picture whenever the time changes, not on every frame. */
export const SKY_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const SKY_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec4 uArea; // azimuth from, to; elevation from, to (radians)
uniform vec3 uZenith, uMid, uHorizon, uSun, uCloud, uShade, uToward;
uniform float uPower, uNight, uMoon, uStudio;
uniform sampler2D uClouds;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 7; i++) { s += a * noise(p); p = r * p * 2.03 + 11.7; a *= 0.5; }
  return s;
}
float cloudAt(vec2 p) {
  vec2 q = vec2(fbm(p * 0.7), fbm(p * 0.7 + 5.2));
  return fbm(p + q * 1.6);
}
float ridge(float az, float seed, float scale) {
  return fbm(vec2(az * scale + seed, seed)) ;
}
void main() {
  float az = mix(uArea.x, uArea.y, vUv.x), el = mix(uArea.z, uArea.w, vUv.y);
  vec3 d = vec3(sin(az) * cos(el), sin(el), -cos(az) * cos(el));
  float h = max(d.y, 0.0);
  float g = max(dot(d, uToward), 0.0);

  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.2, h));
  col = mix(col, uZenith, smoothstep(0.1, 0.72, h));
  // Haze lies along the water and is brightest under the sun.
  float low = exp(-h * 17.0);
  col += uSun * low * pow(g, 5.0) * 0.38 * uPower * (1.0 - uMoon);

  // Stars, before the clouds cover them.
  if (uNight > 0.02) {
    vec2 cell = vec2(az * cos(el), el) * 95.0;
    vec2 id = floor(cell);
    float r = hash(id);
    vec2 at = vec2(hash(id + 3.1), hash(id + 7.7)) * 0.7 + 0.15;
    float s = smoothstep(0.985, 1.0, r) * smoothstep(0.13, 0.0, length(fract(cell) - at));
    float faint = smoothstep(0.93, 1.0, hash(id + 19.0)) * smoothstep(0.07, 0.0, length(fract(cell) - at.yx));
    col += (s * (1.2 + 4.0 * hash(id + 1.0)) * mix(vec3(0.7, 0.82, 1.0), vec3(1.0, 0.88, 0.7), hash(id + 9.0)) + faint * 0.35)
      * uNight * smoothstep(0.03, 0.25, h);
    // The Milky Way, barely.
    float band = exp(-pow((el - 0.55 - az * 0.7) * 3.6, 2.0));
    col += band * pow(fbm(vec2(az, el) * 7.0), 2.0) * vec3(0.05, 0.065, 0.11) * uNight;
  }

  // Sun or moon.
  float ang = acos(clamp(dot(d, uToward), -1.0, 1.0));
  if (uMoon > 0.5) {
    float R = 0.021;
    vec3 side = normalize(cross(uToward, vec3(0, 1, 0)));
    vec3 up = cross(side, uToward);
    vec2 m = vec2(dot(d, side), dot(d, up)) / R;
    float disc = smoothstep(1.02, 0.97, length(m));
    float z = sqrt(max(0.0, 1.0 - dot(m, m)));
    float lit = smoothstep(-0.15, 0.55, dot(normalize(vec3(m, z)), normalize(vec3(-0.62, 0.3, 0.75))));
    float maria = smoothstep(0.42, 0.62, fbm(m * 1.5 + 4.0));
    float fine = fbm(m * 7.0 + 20.0);
    vec3 face = vec3(0.98, 0.95, 0.88) * (0.62 + 0.38 * fine) * (1.0 - 0.42 * maria);
    col = mix(col, face * lit * 2.6 + col * 0.4, disc);
    col += vec3(0.42, 0.56, 0.9) * (exp(-ang * 26.0) * 0.32 + exp(-ang * 6.0) * 0.07) * (1.0 - disc);
  } else {
    float disc = smoothstep(0.0175, 0.0145, ang);
    col += uSun * uPower * (exp(-ang * 58.0) * 1.5 + exp(-ang * 11.0) * 0.36 + exp(-ang * 3.4) * 0.1);
    col += mix(uSun, vec3(1.0, 0.9, 0.7), 0.35) * disc * 4.5;
  }

  // A thin high veil, painted; the clouds below it are true volumes (CLOUD_FRAGMENT).
  if (d.y > 0.004) {
    vec2 p = d.xz / (d.y + 0.16) * vec2(0.5, 1.15) + vec2(2.7, 9.1);
    float veil = smoothstep(0.5, 0.95, cloudAt(p)) * smoothstep(0.03, 0.25, d.y);
    col = mix(col, mix(uCloud, uSun, pow(g, 6.0) * 0.5) * mix(1.0, 0.5, uNight), veil * 0.4);
  }
  // Read between its dots, which smooths the grain left by the walk through the cloud.
  vec2 dot1 = vec2(0.9) / vec2(textureSize(uClouds, 0));
  vec4 cloud = texture2D(uClouds, vUv) * 0.28;
  for (int i = 0; i < 4; i++) {
    float turn = 0.4 + float(i) * 1.5708;
    cloud += texture2D(uClouds, vUv + vec2(cos(turn), sin(turn)) * dot1 * 1.5) * 0.18;
  }
  col = col * cloud.a + cloud.rgb;

  // Bataan across the bay: two ridges in haze, and a few lights at the shore after dark.
  float far = 0.016 + 0.036 * pow(ridge(az, 3.0, 5.0), 1.5) + 0.05 * exp(-pow((az + 0.34) * 5.2, 2.0));
  float near = 0.006 + 0.017 * pow(ridge(az, 9.0, 9.0), 1.4) + 0.013 * exp(-pow((az - 0.36) * 6.0, 2.0));
  // Slopes catch the light on one side, and mist gathers at their feet.
  float farLean = ridge(az + 0.004, 3.0, 5.0) - ridge(az - 0.004, 3.0, 5.0);
  float gullies = fbm(vec2(az * 60.0 + el * 40.0, el * 190.0));
  vec3 hill = mix(uShade, uHorizon, 0.5) * mix(0.62, 0.42, uNight);
  hill *= 0.88 + 0.22 * gullies + farLean * 2.5;
  hill = mix(uHorizon * mix(0.8, 0.5, uNight), hill, smoothstep(-0.004, 0.035, el) * 0.75 + 0.25);
  col = mix(col, hill + uSun * pow(g, 6.0) * 0.1 * uPower, smoothstep(far + 0.0009, far - 0.0009, el));
  float trees = near + 0.0011 * noise(vec2(az * 900.0, 3.0)) + 0.0007 * noise(vec2(az * 2100.0, 8.0));
  vec3 close = mix(uShade, uHorizon, 0.2) * mix(0.42, 0.3, uNight);
  close *= 0.75 + 0.5 * fbm(vec2(az * 170.0, el * 420.0));
  close = mix(uHorizon * mix(0.55, 0.3, uNight), close, smoothstep(-0.003, 0.012, el) * 0.6 + 0.4);
  col = mix(col, close, smoothstep(trees + 0.0007, trees - 0.0007, el));
  // The city across the water: slender towers with haze at their feet and lit floors after dark.
  if (el < 0.135) {
    for (int layer = 0; layer < 3; layer++) {
      float k = float(layer), n = 92.0 - k * 20.0;
      float x = az * n + k * 5.3, id = floor(x), fx = fract(x) - 0.5;
      float core = exp(-pow((az - 0.035 - k * 0.05) * 6.5, 2.0)) + 0.75 * exp(-pow((az + 0.42 + k * 0.03) * 9.0, 2.0)) + 0.8 * exp(-pow((az - 0.42) * 6.0, 2.0));
      float h1 = hash(vec2(id, k + 3.0)), h2 = hash(vec2(id, k + 17.0));
      float tall = (0.012 + 0.078 * pow(h1, 2.2) * (0.62 + k * 0.19)) * smoothstep(0.12, 0.75, core);
      if (tall < 0.0035) continue;
      float up = el / tall;
      // Three kinds of tower: stepped, tapered, and a blade with a slanted top.
      float half_ = h2 < 0.4 ? (up > 0.72 ? 0.2 : up > 0.45 ? 0.3 : 0.4) : h2 < 0.75 ? mix(0.4, 0.17, up * up) : 0.24;
      float top = h2 < 0.75 ? 1.0 : 0.9 + fx * 0.8;
      float aa = 0.0008 * n;
      float body = smoothstep(half_ + aa, half_ - aa, abs(fx)) * smoothstep(top + 0.0008 / tall, top - 0.0008 / tall, up);
      float spire = h1 > 0.72 ? smoothstep(0.05 + aa, 0.05 - aa, abs(fx)) * smoothstep(1.32, 1.28, up) : 0.0;
      float on = max(body, spire * 0.8);
      float side = 0.5 + fx / max(half_, 0.05) * 0.5 * sign(uToward.x - sin(az) + 0.001);
      vec3 wall = mix(uShade, uHorizon, 0.5 - k * 0.17) * mix(0.55, 0.2, uNight) * mix(0.72, 1.2, side);
      wall = mix(wall, close * mix(1.1, 1.5, side), 0.6);
      // Glass floors: a soft sheen by day, windows by night.
      wall *= 0.92 + 0.16 * step(0.5, fract(el * 330.0));
      vec2 w = vec2(fx * 9.0, el * 400.0);
      float lit = step(0.66, hash(floor(w) + id * 3.7 + k)) * smoothstep(0.0, 0.3, fract(w.x)) * smoothstep(1.0, 0.7, fract(w.x)) * step(0.3, fract(w.y));
      vec3 warm = mix(vec3(1.0, 0.68, 0.36), vec3(0.45, 0.86, 1.0), step(0.55, h2));
      wall += lit * body * warm * uNight * (0.25 + 0.75 * hash(floor(w) + 9.0)) * (0.45 + k * 0.25);
      // A line of light down the edge of some.
      wall += step(0.6, h1) * body * smoothstep(0.045, 0.0, abs(abs(fx) - half_ + 0.03)) * vec3(0.1, 0.75, 1.0) * (0.12 + uNight * 0.75);
      wall += uSun * pow(g, 5.0) * 0.16 * uPower * (1.0 - uMoon);
      // Its feet stand in the same shade as the shore, so it belongs to it.
      wall = mix(close * (1.0 + 0.12 * (2.0 - k)) + lit * body * warm * uNight * 0.3, wall, smoothstep(0.004, 0.03, el));
      col = mix(col, wall, on * mix(0.8 + k * 0.1, 1.0, max(uNight, smoothstep(0.016, 0.006, el))));
    }
  }
  if (uNight > 0.1 && el < 0.014) {
    // Towns: lights gather in clusters along the water and thin out uphill, none in a row.
    for (int i = 0; i < 3; i++) {
      float k = float(i);
      float x = az * (250.0 + k * 97.0) + k * 13.7;
      float id = floor(x);
      float up = pow(hash(vec2(id, k + 2.0)), 3.0) * 0.0095 + 0.0008;
      float town = smoothstep(0.42, 0.66, noise(vec2(az * 9.0 + 4.0, 1.5)));
      float on = step(hash(vec2(id, k + 60.0)), 0.06 + 0.42 * town);
      vec2 q = vec2((fract(x) - 0.2 - 0.6 * hash(vec2(id, k + 30.0))) / (250.0 + k * 97.0), el - up);
      float size = mix(0.0006, 0.00095, pow(hash(vec2(id, k + 90.0)), 3.0));
      col += on * (exp(-dot(q, q) / (size * size)) * 1.7)
        * smoothstep(0.35, 0.85, uNight)
        * mix(vec3(1.5, 0.86, 0.36), vec3(0.8, 1.1, 1.5), step(0.8, hash(vec2(id, k + 5.0))));
    }
  }

  // For the metal only: two tall soft lights out of shot, as a photographer would place them.
  if (uStudio > 0.0) {
    float a = abs(az);
    float card = smoothstep(0.16, 0.05, abs(a - 1.95)) * smoothstep(-0.25, 0.0, el) * smoothstep(1.15, 0.85, el);
    float top = smoothstep(1.02, 1.2, el);
    col += (card * vec3(0.92, 0.97, 1.0) * 5.0 + top * vec3(0.7, 0.85, 1.0) * 1.6) * uStudio;
    if (el < 0.0) col = mix(uShade, uZenith, 0.5) * 0.35 + card * 0.4;
  }
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

export const DOME_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;
export const DOME_FRAGMENT = /* glsl */ `
varying vec3 vDir;
uniform sampler2D uMap;
uniform vec4 uArea;
void main() {
  vec3 d = normalize(vDir);
  vec2 at = vec2(atan(d.x, -d.z), asin(clamp(d.y, -1.0, 1.0)));
  gl_FragColor = texture2D(uMap, clamp((at - uArea.xz) / (uArea.yw - uArea.xz), 0.001, 0.999));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Light spilling from the lit hours onto the metal and the air around them. */
export const SPILL_VERTEX = /* glsl */ `
varying vec2 vAt;
void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const SPILL_FRAGMENT = /* glsl */ `
varying vec2 vAt;
uniform vec3 uTint;
uniform float uUpTo, uHead, uEnergy, uGain;
void main() {
  float r = length(vAt);
  float at = fract(atan(vAt.x, vAt.y) / 6.2831853);
  // The light's ends blur with distance from the tube, as real light does.
  float d = abs(r - 2.88);
  float blur = 0.004 + d * 0.075;
  float lit = smoothstep(uUpTo + blur, uUpTo - blur, at) * smoothstep(-0.004, blur, at);
  float rest = lit * (0.1 + 0.9 * pow(at / max(uUpTo, 0.02), 2.4));
  float chase = exp(-fract(uHead - at) * 5.2) * 0.8 + 0.07;
  float fall = exp(-d * 13.0) * 0.5 + exp(-d * 4.2) * 0.2;
  // The armour stands proud of this light and keeps its own colour.
  fall *= mix(1.0, smoothstep(3.3, 3.0, r) * 0.85 + 0.15, uEnergy);
  fall *= smoothstep(4.1, 3.3, r) * smoothstep(1.7, 2.3, r);
  gl_FragColor = vec4(uTint * mix(rest, chase, uEnergy) * fall * uGain, 1.0);
  #ifdef TONE_MAPPING
  gl_FragColor.rgb = pow(gl_FragColor.rgb, vec3(0.62)) * 0.78;
  #endif
}`;

/**
 * Clouds as volumes: each line of sight is walked through a layer of air 1.1 to 2.7 km up, and at
 * every step the light is followed back toward the sun. Slow, so it is painted once a minute.
 */
export const CLOUD_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform vec4 uArea;
uniform vec3 uSun, uCloud, uShade, uHorizon, uToward;
uniform float uPower, uNight, uMoon;

float hash3(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float noise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
const float LOW = 1.1, HIGH = 2.7;
// The sky stays open around the sun and the moon.
float clearing = 0.0;
float density(vec3 p, bool fine) {
  float h = (p.y - LOW) / (HIGH - LOW);
  if (h < 0.0 || h > 1.0) return 0.0;
  vec3 q = p * vec3(1.05, 1.25, 1.05) + vec3(4.3, 0.0, 1.7);
  float n = noise3(q) * 0.55 + noise3(q * 2.1 + 7.0) * 0.29 + noise3(q * 4.3 + 3.0) * 0.16;
  // Flat bases, billowing tops; whole patches of open sky between them.
  float patchy = noise3(vec3(p.xz * 0.16, 2.0).xzy + 5.0);
  float shape = smoothstep(0.0, 0.07, h) * smoothstep(1.0, 0.12, h);
  float d = n - (1.0 - shape) * 0.34 - mix(0.74, 0.5, smoothstep(0.3, 0.75, patchy)) - clearing;
  if (d <= 0.0) return 0.0;
  if (fine) d -= (noise3(p * 7.5) * 0.55 + noise3(p * 17.0) * 0.3 + noise3(p * 38.0) * 0.15) * 0.17 * (1.0 - min(1.0, d * 2.2));
  return max(0.0, d) * 26.0;
}
float hg(float c, float g) { return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }
void main() {
  float az = mix(uArea.x, uArea.y, vUv.x), el = mix(uArea.z, uArea.w, vUv.y);
  vec3 d = vec3(sin(az) * cos(el), sin(el), -cos(az) * cos(el));
  if (d.y < 0.03) { gl_FragColor = vec4(0, 0, 0, 1); return; }
  const int STEPS = 48;
  float t0 = LOW / d.y, t1 = min(HIGH / d.y, t0 + 12.0);
  float dt = (t1 - t0) / float(STEPS);
  float t = t0 + dt * hash3(vec3(gl_FragCoord.xy, 1.0));
  float c = dot(d, uToward);
  clearing = 0.3 * smoothstep(0.955, 0.998, c);
  // Bright edges toward the sun, soft light everywhere else.
  float phase = mix(hg(c, 0.76), 1.0, 0.72);
  // A low sun reaches the clouds from the side, never from straight below them.
  vec3 L = normalize(vec3(uToward.x, max(uToward.y, 0.12), uToward.z));
  vec3 sunlight = uSun * uPower * mix(1.0, 0.32, uMoon);
  vec3 sum = vec3(0);
  float through = 1.0, weight = 0.0, depth = 0.0;
  for (int i = 0; i < STEPS; i++) {
    vec3 p = d * t;
    float n = density(p, true);
    if (n > 0.0) {
      float shade = 0.0, s = 0.09;
      for (int k = 0; k < 5; k++) { shade += density(p + L * s, false) * s; s *= 1.85; }
      // Light that has bounced around inside keeps deep cloud from going black.
      float lit = exp(-shade * 1.1) * 0.72 + exp(-shade * 0.2) * 0.28;
      float powder = 1.0 - exp(-n * 1.6) * 0.55;
      float h = (p.y - LOW) / (HIGH - LOW);
      vec3 sky = mix(uShade, uCloud, 0.2 + 0.45 * h) * mix(0.6, 0.4, uNight);
      vec3 light = sunlight * lit * phase * powder * 1.4 + sky;
      float pass = exp(-n * dt * 1.5);
      sum += through * (1.0 - pass) * light;
      depth += through * (1.0 - pass) * t;
      weight += through * (1.0 - pass);
      through *= pass;
      if (through < 0.015) break;
    }
    t += dt;
  }
  // Air between here and there takes far clouds into the haze.
  float away = weight > 0.0 ? depth / weight : 0.0;
  float haze = 1.0 - exp(-max(0.0, away - 6.0) * 0.035);
  sum = mix(sum, uHorizon * weight, haze);
  float edge = smoothstep(0.03, 0.1, d.y);
  gl_FragColor = vec4(sum * edge, mix(1.0, through, edge));
}`;

/**
 * Water. Real reflections stretch toward the viewer because every small wave tilts the mirror,
 * so the mirrored picture is read several times along that line, more loosely with distance.
 */
export const WATER_FRAGMENT = /* glsl */ `
uniform sampler2D mirrorSampler, normalSampler;
uniform float time;
uniform vec3 sunColor, sunDirection, eye, waterColor, uHaze;
uniform vec2 uRipples[4];
uniform vec3 uPulse;
varying vec4 mirrorCoord;
varying vec4 worldPosition;
#include <common>
#include <logdepthbuf_pars_fragment>

vec2 wave(vec2 p) { vec3 n = texture2D(normalSampler, p).xyz * 2.0 - 1.0; return n.xy / max(n.z, 0.2); }
float grain(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  #include <logdepthbuf_fragment>
  vec2 p = worldPosition.xz;
  vec3 toEye = eye - worldPosition.xyz;
  float dist = length(toEye);
  vec3 v = toEye / dist;

  // Four sizes of wave, from a slow swell to wind on the surface, all running one way.
  vec2 swell = wave(p / vec2(74.0, 41.0) + time * vec2(0.004, 0.011));
  vec2 slope = swell * 0.05;
  slope += wave(mat2(0.94, 0.34, -0.34, 0.94) * p / vec2(29.0, 15.0) + time * vec2(-0.008, 0.022)) * 0.058;
  slope += wave(mat2(0.97, -0.24, 0.24, 0.97) * p / vec2(10.5, 6.2) + time * vec2(0.014, 0.041)) * 0.05;
  // Gusts: the fine waves come and go in patches.
  float gust = 0.35 + 0.95 * smoothstep(-0.5, 0.7, swell.x + wave(p / 160.0 + time * 0.002).y);
  slope += wave(mat2(0.8, 0.6, -0.6, 0.8) * p / vec2(3.7, 2.4) + time * vec2(0.03, 0.07)) * 0.034 * gust;
  slope += wave(p / vec2(1.5, 1.05) + time * vec2(-0.05, 0.11)) * 0.017 * gust;

  float away = length(p);
  vec2 outward = p / max(away, 0.001);
  float pulse = 0.0;
  for (int i = 0; i < 4; i++) {
    float s = away - uRipples[i].x;
    pulse += exp(-s * s * 9.0) * uRipples[i].y;
    slope += outward * sin(s * 7.0) * exp(-s * s * 1.6) * uRipples[i].y * 0.5;
  }
  // Waves too small to see from here still roughen the mirror.
  float rough = 0.022 + 0.05 * smoothstep(8.0, 140.0, dist) * (0.6 + 0.4 * gust);
  slope *= mix(1.0, 0.45, smoothstep(60.0, 400.0, dist));
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));

  vec2 at = mirrorCoord.xy / mirrorCoord.w;
  vec2 tilt = vec2(-slope.x * 0.42, slope.y * 1.55);
  vec3 seen = vec3(0.0);
  float total = 0.0, jitter = grain(gl_FragCoord.xy) - 0.5;
  for (int i = 0; i < 6; i++) {
    float k = (float(i) + jitter) / 6.0;
    float w = exp(-k * k * 2.6);
    // Only faces turned toward the viewer are seen, and those reflect higher sky.
    vec2 q = at + tilt + vec2((k - 0.4) * tilt.x * 0.5, (k - 0.22) * rough * 3.2);
    seen += min(textureLod(mirrorSampler, clamp(q, 0.002, 0.998), rough * 26.0).rgb, vec3(12.0)) * w;
    total += w;
  }
  seen /= total;

  float c = max(dot(v, n), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - c, 5.0 * exp(-2.69 * rough * 2.0)) / (1.0 + 22.7 * pow(rough * 2.0, 1.5));

  // Sun glitter: each small wave flashes when it lines up.
  vec3 h = normalize(v + sunDirection);
  float a2 = pow(0.045 + rough * 1.1, 2.0);
  float nh = max(dot(n, h), 0.0);
  float lobe = a2 / (3.1416 * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
  vec3 glitter = sunColor * min(lobe * 0.05, 9.0) * (0.02 + 0.98 * pow(1.0 - max(dot(v, h), 0.0), 5.0));

  // Light that went in and came back: deeper colour in the troughs, a little green in the crests.
  float crest = clamp(0.5 + dot(slope, normalize(v.xz)) * 5.0, 0.0, 1.0);
  vec3 body = waterColor * (0.7 + 0.9 * crest) + sunColor * vec3(0.0, 0.014, 0.013) * crest;
  vec3 outgoingLight = mix(body, seen, clamp(fresnel, 0.0, 1.0)) + glitter;
  // The machine's pulses run out across the surface, broken up by the waves they cross.
  float broken = smoothstep(-0.03, 0.06, slope.x + slope.y) * 0.8 + 0.2;
  outgoingLight += uPulse * (pulse * 5.0 * broken + exp(-away * 0.75) * 0.22 * broken);
  outgoingLight = mix(outgoingLight, uHaze, smoothstep(110.0, 700.0, dist) * 0.6);
  gl_FragColor = vec4(outgoingLight, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** A drop of clear water: the world behind it upside down, and a bright rim. */
export const DROP_VERTEX = /* glsl */ `
varying vec3 vN, vP;
void main() {
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vP = w.xyz;
  vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
export const DROP_FRAGMENT = /* glsl */ `
varying vec3 vN, vP;
uniform sampler2D uAround;
uniform vec3 uCore, uGlow;
vec3 sky(vec3 d) {
  return min(texture2D(uAround, vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.1415927 + 0.5)).rgb, vec3(8.0));
}
void main() {
  vec3 v = normalize(vP - cameraPosition), n = normalize(vN);
  vec3 inside = refract(v, n, 0.75);
  // Out through the far side, whose normal mirrors the near one about the path inside.
  vec3 back = normalize(n - 2.0 * dot(n, inside) * inside);
  vec3 out1 = refract(inside, back, 1.33);
  if (dot(out1, out1) < 0.01) out1 = reflect(inside, back);
  float f = 0.02 + 0.98 * pow(1.0 - max(dot(-v, n), 0.0), 5.0);
  vec3 col = mix(sky(out1) * vec3(0.93, 0.98, 1.0), sky(reflect(v, n)), f);
  vec3 l = normalize(uCore - vP);
  col += uGlow * (pow(max(dot(reflect(v, n), l), 0.0), 40.0) * 2.0 + pow(max(dot(out1, l), 0.0), 12.0) * 0.6);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** The camera: darker corners, a trace of colour at the edges of the lens, fine film grain. */
export const LENS_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform float uTime;
float grain(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 c = vUv - 0.5;
  float e = dot(c, c);
  vec2 shift = c * e * 0.004;
  vec3 col = vec3(texture2D(tDiffuse, vUv + shift).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - shift).b);
  col *= 1.0 - e * 0.42;
  col += (grain(gl_FragCoord.xy + fract(uTime) * 311.0) - 0.5) * 0.02;
  gl_FragColor = vec4(col, 1.0);
}`;
