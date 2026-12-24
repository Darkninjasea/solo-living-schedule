/**
 * The sign-in scene: the day dial as a machined titanium ring over Manila Bay. Everything is made
 * here (no pictures or models are downloaded). `wait` powers it up while the server answers,
 * `enter` flies through it, `refuse` lets it settle again. Loaded only when it will be shown.
 */
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BackSide,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DirectionalLight,
  Group,
  HalfFloatType,
  InstancedMesh,
  LatheGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  type MeshStandardMaterial,
  EquirectangularReflectionMapping,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Points,
  PointsMaterial,
  Quaternion,
  RepeatWrapping,
  RingGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
  CanvasTexture,
  CylinderGeometry,
  type Object3D,
  type Texture,
} from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { createBirds, createBoat, createDrops } from './bay';
import {
  CLOUD_FRAGMENT,
  DOME_FRAGMENT,
  DOME_VERTEX,
  LENS_FRAGMENT,
  SKY_FRAGMENT,
  SKY_VERTEX,
  SPILL_FRAGMENT,
  SPILL_VERTEX,
  WATER_FRAGMENT,
} from './shaders';
import { createMachine } from './machine';
import { skyAt } from './sky';

export interface SignInScene {
  /** Resolves when everything is prepared, the parts not yet seen included. */
  prepared: Promise<void>;
  setTime: (minutes: number) => void;
  /** A key was pressed: one small ripple under the ring. */
  touch: () => void;
  wait: () => void;
  refuse: () => void;
  /** Resolves as the light fills the screen. */
  enter: () => Promise<void>;
  setRunning: (on: boolean) => void;
  dispose: () => void;
}
export interface SignInSceneOptions {
  canvas: HTMLCanvasElement;
  host: HTMLElement;
  /** The time in words, kept in the middle of the ring. */
  clock: HTMLElement | null;
  /** Less motion was asked for: lights, water and colour still move; the camera and rings do not. */
  calm: boolean;
  touchScreen: boolean;
  intro: boolean;
  minutes: number;
  /** Even at its lightest the scene would make the form lag on this device. */
  onTooSlow: () => void;
}

/** Half the ring's width, armour included. The clock is sized from the case inside it. */
const R = 3.36;
const CASE = 3.1;
const CENTER = 3.42;
const CYAN = new Color('#19dcff');
const TAU = Math.PI * 2;
const FULL_VERTEX =
  'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

const seeded = (seed: number) => {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};

/** Wind on water: many small waves added up so that the edges meet. */
function waveNormals(): DataTexture {
  const N = 256;
  const r = seeded(17);
  const waves = Array.from({ length: 46 }, (_, i) => {
    const f = 1 + Math.floor((i / 46) ** 1.6 * 36);
    // Mostly with the wind, some across it.
    const a = Math.PI / 2 + (r() + r() + r() - 1.5) * 1.5;
    const [kx, ky] = [Math.round(Math.cos(a) * f), Math.round(Math.sin(a) * f)];
    const len = Math.hypot(kx, ky) || 1;
    return { kx: kx || 1, ky, p: r() * TAU, s: (0.55 + r() * 0.6) / len ** 0.72 };
  });
  const sin = Float32Array.from({ length: N }, (_, i) => Math.sin((i / N) * TAU));
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let dx = 0;
      let dy = 0;
      for (const w of waves) {
        const at = ((((w.kx * x + w.ky * y + (w.p / TAU) * N) | 0) % N) + N + N / 4) % N;
        const c = sin[at]! * w.s * 0.14;
        dx += c * w.kx * 0.5;
        dy += c * w.ky * 0.5;
      }
      const inv = 1 / Math.hypot(dx, dy, 1);
      const o = (y * N + x) * 4;
      data[o] = (dx * inv * 0.5 + 0.5) * 255;
      data[o + 1] = (dy * inv * 0.5 + 0.5) * 255;
      data[o + 2] = (inv * 0.5 + 0.5) * 255;
      data[o + 3] = 255;
    }
  const t = new DataTexture(data, N, N, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** How a lathe and then a year of hands leave metal: fine broken lines, and faint smudges. */
function turnedMetal(): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const r = seeded(5);
  g.fillStyle = 'rgb(150 150 150)';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) {
    const v = Math.round(95 + r() * 130);
    g.fillStyle = `rgb(${v} ${v} ${v} / ${0.1 + r() * 0.35})`;
    g.fillRect(r() * 512 - 200, r() * 512, 120 + r() * 420, 0.6 + r() * 1.1);
  }
  for (let i = 0; i < 26; i++) {
    const [x, y, s] = [r() * 512, r() * 512, 30 + r() * 90];
    const f = g.createRadialGradient(x, y, 0, x, y, s);
    f.addColorStop(0, `rgb(235 235 235 / ${0.06 + r() * 0.12})`);
    f.addColorStop(1, 'rgb(235 235 235 / 0)');
    g.fillStyle = f;
    g.fillRect(x - s, y - s, s * 2, s * 2);
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(6, 1);
  t.anisotropy = 8;
  return t;
}
function glowTexture(): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const f = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  f.addColorStop(0, 'rgb(255 255 255 / 1)');
  f.addColorStop(0.12, 'rgb(255 255 255 / 0.62)');
  f.addColorStop(0.35, 'rgb(255 255 255 / 0.16)');
  f.addColorStop(1, 'rgb(255 255 255 / 0)');
  g.fillStyle = f;
  g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

/**
 * The bezel's face: hours in the app's own type, a moon at midnight and a sun at noon.
 * `lume` draws only the marks, which glow after dark as they do on a watch.
 */
