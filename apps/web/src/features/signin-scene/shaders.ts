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

  // Clouds on a high flat layer: thin and stretched toward the horizon.
  if (d.y > 0.004) {
    vec2 p = d.xz / (d.y + 0.16) * 0.95 + vec2(2.7, 9.1);
    float n = cloudAt(p);
    float cover = smoothstep(0.5, 0.86, n);
    vec2 toSun = normalize(uToward.xz / (uToward.y + 0.16) * 0.95 + vec2(2.7, 9.1) - p + 1e-4);
    float n2 = cloudAt(p + toSun * 0.13);
    float lit = clamp(0.52 + (n - n2) * 3.4, 0.0, 1.0);
    vec3 c = mix(uShade, uCloud, lit);
    c += uSun * pow(g, 14.0) * uPower * (1.0 - cover) * 0.9;
    c += uSun * pow(g, 3.0) * lit * 0.16 * uPower;
    float fade = smoothstep(0.004, 0.09, d.y);
    col = mix(col, c * mix(1.0, 0.62, uNight), cover * fade * 0.9);
  }

  // Bataan across the bay: two ridges in haze, and a few lights at the shore after dark.
  float far = 0.016 + 0.036 * pow(ridge(az, 3.0, 5.0), 1.5) + 0.05 * exp(-pow((az + 0.34) * 5.2, 2.0));
  float near = 0.006 + 0.017 * pow(ridge(az, 9.0, 9.0), 1.4) + 0.013 * exp(-pow((az - 0.36) * 6.0, 2.0));
  vec3 hill = mix(uShade, uHorizon, 0.5) * mix(0.62, 0.42, uNight);
  col = mix(col, hill + uSun * pow(g, 6.0) * 0.1 * uPower, smoothstep(far + 0.0012, far - 0.0012, el));
  col = mix(col, mix(uShade, uHorizon, 0.2) * mix(0.42, 0.3, uNight), smoothstep(near + 0.0012, near - 0.0012, el));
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
  float chase = exp(-fract(uHead - at) * 5.2) * 1.7 + 0.22;
  float fall = exp(-d * 13.0) * 0.5 + exp(-d * 4.2) * 0.2;
  fall *= smoothstep(4.1, 3.3, r) * smoothstep(1.7, 2.3, r);
  gl_FragColor = vec4(uTint * mix(rest, chase, uEnergy) * fall * uGain, 1.0);
  #include <colorspace_fragment>
}`;