function bezelFace(outer: number, middle: number, size: number, lume: boolean): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = lume ? '#000' : '#10182a';
  g.fillRect(0, 0, size, size);
  const u = size / 2 / outer;
  g.translate(size / 2, size / 2);
  if (!lume) {
    // A sunburst finish: hair-fine lines from the middle, as on a watch dial.
    const r = seeded(11);
    for (let i = 0; i < 1400; i++) {
      const a = r() * TAU;
      g.strokeStyle = r() > 0.5 ? 'rgb(150 185 230 / 0.09)' : 'rgb(0 0 0 / 0.2)';
      g.lineWidth = size / 1500;
      g.beginPath();
      g.moveTo(Math.cos(a) * size * 0.42, Math.sin(a) * size * 0.42);
      g.lineTo(Math.cos(a) * size * 0.5, Math.sin(a) * size * 0.5);
      g.stroke();
    }
  }
  g.fillStyle = lume ? '#9fefff' : '#e9f3ff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `600 ${0.17 * u}px "Sora Variable", Sora, sans-serif`;
  for (let h = 0; h < 24; h++) {
    const a = (h / 24) * TAU;
    const [x, y] = [Math.sin(a) * middle * u, -Math.cos(a) * middle * u];
    g.beginPath();
    if (h === 0) {
      g.arc(x, y, 0.085 * u, 0, TAU);
      g.fill();
      g.save();
      g.fillStyle = lume ? '#000' : '#10182a';
      g.beginPath();
      g.arc(x + 0.045 * u, y - 0.025 * u, 0.075 * u, 0, TAU);
      g.fill();
      g.restore();
    } else if (h === 12) {
      g.arc(x, y, 0.045 * u, 0, TAU);
      g.fill();
      g.lineWidth = 0.016 * u;
      g.strokeStyle = g.fillStyle;
      for (let k = 0; k < 8; k++) {
        const b = (k / 8) * TAU;
        g.beginPath();
        g.moveTo(x + Math.cos(b) * 0.065 * u, y + Math.sin(b) * 0.065 * u);
        g.lineTo(x + Math.cos(b) * 0.095 * u, y + Math.sin(b) * 0.095 * u);
        g.stroke();
      }
    } else if (h % 2 === 0) g.fillText(String(h % 12), x, y);
    else {
      g.arc(x, y, 0.017 * u, 0, TAU);
      g.fill();
    }
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A ring turned from a flat outline: [radius, depth] pairs, facing the camera. */
function turned(outline: Array<[number, number]>, segments: number): LatheGeometry {
  const g = new LatheGeometry(
    [...outline, outline[0]!].map(([x, y]) => new Vector2(x, y)),
    segments,
  );
  g.rotateX(Math.PI / 2);
  return g;
}

export function createSignInScene(o: SignInSceneOptions): SignInScene {
  const renderer = new WebGLRenderer({
    canvas: o.canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.outputColorSpace = SRGBColorSpace;
  const scene = new Scene();
  const camera = new PerspectiveCamera(34, 1, 0.05, 900);

  // ── Sky ────────────────────────────────────────────────────────────────
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const skyMaterial = new ShaderMaterial({
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    uniforms: Object.fromEntries(
      [
        ['uArea', new Vector4()],
        ['uZenith', new Vector3()],
        ['uMid', new Vector3()],
        ['uHorizon', new Vector3()],
        ['uSun', new Vector3()],
        ['uCloud', new Vector3()],
        ['uShade', new Vector3()],
        ['uToward', new Vector3()],
        ['uPower', 1],
        ['uNight', 0],
        ['uMoon', 0],
        ['uStudio', 0],
      ].map(([k, value]) => [k as string, { value }]),
    ),
  });
  (skyMaterial.uniforms as Record<string, unknown>).uClouds = { value: null };
  // The same light and the same directions, shared with the sky.
  const cloudMaterial = new ShaderMaterial({
    vertexShader: SKY_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    depthTest: false,
    depthWrite: false,
    uniforms: skyMaterial.uniforms,
  });
  const painter = new Scene();
  const sheet = new Mesh(new PlaneGeometry(2, 2), skyMaterial);
  sheet.frustumCulled = false;
  painter.add(sheet);
  const picture = (w: number, h: number) =>
    new WebGLRenderTarget(w, h, { type: HalfFloatType, depthBuffer: false });
  // What the camera can see, sharp; and the whole sphere, small, for the metal to reflect.
  const SEEN = new Vector4(-0.98, 0.98, -0.06, 0.92);
  const seen = picture(o.touchScreen ? 2048 : 2560, o.touchScreen ? 1024 : 1280);
  const around = picture(1024, 512);
  const clouds = [
    picture(o.touchScreen ? 1024 : 1600, o.touchScreen ? 512 : 800),
    picture(256, 128),
  ] as const;
  around.texture.mapping = EquirectangularReflectionMapping;
  const dome = new Mesh(
    new SphereGeometry(400, 48, 32),
    new ShaderMaterial({
      vertexShader: DOME_VERTEX,
      fragmentShader: DOME_FRAGMENT,
      side: BackSide,
      depthWrite: false,
      uniforms: { uMap: { value: seen.texture }, uArea: { value: SEEN } },
    }),
  );
  dome.frustumCulled = false;
  scene.add(dome);
  const pmrem = new PMREMGenerator(renderer);
  let env: WebGLRenderTarget | null = null;

  // ── Water ──────────────────────────────────────────────────────────────
  const water = new Water(new PlaneGeometry(1600, 1600), {
    textureWidth: o.touchScreen ? 512 : 1024,
    textureHeight: o.touchScreen ? 512 : 1024,
    waterNormals: waveNormals(),
    waterColor: 0x04141f,
    distortionScale: 1,
  });
  water.rotation.x = -Math.PI / 2;
  const waterMaterial = water.material as ShaderMaterial;
  const wu = waterMaterial.uniforms;
  const ripples = [0, 1, 2, 3].map(() => new Vector2(0, 0));
  Object.assign(wu, {
    uRipples: { value: ripples },
    uHaze: { value: new Vector3() },
    uPulse: { value: new Color(0) },
  });
  waterMaterial.fragmentShader = WATER_FRAGMENT;
  // The mirror keeps true brightness, and softer copies of itself for rougher water.
  const mirror = wu.mirrorSampler!.value as Texture;
  mirror.type = HalfFloatType;
  mirror.generateMipmaps = true;
  mirror.minFilter = LinearMipmapLinearFilter;
  scene.add(water);

  // ── The ring ───────────────────────────────────────────────────────────
  // On a phone the ring is a few hundred dots across: half the facets look the same there.
  const fine = !o.touchScreen;
  const around360 = fine ? 240 : 110;
  const ring = new Group();
  ring.position.y = CENTER;
  scene.add(ring);
  const lines = turnedMetal();
  const titanium = new MeshPhysicalMaterial({
    color: '#a9b4c2',
    metalness: 1,
    roughness: 0.42,
    roughnessMap: lines,
    anisotropy: 0.75,
    clearcoat: 0.3,
    clearcoatRoughness: 0.18,
  });
  const dark = new MeshPhysicalMaterial({
    color: '#1a2230',
    metalness: 1,
    roughness: 0.36,
    roughnessMap: lines,
    anisotropy: 0.6,
    clearcoat: 0.6,
    clearcoatRoughness: 0.12,
  });
  const chrome = new MeshPhysicalMaterial({ color: '#e6edf6', metalness: 1, roughness: 0.07 });
  const gold = new MeshPhysicalMaterial({
    color: '#e0b67c',
    metalness: 1,
    roughness: 0.2,
    roughnessMap: lines,
  });
  const part = (g: BufferGeometry, m: MeshStandardMaterial, to: Object3D = ring) => {
    const mesh = new Mesh(g, m);
    to.add(mesh);
    return mesh;
  };
  // Outer case with chamfered edges and a channel cut in its face for the light.
  part(
    turned(
      [
        [2.42, -0.2],
        [3.04, -0.2],
        [3.1, -0.14],
        [3.1, 0.12],
        [3.02, 0.22],
        [2.99, 0.225],
        [2.985, 0.13],
        [2.775, 0.13],
        [2.77, 0.235],
        [2.745, 0.235],
        [2.735, 0.205],
        [2.46, 0.205],
        [2.42, 0.16],
      ],
      around360,
    ),
    titanium,
  );
  part(
    turned(
      [
        [2.775, 0.132],
        [2.985, 0.132],
        [2.985, 0.1],
        [2.775, 0.1],
      ],
      around360,
    ),
    dark,
  );
  const rim = new MeshPhysicalMaterial({ color: '#b9c6d6', metalness: 1, roughness: 0.34 });
  // A coin edge: fine flutes all the way round, as on a watch's bezel.
  const FLUTES = 220;
  const flutes = new InstancedMesh(
    new CylinderGeometry(0.036, 0.036, 0.2, fine ? 10 : 5, 1),
    rim,
    FLUTES,
  );
  {
    const m = new Matrix4();
    const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
    for (let i = 0; i < FLUTES; i++) {
      const a = (i / FLUTES) * TAU;
      m.compose(
        new Vector3(Math.sin(a) * 3.095, Math.cos(a) * 3.095, -0.01),
        q,
        new Vector3(1, 1, 1),
      );
      flutes.setMatrixAt(i, m);
    }
  }
  ring.add(flutes);
  part(new TorusGeometry(2.42, 0.028, fine ? 14 : 7, around360), chrome).position.z = 0.15;
  const marksGlow = bezelFace(2.735, 2.565, o.touchScreen ? 1024 : 2048, true);
  const bezel = new MeshPhysicalMaterial({
    map: bezelFace(2.735, 2.565, o.touchScreen ? 1024 : 2048, false),
    emissiveMap: marksGlow,
    emissive: '#ffffff',
    emissiveIntensity: 0,
    metalness: 0.55,
    roughness: 0.34,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
  });
  part(new RingGeometry(2.45, 2.735, 200), bezel).position.z = 0.207;

  // A hidden bezel of marks: one each quarter hour, longer on the hour.
  const marks = new InstancedMesh(new BoxGeometry(0.014, 1, 0.012), chrome, 96);
  {
    const m = new Matrix4();
    const q = new Quaternion();
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * TAU;
      const len = i % 4 === 0 ? 0.05 : 0.026;
      const at = 2.728 - len / 2;
      q.setFromAxisAngle(new Vector3(0, 0, 1), -a);
      m.compose(
        new Vector3(Math.sin(a) * at, Math.cos(a) * at, 0.209),
        q,
        new Vector3(i % 4 === 0 ? 1.35 : 1, len, 1),
      );
      marks.setMatrixAt(i, m);
    }
  }
  ring.add(marks);

  // Twenty-four hours, each a glowing wire inside one long glass tube, held by metal collars.
  // Midnight is at the top and the day runs clockwise.
  const HOURS = 24;
  const gap = 0.021;
  const light = (tube: number, z: number, haze: boolean) =>
    Array.from({ length: HOURS }, (_, i) => {
      const m = new MeshBasicMaterial(
        haze
          ? { color: 0, blending: AdditiveBlending, transparent: true, depthWrite: false }
          : { color: 0 },
      );
      const mesh = new Mesh(
        new TorusGeometry(2.88, tube, fine ? 10 : 6, fine ? 18 : 7, TAU / HOURS - gap * 2),
        m,
      );
      ring.add(mesh);
      mesh.rotation.z = Math.PI / 2 - ((i + 1) / HOURS) * TAU + gap;
      mesh.position.z = z;
      return m;
    });
  const wires = light(0.017, 0.185, false);
  const hazes = light(0.052, 0.18, true);
  // Black and added on top, the glass gives back only what it reflects.
  const glass = part(
    new TorusGeometry(2.88, 0.082, fine ? 20 : 10, around360),
    new MeshPhysicalMaterial({
      color: 0,
      roughness: 0.07,
      ior: 1.52,
      clearcoat: 1,
      clearcoatRoughness: 0.06,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  glass.position.z = 0.18;
  glass.renderOrder = 2;
  const collars = new InstancedMesh(
    new TorusGeometry(0.086, 0.021, fine ? 10 : 6, fine ? 24 : 12),
    chrome,
    HOURS,
  );
  {
    const m = new Matrix4();
    const q = new Quaternion();
    for (let i = 0; i < HOURS; i++) {
      const a = (i / HOURS) * TAU;
      // The collar's hole faces along the tube.
      q.setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(Math.cos(a), -Math.sin(a), 0));
      m.compose(
        new Vector3(Math.sin(a) * 2.88, Math.cos(a) * 2.88, 0.18),
        q,
        new Vector3(1, 1, 1.9),
      );
      collars.setMatrixAt(i, m);
    }
  }
  ring.add(collars);
  const spill = new Mesh(
    new RingGeometry(1.7, 4.1, 128, 1),
    new ShaderMaterial({
      vertexShader: SPILL_VERTEX,
      fragmentShader: SPILL_FRAGMENT,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTint: { value: new Color() },
        uUpTo: { value: 0 },
        uHead: { value: 0 },
        uEnergy: { value: 0 },
        uGain: { value: 1 },
      },
    }),
  );
  spill.position.z = 0.27;
  spill.renderOrder = 3;
  ring.add(spill);
  const su = spill.material.uniforms;
  const bead = part(
    new SphereGeometry(0.115, 40, 28),
    new MeshPhysicalMaterial({
      color: '#ffffff',
      emissive: '#dff8ff',
      emissiveIntensity: 1.6,
      roughness: 0.05,
      clearcoat: 1,
    }),
  );
  bead.position.z = 0.2;

  // Three thin rings lie flat inside the dial, and open into a gyroscope while it works.
  const gimbal = (r: number, w: number, m: MeshPhysicalMaterial) => {
    const g = new Group();
    part(
      turned(
        [
          [r - w, -0.045],
          [r, -0.045],
          [r + 0.012, -0.03],
          [r + 0.012, 0.03],
          [r, 0.045],
          [r - w, 0.045],
          [r - w - 0.012, 0.03],
          [r - w - 0.012, -0.03],
        ],
        around360,
      ),
      m,
      g,
    );
    for (const s of [-1, 1]) {
      const pin = part(new SphereGeometry(0.07, 20, 14), chrome, g);
      pin.position.set(s * (r + 0.02), 0, 0);
    }
    ring.add(g);
    return g;
  };
  const gimbals = [
    { g: gimbal(2.3, 0.09, titanium), axis: new Vector3(1, 0, 0), speed: 1 },
    { g: gimbal(2.135, 0.055, gold), axis: new Vector3(0, 1, 0), speed: -1.35 },
    { g: gimbal(1.995, 0.08, dark), axis: new Vector3(0.7, 0.7, 0).normalize(), speed: 1.7 },
  ];

  // A domed crystal over the middle. Like the tube, it only adds what it reflects.
  const crystalMaterial = new MeshPhysicalMaterial({
    color: 0,
    roughness: 0.02,
    ior: 1.6,
    clearcoat: 1,
    clearcoatRoughness: 0.02,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  const crystal = part(
    new SphereGeometry(5.2, fine ? 64 : 32, fine ? 24 : 10, 0, TAU, 0, Math.asin(1.9 / 5.2)),
    crystalMaterial,
  );
  crystal.rotation.x = Math.PI / 2;
  crystal.position.z = 0.1 - Math.sqrt(5.2 ** 2 - 1.9 ** 2);
  crystal.renderOrder = 2;

  const armour = new MeshPhysicalMaterial({
    color: '#cfd8e3',
    metalness: 0.82,
    roughness: 0.46,
    roughnessMap: lines,
    clearcoat: 0.4,
    clearcoatRoughness: 0.2,
  });
  const machine = createMachine(armour, dark, fine);
  ring.add(machine.group);

  // ── Light ──────────────────────────────────────────────────────────────
  const sun = new DirectionalLight('#fff', 1);
  const front = new DirectionalLight('#cfe2ff', 0.5);
  front.position.set(-6, 9, 12);
  const core = new PointLight(CYAN, 0, 26, 1.7);
  core.position.y = CENTER;
  scene.add(sun, front, core);
  const soft = glowTexture();
  const glow = (color: string, size: number, z = 0) => {
    const s = new Sprite(
      new SpriteMaterial({
        map: soft,
        color,
        blending: AdditiveBlending,
        depthWrite: false,
        transparent: true,
        opacity: 0,
      }),
    );
    s.scale.setScalar(size);
    s.position.z = z;
    ring.add(s);
    return s;
  };
  const heart = glow('#ffffff', 1);
  const aura = glow('#19cfff', 6, -0.3);
  const beadGlow = glow('#7fe9ff', 1.1, 0.3);

  // Sparks drawn into the heart while it works.
  const SPARKS = o.touchScreen ? 260 : 620;
  const sparks = new BufferGeometry();
  const sparkAt = new Float32Array(SPARKS * 3);
  sparks.setAttribute('position', new BufferAttribute(sparkAt, 3));
  const r = seeded(29);
  const spark = Array.from({ length: SPARKS }, () => ({
    a: r() * TAU,
    d: r(),
    tilt: (r() - 0.5) * 1.5,
    v: 0.16 + r() * 0.3,
  }));
  const sparkMaterial = new PointsMaterial({
    map: soft,
    color: '#8fecff',
    size: 0.085,
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  const dust = new Points(sparks, sparkMaterial);
  dust.frustumCulled = false;
  ring.add(dust);

  // ── The bay ────────────────────────────────────────────────────────────
  const paraw = createBoat();
  paraw.boat.rotation.y = 0.35;
  const lantern = glow('#ffa64d', 3.4);
  lantern.position.set(-2.6, 1.15, 1.5);
  paraw.boat.add(lantern);
  const birds = createBirds(o.touchScreen ? 6 : 9);
  const drops = createDrops(o.touchScreen ? 70 : 150, r, around.texture, fine);
  scene.add(paraw.boat, birds.mesh, drops.mesh);
  let boatAt = 20;
  let spread = 40;

  // A glint far brighter than its surroundings cannot be smoothed and breaks thin edges into dots,
  // so metal and glass are held to a brightness the edge smoothing can work with.
  ring.traverse((c) => {
    if (!(c instanceof Mesh) || !(c.material instanceof MeshPhysicalMaterial)) return;
    c.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        '#include <opaque_fragment>\ngl_FragColor.rgb = min(gl_FragColor.rgb, vec3(1.6));',
      );
    };
  });

  // ── Time ───────────────────────────────────────────────────────────────
  let hour = 0;
  let night = 0;
  const v3 = (name: string, v: readonly number[]) =>
    (skyMaterial.uniforms[name]!.value as Vector3).set(v[0]!, v[1]!, v[2]!);
  const paint = (
    target: WebGLRenderTarget,
    cloud: WebGLRenderTarget,
    area: Vector4,
    studio: number,
  ) => {
    (skyMaterial.uniforms.uArea!.value as Vector4).copy(area);
    skyMaterial.uniforms.uStudio!.value = studio;
    skyMaterial.uniforms.uClouds!.value = null;
    sheet.material = cloudMaterial;
    renderer.setRenderTarget(cloud);
    renderer.render(painter, flat);
    skyMaterial.uniforms.uClouds!.value = cloud.texture;
    sheet.material = skyMaterial;
    renderer.setRenderTarget(target);
    renderer.render(painter, flat);
    renderer.setRenderTarget(null);
  };
  /** The sky is heavy to paint, so a new time waits for the next frame and only the last counts. */
  let pending = -1;
  const setTime = (minutes: number) => {
    pending = minutes;
    wake();
  };
  const applyTime = (minutes: number) => {
    const s = skyAt(minutes);
    hour = minutes / 60;
    night = s.night;
    for (const [k, v] of [
      ['uZenith', s.zenith],
      ['uMid', s.mid],
      ['uHorizon', s.horizon],
      ['uSun', s.sun],
      ['uCloud', s.cloud],
      ['uShade', s.shade],
      ['uToward', s.toward],
    ] as const)
      v3(k, v);
    skyMaterial.uniforms.uPower!.value = s.sunPower;
    skyMaterial.uniforms.uNight!.value = s.night;
    skyMaterial.uniforms.uMoon!.value = s.moon ? 1 : 0;
    paint(seen, clouds[0], SEEN, 0);
    paint(
      around,
      clouds[1],
      new Vector4(-Math.PI, Math.PI, -Math.PI / 2, Math.PI / 2),
      0.2 + (1 - s.night) * 0.3,
    );
    env?.dispose();
    env = pmrem.fromEquirectangular(around.texture);
    scene.environment = env.texture;
    scene.environmentIntensity = 1 + s.night * 0.5;
    sun.position.set(...s.toward).multiplyScalar(60);
    sun.color.setRGB(s.sun[0], s.sun[1], s.sun[2]);
    sun.intensity = s.sunPower * 1.5;
    front.intensity = 1.5 - s.night * 0.5;
    (wu.sunDirection!.value as Vector3).set(...s.toward).normalize();
    (wu.sunColor!.value as Color)
      .setRGB(s.sun[0], s.sun[1], s.sun[2])
      .multiplyScalar(s.moon ? 0.28 : 0.75);
    (wu.waterColor!.value as Color).setRGB(
      0.002 + s.mid[0] * 0.05,
      0.008 + s.mid[1] * 0.1,
      0.014 + s.mid[2] * 0.12,
    );
    (wu.uHaze!.value as Vector3).set(s.horizon[0], s.horizon[1], s.horizon[2]).multiplyScalar(0.8);
    // Sunlight comes through the cloth; after dark a lantern is lit.
    paraw.cloth.emissive.setRGB(s.sun[0], s.sun[1], s.sun[2]);
    paraw.cloth.emissiveIntensity = 0.3 * s.sunPower * (1 - s.night);
    paraw.accent.emissive.set('#0d8fb0');
    paraw.accent.emissiveIntensity = 0.22 * (1 - s.night);
    lantern.material.opacity = s.night * 0.95;
    birds.material.opacity = Math.max(0, 0.85 - s.night * 1.6);
    birds.mesh.visible = birds.material.opacity > 0.02;
    bezel.emissiveIntensity = 0.15 + s.night * 0.6;
    const a = (hour / 24) * TAU;
    bead.position.set(Math.sin(a) * 2.88, Math.cos(a) * 2.88, 0.2);
    beadGlow.position.set(bead.position.x, bead.position.y, 0.34);
  };

  // ── Framing: the ring sits beside the form on a computer, above it on a phone ──
  let width = 1;
  let height = 1;
  let distance = 20;
  let quality = o.touchScreen ? 1.5 : 2;
  const place = { x: 0, y: 0, r: 100 };
  let composer: EffectComposer | null = null;
  let bloom: UnrealBloomPass | null = null;
  let lens: ShaderPass | null = null;
  if (!o.touchScreen) {
    composer = new EffectComposer(
      renderer,
      new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: 4 }),
    );
    composer.addPass(new RenderPass(scene, camera));
    // The sun's glint on polished glass is thousands of times brighter than the sky around it.
    // Unlimited, one such pixel would fill the whole picture with glow.
    composer.addPass(
      new ShaderPass({
        uniforms: { tDiffuse: { value: null } },
        vertexShader: FULL_VERTEX,
        fragmentShader:
          'varying vec2 vUv; uniform sampler2D tDiffuse; void main() { gl_FragColor = vec4(clamp(texture2D(tDiffuse, vUv).rgb, 0.0, 3.5), 1.0); }',
      }),
    );
    bloom = new UnrealBloomPass(new Vector2(4, 4), 0.2, 0.5, 1.05);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    lens = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
      vertexShader: FULL_VERTEX,
      fragmentShader: LENS_FRAGMENT,
    });
    composer.addPass(lens);
  }
  const resize = () => {
    width = Math.max(1, o.host.clientWidth);
    height = Math.max(1, o.host.clientHeight);
    // A large screen is sharp enough with fewer extra dots, and they are what costs most.
    const budget = Math.sqrt((o.touchScreen ? 1.6e6 : 2.6e6) / (width * height));
    const ratio = Math.min(window.devicePixelRatio || 1, quality, Math.max(0.6, budget));
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    composer?.setPixelRatio(ratio);
    composer?.setSize(width, height);
    if (width >= 1024) {
      // The form's panel is 36rem wide (AuthLayout).
      const free = width - 576;
      place.r = Math.min(height * 0.33, free * 0.4);
      place.x = free * 0.5;
      place.y = height * 0.435;
    } else {
      // The same sum as the space AuthLayout leaves, so a short phone still shows the button.
      place.r = Math.max(52, Math.min(width * 0.32, 192, height * 0.4 - 192));
      place.x = width / 2;
      place.y = 84 + place.r;
    }
    camera.aspect = width / height;
    distance = (R * height) / (2 * Math.tan(MathUtils.degToRad(camera.fov / 2)) * place.r);
    // The boat stays in the open water beside the ring, whatever the screen.
    const far = (place.r / R) * (distance / (distance + 75));
    boatAt = (width >= 1024 ? Math.min(place.r * 1.24, place.x - 44) : width * 0.41) / far;
    spread = (width * 0.75) / far;
    if (o.clock) {
      o.clock.style.left = `${place.x}px`;
      o.clock.style.top = `${place.y}px`;
      o.clock.style.setProperty('--ring', `${(place.r * CASE) / R}px`);
    }
    wake();
  };

  // ── State ──────────────────────────────────────────────────────────────
  type Mode = 'idle' | 'wait' | 'enter';
  let mode: Mode = 'idle';
  let energy = 0;
  let spin = 0;
  let open = 0;
  let trouble = 0;
  let entered = -1;
  let done: (() => void) | null = null;
  let lastRipple = 0;
  const live = ripples.map(() => ({ born: -1e9, power: 0 }));
  const ripple = (power: number) => {
    const oldest = live.reduce((a, b) => (a.born < b.born ? a : b));
    oldest.born = performance.now();
    oldest.power = power;
    wake();
  };
  const pointer = { x: 0, y: 0 };
  const drift = { x: 0, y: 0 };
  const onPointer = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
  };
  if (!o.calm) window.addEventListener('pointermove', onPointer, { passive: true });

  let running = true;
  let isPrepared = false;
  let isDisposed = false;
  let frame = 0;
  let last = 0;
  let born = -1;
  let slow = 0;
  let crawling = 0;
  let lightest = false;
  const tint = new Color();
  const ALARM = new Color('#ff4a26');
  const WHITE = new Color('#ffffff');
  const tick = (now: number) => {
    frame = 0;
    if (!running) return;
    // Calm water is fine at 30 frames a second; anything that moves gets them all.
    if (mode === 'idle' && energy < 0.02 && now - born > 3500 && now - last < 30) {
      frame = requestAnimationFrame(tick);
      return;
    }
    if (pending >= 0) {
      applyTime(pending);
      pending = -1;
    }
    if (born < 0) born = now;
    const gone = last === 0 ? 16 : now - last;
    const dt = Math.min(0.05, gone / 1000);
    last = now;
    if (now - born > 1200) {
      crawling = gone > 160 ? crawling + 1 : 0;
      if (crawling >= 3 && !lightest) {
        // Far too slow: everything optional goes at once, so typing is never held up.
        lightest = true;
        crawling = 0;
        composer?.dispose();
        composer = null;
        bloom = null;
        lens = null;
        quality = 0.6;
        resize();
      } else if (lightest && crawling >= 12 && gone > 320 && mode !== 'enter') {
        running = false;
        o.onTooSlow();
        return;
      }
      slow = gone > 45 ? slow + 1 : Math.max(0, slow - 0.4);
      if (slow > 16 && quality > 0.7) {
        // First the finest sharpness goes, then the glow, then more. It should never stutter.
        slow = 0;
        if (quality > 1.3) quality -= 0.35;
        else if (composer) {
          composer.dispose();
          composer = null;
          bloom = null;
          lens = null;
        } else quality = Math.max(0.65, quality - 0.3);
        resize();
      }
    }
    const t = now / 1000;
    const age = now - born;
    const arrive = o.intro ? MathUtils.smootherstep(age, 0, 2200) : 1;
    const working = mode === 'idle' ? 0 : 1;
    const ease = (rate: number) => 1 - Math.exp(-dt * rate);
    energy += (working - energy) * ease(working ? 2.6 : 3.4);
    open += (working - open) * ease(working ? 2.2 : 2.8);
    trouble = Math.max(0, trouble - dt * 0.55);
    // Full for the first moment, then it lets go.
    const alarm = MathUtils.smoothstep(trouble, 0, 0.7);
    if (!o.calm) spin += dt * energy * energy * 3.4;

    // The hours: lit up to now, brightest at now; a light runs around them while it works.
    const upTo = hour * (o.intro ? MathUtils.smoothstep(age, 350, 1900) : 1);
    const head = (t * 1.35) % 1;
    tint.copy(CYAN).lerp(ALARM, alarm);
    // Slow enough (under three a second) to be safe for people sensitive to flashing.
    const flicker = 1 + alarm * Math.sin(t * 15) * 0.3;
    for (let i = 0; i < HOURS; i++) {
      const on = MathUtils.clamp(upTo - i, 0, 1);
      const rest = on * (0.3 + 1.1 * ((i + 1) / Math.max(1, hour)) ** 2.4);
      const behind = (((head - i / HOURS) % 1) + 1) % 1;
      const chase = Math.exp(-behind * 5.2) * 1.7 + 0.3;
      const power = Math.max(MathUtils.lerp(rest, chase, energy), alarm * 1.25) * flicker;
      // The wire burns nearly white; its colour is in the glow around it.
      wires[i]!.color.copy(tint)
        .lerp(WHITE, 0.28)
        .multiplyScalar(0.02 + power * 1.9);
      hazes[i]!.color.copy(tint).multiplyScalar(power * 0.5);
    }
    (su.uTint!.value as Color).copy(tint);
    su.uUpTo!.value = upTo / 24;
    su.uHead!.value = head;
    su.uEnergy!.value = energy;
    su.uGain!.value = (0.75 + night * 0.35 + alarm * 0.9) * flicker * arrive;
    const orbit = ((MathUtils.lerp(upTo / 24, head, energy > 0.5 ? 1 : 0) % 1) + 1) % 1;
    const beadAngle = energy > 0.5 ? orbit * TAU : (upTo / 24) * TAU;
    bead.position.x = Math.sin(beadAngle) * 2.88;
    bead.position.y = Math.cos(beadAngle) * 2.88;
    beadGlow.position.x = bead.position.x;
    beadGlow.position.y = bead.position.y;
    beadGlow.material.opacity = (0.5 + Math.sin(t * 2.2) * 0.1) * arrive;
    beadGlow.scale.setScalar(0.95 + energy * 0.7);

    // Flat at rest, a gyroscope at work.
    gimbals.forEach(({ g, axis, speed }, i) => {
      const lean = Math.sin(t * 0.35 + i * 2) * 0.035 * (1 - energy);
      const full = spin * speed;
      // Coming to rest, each ring finishes its turn instead of snapping back.
      const settled = Math.round(full / Math.PI) * Math.PI;
      g.quaternion.setFromAxisAngle(
        axis,
        MathUtils.lerp(settled, full, Math.min(1, open * 1.3)) + lean,
      );
      g.rotateZ(t * 0.05 * (i % 2 ? -1 : 1));
    });

    const beat = 0.86 + Math.sin(t * 7) * 0.14;
    let burst = 0;
    let through = 0;
    if (mode === 'enter') {
      if (entered < 0) entered = now;
      const k = MathUtils.clamp((now - entered) / (o.calm ? 800 : 1250), 0, 1);
      through = o.calm ? 0 : k * k * k;
      burst = MathUtils.smoothstep(k, 0.5, 1) ** 1.5;
      if (k >= 0.86 && done) {
        done();
        done = null;
      }
    }
    drops.update(t, dt, o.calm ? 0 : energy, burst);
    (drops.uniforms.uCore!.value as Vector3).copy(core.position);
    (drops.uniforms.uGlow!.value as Color).copy(tint).multiplyScalar(energy * 1.5 + burst * 2);
    crystalMaterial.opacity = Math.max(0, 1 - energy * 2) * 0.4;
    crystal.visible = crystalMaterial.opacity > 0.01;
    const sway = o.calm ? 0 : t;
    paraw.boat.position.set(boatAt + Math.sin(sway * 0.02) * 1.5, Math.sin(sway * 0.8) * 0.05, -75);
    paraw.boat.rotation.z = Math.sin(sway * 0.7) * 0.025;
    paraw.boat.rotation.x = -0.05 + Math.sin(sway * 0.53) * 0.03;
    if (birds.mesh.visible) birds.update(o.calm ? 20 : t, spread);
    machine.update({
      t,
      dt,
      // A refusal throws the armour open for a moment, even when the answer came at once.
      energy: Math.max(energy, alarm * 0.62),
      calm: o.calm,
      burst,
      tint,
      day: upTo / 24,
      minute: hour % 1,
      night,
      arrive,
    });
    (wu.uPulse!.value as Color).copy(tint).multiplyScalar(Math.max(energy, alarm));
    heart.material.opacity = Math.min(1, energy * 0.14 + burst);
    heart.scale.setScalar(0.3 + energy * 1.1 * beat + burst * 9);
    aura.material.opacity = energy * 0.08 + burst * 0.35;
    aura.scale.setScalar(5 + energy * 2.4 + burst * 8);
    core.intensity = Math.max(energy, alarm) * 11 * beat + burst * 90;
    core.color.copy(tint);
    sparkMaterial.opacity = o.calm ? 0 : energy * 0.85;
    if (energy > 0.01) {
      for (let i = 0; i < SPARKS; i++) {
        const s = spark[i]!;
        s.d -= dt * s.v * (0.5 + energy + burst * 3);
        if (s.d < 0) s.d += 1;
        const rad = 0.15 + s.d * 3.9;
        const a = s.a + (1 - s.d) * 3.4 + t * 0.5;
        sparkAt[i * 3] = Math.cos(a) * rad;
        sparkAt[i * 3 + 1] = Math.sin(a) * rad;
        sparkAt[i * 3 + 2] = s.tilt * s.d * 1.7;
      }
      sparks.getAttribute('position').needsUpdate = true;
    }
    if (lens) lens.uniforms.uTime!.value = t;
    if (bloom) bloom.strength = 0.16 + night * 0.1 + energy * 0.02 + burst * 0.4;
    renderer.toneMappingExposure =
      (0.9 + burst * 0.5) * (o.intro ? MathUtils.smoothstep(age, 0, 1100) : 1);

    if (mode === 'wait' && now - lastRipple > 620) {
      lastRipple = now;
      ripple(0.2);
    }
    ripples.forEach((u, i) => {
      const l = live[i]!;
      const k = (now - l.born) / 2600;
      if (k > 1) u.set(0, 0);
      else u.set(0.3 + k * 11, l.power * (1 - k) ** 1.6);
    });
    wu.time!.value = o.calm ? t * 0.45 : t;

    ring.position.y = CENTER + (o.calm ? 0 : Math.sin(t * 0.55) * 0.045);
    // Shaken like a locked door.
    ring.rotation.z = o.calm ? 0 : Math.sin(t * 40) * 0.022 * alarm * alarm;
    ring.rotation.y =
      drift.x * 0.09 + (o.calm ? -0.1 : Math.sin(t * 0.21) * 0.05 - 0.05) * (1 - energy * 0.6);
    ring.rotation.x = drift.y * 0.04;

    drift.x += (pointer.x - drift.x) * ease(2.4);
    drift.y += (pointer.y - drift.y) * ease(2.4);
    const glide = 1 - arrive;
    const pull = energy * (width >= 1024 ? 0.08 : 0.03);
    const z = distance * (1 - pull) * (1 + glide * 0.42);
    camera.position.set(
      drift.x * 0.55 * (1 - through) + glide * 1.6,
      MathUtils.lerp(0.98 - drift.y * 0.14 + glide * 1.1, CENTER, through),
      MathUtils.lerp(z, -1.2, through),
    );
    camera.rotation.set(
      0,
      ((drift.x * 0.55 + glide * 1.6) / Math.max(8, distance)) * (1 - through),
      0,
    );
    camera.fov = 34 + through * 30;
    // The horizon stays level; the picture is shifted so that the ring lands where it should.
    const unit = place.r / R;
    const cy = place.y + (CENTER - 0.98) * unit;
    camera.setViewOffset(
      width,
      height,
      (width / 2 - place.x) * (1 - through),
      (height / 2 - cy) * (1 - through),
      width,
      height,
    );
    camera.updateProjectionMatrix();
    if (o.clock) o.clock.style.opacity = String(Math.max(0, arrive - energy * 1.7));
    if (composer) composer.render(dt);
    else renderer.render(scene, camera);
    frame = requestAnimationFrame(tick);
  };
  const wake = () => {
    if (running && isPrepared && frame === 0) frame = requestAnimationFrame(tick);
  };

  const observer = new ResizeObserver(resize);
  observer.observe(o.host);
  resize();

  /**
   * Building the shaders can take seconds on Windows. It is all done here, off to the side, so
   * the first frame moves at once and pressing "Sign in" never waits for a part not yet seen.
   */
  const compile = (
    what: Scene,
    eye: OrthographicCamera | PerspectiveCamera,
    to: WebGLRenderTarget | null,
  ) => {
    renderer.setRenderTarget(to);
    const wait = renderer.compileAsync(what, eye);
    renderer.setRenderTarget(null);
    return wait;
  };
  const prepare = async () => {
    sheet.material = cloudMaterial;
    const cloudReady = compile(painter, flat, clouds[0]);
    sheet.material = skyMaterial;
    await Promise.all([cloudReady, compile(painter, flat, seen)]);
    if (isDisposed) return;
    applyTime(o.minutes);
    // Once as the water's mirror sees it, once as the screen does.
    await compile(scene, camera, seen);
    if (!composer && !isDisposed) await compile(scene, camera, null);
    if (isDisposed) return;
    isPrepared = true;
    wake();
  };

  return {
    prepared: prepare(),
    setTime,
    touch: () => {
      if (mode === 'idle') ripple(0.09);
    },
    wait: () => {
      mode = 'wait';
      trouble = 0;
      entered = -1;
      ripple(0.34);
    },
    refuse: () => {
      if (mode === 'idle') return;
      mode = 'idle';
      trouble = 1;
      ripple(0.4);
    },
    enter: () =>
      new Promise((resolve) => {
        if (!running || !isPrepared || document.hidden) return resolve();
        mode = 'enter';
        entered = -1;
        done = resolve;
        // If drawing stops for any reason, signing in still goes on.
        setTimeout(resolve, 1700);
      }),
    setRunning: (on) => {
      running = on;
      last = 0;
      if (on) wake();
    },
    dispose: () => {
      running = false;
      isDisposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('pointermove', onPointer);
      done?.();
      scene.traverse((c) => {
        if (c instanceof Mesh || c instanceof Points) (c.geometry as BufferGeometry).dispose();
      });
      composer?.dispose();
      env?.dispose();
      pmrem.dispose();
      seen.dispose();
      clouds.forEach((c) => c.dispose());
      around.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
