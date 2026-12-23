/**
 * The 3D room: one renderer, one loop. It draws at up to 30 frames a second when nothing moves
 * but the cat, 60 while the camera does, and nothing at all when it is off the screen or the tab
 * is hidden. Loaded only when the dashboard shows it (see RoomStage).
 */
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  AlwaysStencilFunc,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  EqualStencilFunc,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Path,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  Raycaster,
  RepeatWrapping,
  ReplaceStencilOp,
  Scene,
  Shape,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as M from './models';
import { roomLight } from './light';
import type { RoomShape, SpotId } from './room-state';

export interface RoomOptions {
  canvas: HTMLCanvasElement;
  host: HTMLElement;
  /** No camera flights and no idle movement. */
  still: boolean;
  touch: boolean;
  parol: boolean;
  pin: (id: SpotId) => HTMLElement | null;
  onPick: (id: SpotId | 'cat' | null) => void;
}
export interface Room {
  setShape: (shape: RoomShape) => void;
  /** Minutes since midnight. The wall clock shows them and the light follows. */
  setTime: (minutes: number) => void;
  focus: (id: SpotId | null) => void;
  setRunning: (on: boolean) => void;
  dispose: () => void;
}

/** Where each thing stands, what its pin points at, and from where the camera looks at it. */
const PLACES: Record<
  SpotId,
  { at: [number, number, number]; pin: [number, number, number]; from: [number, number, number] }
> = {
  calendar: { at: [-4.88, 3.15, 1.55], pin: [-4.8, 4.25, 1.55], from: [1, 0.35, 0.35] },
  tasks: { at: [0.75, 1.62, -2.95], pin: [0.1, 2.5, -2.95], from: [0.25, 0.75, 1] },
  money: { at: [2.05, 1.95, -3], pin: [2.05, 2.85, -3], from: [0.35, 0.35, 1] },
  sleep: { at: [-3.45, 0.9, -1.7], pin: [-3.4, 1.75, -1.1], from: [0.9, 0.75, 1] },
  bills: { at: [4.05, 1.75, -2.4], pin: [4.35, 2.62, -2.35], from: [0.15, 0.2, 1] },
  habits: { at: [-4.05, 1.3, 2.95], pin: [-4.05, 2.7, 2.95], from: [1, 0.4, 0.75] },
  meals: { at: [0.85, 0.75, 0.75], pin: [0.85, 1.45, 0.75], from: [0.5, 0.95, 1] },
  chores: { at: [4.05, 0.7, 0.35], pin: [4.05, 1.65, 0.35], from: [0.4, 0.6, 1] },
};
const HOME_LOOK = new Vector3(-0.15, 1.45, -0.35);

export function createRoom(o: RoomOptions): Room {
  const renderer = new WebGLRenderer({
    canvas: o.canvas,
    antialias: true,
    alpha: true,
    stencil: true,
    powerPreference: 'low-power',
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // Shadows are drawn again only when the light or the furniture changes.
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.05);
  scene.environment = env.texture;
  pmrem.dispose();

  // ── The shell ──────────────────────────────────────────────────────────
  const shell = new Group();
  scene.add(shell);
  const wallBack = new MeshStandardMaterial({ color: '#4f93a0', roughness: 0.95 });
  const wallSide = new MeshStandardMaterial({ color: '#3f7f90', roughness: 0.95 });
  const floorArt = M.floorTexture();
  floorArt.repeat.set(0.16, 0.16);
  const boards = new MeshStandardMaterial({ map: floorArt, roughness: 0.62 });
  M.add(
    shell,
    new BoxGeometry(10.2, 0.3, 8.2),
    [
      M.mat(M.C.woodDark),
      M.mat(M.C.woodDark),
      new MeshStandardMaterial({ map: M.floorTexture(), roughness: 0.55 }),
      M.mat(M.C.woodDark),
      M.mat(M.C.woodDark),
      M.mat(M.C.woodDark),
    ],
    [0, -0.15, 0],
  );
  boards.dispose();
  floorArt.dispose();

  const WIN = { x: 0.75, y: 3.35, w: 3.5, h: 2.5 };
  const back = new Shape([
    new Vector2(-5.1, 0),
    new Vector2(5.1, 0),
    new Vector2(5.1, 5.6),
    new Vector2(-5.1, 5.6),
  ]);
  back.holes.push(
    new Path([
      new Vector2(WIN.x - WIN.w / 2, WIN.y - WIN.h / 2),
      new Vector2(WIN.x - WIN.w / 2, WIN.y + WIN.h / 2),
      new Vector2(WIN.x + WIN.w / 2, WIN.y + WIN.h / 2),
      new Vector2(WIN.x + WIN.w / 2, WIN.y - WIN.h / 2),
    ]),
  );
  M.add(
    shell,
    new ExtrudeGeometry(back, { depth: 0.2, bevelEnabled: false }),
    wallBack,
    [0, 0, -4.2],
  );
  M.add(shell, new BoxGeometry(0.2, 5.6, 8.2), wallSide, [-5.1, 2.8, 0]);
  for (const [w, d, x, z] of [
    [10.2, 0.08, 0, -3.96],
    [0.08, 8.1, -4.96, 0],
  ] as const)
    M.add(shell, new BoxGeometry(w, 0.26, d), M.mat('#f1e9da', 0.8), [x, 0.13, z]);
  // The slab it all floats on, with a lit edge.
  const slab = M.add(
    shell,
    new RoundedBoxGeometry(11.2, 0.5, 9.2, 4, 0.24),
    M.mat('#0f2140', 0.4, 0.3),
    [0, -0.56, 0],
  );
  slab.castShadow = false;
  const rim = new MeshBasicMaterial({ color: '#00e5ff', transparent: true, opacity: 0.9 });
  M.add(shell, new RoundedBoxGeometry(11.24, 0.05, 9.24, 3, 0.025), rim, [0, -0.52, 0]).castShadow =
    false;

  // Window frame and sliding capiz panels.
  const trim = M.mat('#6b3222', 0.7);
  for (const s of [-1, 1]) {
    M.add(shell, new BoxGeometry(0.16, WIN.h + 0.3, 0.34), trim, [
      WIN.x + (s * (WIN.w + 0.14)) / 2,
      WIN.y,
      -4.05,
    ]);
    M.add(shell, new BoxGeometry(WIN.w + 0.3, 0.16, 0.34), trim, [
      WIN.x,
      WIN.y + (s * (WIN.h + 0.14)) / 2,
      -4.05,
    ]);
  }
  M.add(shell, new BoxGeometry(0.09, WIN.h, 0.1), trim, [WIN.x, WIN.y, -4.05]);
  M.add(shell, new BoxGeometry(WIN.w, 0.08, 0.1), trim, [WIN.x, WIN.y + 0.5, -4.05]);
  M.add(shell, new BoxGeometry(WIN.w + 0.7, 0.1, 0.55), trim, [
    WIN.x,
    WIN.y - WIN.h / 2 - 0.12,
    -3.85,
  ]);
  const capizArt = M.drawn(128, 384, (c) => {
    c.fillStyle = '#6b3222';
    c.fillRect(0, 0, 128, 384);
    for (let y = 0; y < 9; y++)
      for (let x = 0; x < 3; x++) {
        const [px, py] = [x * 42 + 4, y * 42 + 5];
        const g = c.createLinearGradient(px, py, px + 36, py + 36);
        g.addColorStop(0, '#fff9ec');
        g.addColorStop(0.5, '#efe4d0');
        g.addColorStop(1, '#fffdf6');
        c.fillStyle = g;
        c.fillRect(px, py, 36, 36);
      }
  });
  const capiz = new MeshStandardMaterial({
    map: capizArt,
    emissiveMap: capizArt,
    emissive: '#ffe9c4',
    emissiveIntensity: 0.12,
    roughness: 0.35,
  });
  for (const s of [-1, 1])
    M.add(shell, new BoxGeometry(0.78, WIN.h + 0.2, 0.07), capiz, [
      WIN.x + s * (WIN.w / 2 + 0.53),
      WIN.y,
      -3.9,
    ]);

  // ── Outside the window: a city with real depth, seen only through the glass ──
  const inWindow = <T extends Material>(m: T): T => {
    m.stencilWrite = true;
    m.stencilRef = 1;
    m.stencilFunc = EqualStencilFunc;
    return m;
  };
  const pane = new Mesh(
    new PlaneGeometry(WIN.w, WIN.h),
    new MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: AlwaysStencilFunc,
      stencilZPass: ReplaceStencilOp,
    }),
  );
  pane.position.set(WIN.x, WIN.y, -4.1);
  pane.renderOrder = -10;
  scene.add(pane);
  const outside = new Group();
  scene.add(outside);
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 4;
  skyCanvas.height = 128;
  const skyArt = new CanvasTexture(skyCanvas);
  skyArt.colorSpace = SRGBColorSpace;
  const sky = new Mesh(
    new PlaneGeometry(90, 34),
    inWindow(new MeshBasicMaterial({ map: skyArt, toneMapped: false })),
  );
  sky.position.set(-20, -9, -34);
  sky.renderOrder = -9;
  outside.add(sky);
  const orbMaterial = inWindow(new MeshBasicMaterial({ color: '#fff', toneMapped: false }));
  const orb = new Mesh(new SphereGeometry(1.5, 32, 20), orbMaterial);
  orb.renderOrder = -8;
  outside.add(orb);
  const litArt = M.drawn(64, 256, (c) => {
    const r = M.seeded(21);
    c.clearRect(0, 0, 64, 256);
    for (let y = 0; y < 25; y++)
      for (let x = 0; x < 5; x++)
        if (r() > 0.42) {
          c.fillStyle = r() > 0.25 ? '#ffd98a' : '#b8e2ff';
          c.fillRect(x * 12 + 4, y * 10 + 6, 6, 5);
        }
  });
  litArt.wrapS = litArt.wrapT = RepeatWrapping;
  const cityLayers = [
    { n: 24, x: -18, z: -25, spread: 44, low: 12.8, high: 16.6, w: 2.1, seed: 31 },
    { n: 18, x: -9.5, z: -15, spread: 28, low: 16.9, high: 19.2, w: 1.5, seed: 77 },
  ].map((l, i) => {
    const wall = inWindow(new MeshBasicMaterial({ toneMapped: false }));
    const lit = inWindow(
      new MeshBasicMaterial({
        map: litArt,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    const blocks = new InstancedMesh(new BoxGeometry(1, 1, 1), wall, l.n);
    const windows = new InstancedMesh(new PlaneGeometry(1, 1), lit, l.n);
    const r = M.seeded(l.seed);
    const m = new Matrix4();
    for (let k = 0; k < l.n; k++) {
      const h = l.low + r() * (l.high - l.low);
      const w = l.w * (0.7 + r() * 0.7);
      const x = l.x + (k / (l.n - 1) - 0.5) * l.spread + r();
      const z = l.z - r() * 3;
      m.makeScale(w, h, w);
      m.setPosition(x, -20 + h / 2, z);
      blocks.setMatrixAt(k, m);
      m.makeScale(w * 0.92, h * 0.96, 1);
      m.setPosition(x, -20 + h / 2, z + w / 2 + 0.03);
      windows.setMatrixAt(k, m);
    }
    blocks.renderOrder = -7 + i * 2;
    windows.renderOrder = -6 + i * 2;
    blocks.frustumCulled = windows.frustumCulled = false;
    outside.add(blocks, windows);
    return { wall, lit };
  });

  // ── Furniture ──────────────────────────────────────────────────────────
  const put = (g: Object3D, x: number, y: number, z: number, turn = 0, spot?: SpotId | 'cat') => {
    g.position.set(x, y, z);
    g.rotation.y = turn;
    if (spot) g.userData.spot = spot;
    scene.add(g);
    return g;
  };
  put(M.rug(), 0.55, 0.025, 0.95);
  put(M.desk(), WIN.x, 0, -3.1);
  put(M.stool(), 0.2, 0, -1.75);
  const laptop = M.laptop();
  put(laptop.group, 0.15, 1.585, -2.95, 0.12, 'tasks');
  const lamp = M.lamp();
  put(lamp.group, -0.75, 1.585, -3.15);
  put(M.shelf(), -2.75, 4.05, -3.75);
  const clock = M.wallClock();
  put(clock.group, 3.95, 4.75, -3.95);
  const cat = M.cat();
  put(cat.group, -1.2, 0.05, 2.35, 0.25, 'cat');

  // Pieces that depend on your records are built from them, and again when they change.
  const live = new Map<string, { group: Group; key: string }>();
  let steam: Vector3[] = [];
  const replace = (
    name: string,
    key: string,
    make: () => Group,
    at: [number, number, number],
    turn: number,
    spot: SpotId,
  ) => {
    const old = live.get(name);
    if (old?.key === key) return;
    if (old) {
      scene.remove(old.group);
      release(old.group);
    }
    const group = make();
    put(group, ...at, turn, spot);
    live.set(name, { group, key });
    renderer.shadowMap.needsUpdate = true;
  };
  const setShape = (s: RoomShape) => {
    const top: [number, number, number] = [0, 1.585, 0];
    replace('bed', String(s.bedMade), () => M.bed(s.bedMade), [-3.45, 0, -1.75], 0, 'sleep');
    replace(
      'papers',
      String(s.papers),
      () => M.papers(s.papers),
      [1.05, top[1], -2.85],
      0.2,
      'tasks',
    );
    replace('jar', s.coins.toFixed(2), () => M.jar(s.coins), [2.05, top[1], -3], 0, 'money');
    replace(
      'fridge',
      JSON.stringify(s.notes),
      () => M.fridge(s.notes),
      [4.05, 0, -3.15],
      0,
      'bills',
    );
    replace('plant', String(s.leaves), () => M.plant(s.leaves), [-4.05, 0, 2.95], 0.6, 'habits');
    replace('basket', String(s.clothes), () => M.basket(s.clothes), [4.05, 0, 0.35], 0, 'chores');
    replace(
      'table',
      String(s.dishes),
      () => {
        const t = M.table(s.dishes);
        steam = t.steam;
        return t.group;
      },
      [0.85, 0.04, 0.75],
      0.4,
      'meals',
    );
    replace(
      'calendar',
      JSON.stringify(s.calendar),
      () => M.wallCalendar(s.calendar),
      [-4.93, 3.15, 1.55],
      Math.PI / 2,
      'calendar',
    );
    wake();
  };

  // ── Light ──────────────────────────────────────────────────────────────
  const fill = new HemisphereLight('#fff', '#7a4a38', 1);
  scene.add(fill);
  const sun = new DirectionalLight('#fff', 3);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(o.touch ? 1024 : 2048);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 2, far: 46 });
  scene.add(sun, sun.target);
  const lampLight = new PointLight('#ffcf7a', 0, 8, 1.7);
  lampLight.position.set(-0.4, 2.35, -3);
  const warm = new PointLight('#ffb070', 0, 13, 1.5);
  warm.position.set(-0.6, 4.4, 1.2);
  const cool = new PointLight('#5bd7ff', 0, 5, 1.8);
  cool.position.set(0.2, 2.1, -2.4);
  scene.add(lampLight, warm, cool);

  // Bulbs along the top of both walls.
  const bulbs = new InstancedMesh(
    new SphereGeometry(0.055, 10, 8),
    new MeshBasicMaterial({ color: '#fff', toneMapped: false }),
    40,
  );
  {
    const m = new Matrix4();
    for (let i = 0; i < 40; i++) {
      const onBack = i < 22;
      const t = onBack ? i / 21 : (i - 22) / 17;
      const swag = Math.sin(((t * (onBack ? 4 : 3)) % 1) * Math.PI) * 0.3;
      if (onBack) m.setPosition(-4.9 + t * 9.8, 5.45 - swag, -3.9);
      else m.setPosition(-4.9, 5.45 - swag, -3.6 + t * 7.4);
      bulbs.setMatrixAt(i, m);
    }
  }
  scene.add(bulbs);

  const soft = M.drawn(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgb(255 255 255 / 0.9)');
    g.addColorStop(0.35, 'rgb(255 255 255 / 0.28)');
    g.addColorStop(1, 'rgb(255 255 255 / 0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });
  const halo = (color: string, size: number, at: [number, number, number]) => {
    const s = new Sprite(
      new SpriteMaterial({ map: soft, color, blending: AdditiveBlending, depthWrite: false }),
    );
    s.scale.setScalar(size);
    s.position.set(...at);
    s.renderOrder = 5;
    scene.add(s);
    return s;
  };
  const lampHalo = halo('#ffc869', 2.6, [-0.42, 2.48, -3]);
  let star: ReturnType<typeof M.parol> | null = null;
  let starLight: PointLight | null = null;
  let starHalo: Sprite | null = null;
  if (o.parol) {
    star = M.parol();
    put(star.group, 2.95, 4.35, -3.55, 0.12);
    star.group.scale.setScalar(0.92);
    starLight = new PointLight('#ff8aa8', 0, 6, 1.8);
    starLight.position.set(2.95, 4.2, -2.9);
    scene.add(starLight);
    starHalo = halo('#ff7f9e', 3.2, [2.95, 4.35, -3.3]);
    clock.group.position.set(-4.95, 4.6, -1.4);
    clock.group.rotation.y = Math.PI / 2;
  }

  // Afternoon light through the window, as the dusty beam you see in a real room.
  const beamGeometry = new BufferGeometry();
  beamGeometry.setAttribute('position', new BufferAttribute(new Float32Array(8 * 3), 3));
  beamGeometry.setAttribute(
    'color',
    new BufferAttribute(
      new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, ...Array<number>(12).fill(0)]),
      3,
    ),
  );
  beamGeometry.setIndex([0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
  const beamMaterial = new MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
  });
  const beam = new Mesh(beamGeometry, beamMaterial);
  beam.frustumCulled = false;
  beam.renderOrder = 4;
  scene.add(beam);

  const steamSprites = [0, 1, 2, 3, 4, 5].map(() => halo('#ffffff', 0.5, [0, -20, 0]));

  let minutes = 720;
  const paint = new Color();
  const css = (c: readonly number[]) => `rgb(${c.map((v) => Math.round(v * 255)).join(' ')})`;
  const setTime = (next: number) => {
    minutes = next;
    const l = roomLight(minutes);
    const c = skyCanvas.getContext('2d')!;
    const g = c.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, css(l.skyTop));
    // The window looks down over the city: its slice of sky is a narrow band here.
    g.addColorStop(0.36, css(l.skyTop));
    g.addColorStop(0.6, css(l.skyLow));
    c.fillStyle = g;
    c.fillRect(0, 0, 4, 128);
    skyArt.needsUpdate = true;
    const set = (target: Color, v: readonly number[]) =>
      target.setRGB(v[0]!, v[1]!, v[2]!, SRGBColorSpace);
    set(cityLayers[0]!.wall.color, l.far);
    set(cityLayers[1]!.wall.color, l.near);
    for (const layer of cityLayers) layer.lit.opacity = Math.max(0, l.lamps * 1.2 - 0.2);
    set(fill.color, l.fill);
    fill.intensity = l.fillPower;
    scene.environmentIntensity = 0.02 + l.fillPower * 0.3;
    set(sun.color, l.sun);
    sun.intensity = l.sunPower;
    sun.position.set(...l.toward).multiplyScalar(22);
    // The sun crosses the window from upper right to the skyline as it sets; at night, the moon.
    const west = MathUtils.clamp((minutes / 60 - 15) / 3.4, 0, 1);
    orb.visible = !l.daylight || west > 0;
    if (l.daylight) orb.position.set(-20.6 - west * 1.6, -4.4 - west * 4.4, -31);
    else orb.position.set(-20.4, -5.4, -31);
    orb.scale.setScalar(l.daylight ? 0.95 : 0.6);
    orbMaterial.color.set(l.daylight ? '#fff1b8' : '#eef3ff');
    rim.opacity = 0.55 + l.lamps * 0.4;

    const beaming =
      MathUtils.smoothstep(minutes, 900, 990) * (1 - MathUtils.smoothstep(minutes, 1070, 1105));
    beamMaterial.opacity = beaming * 0.1;
    set(beamMaterial.color, l.sun);
    if (beaming > 0) {
      const p = beamGeometry.getAttribute('position') as BufferAttribute;
      const reach = Math.min(8.5, (WIN.y + 1) / Math.max(0.12, l.toward[1]));
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].forEach(([sx, sy], i) => {
        const x = WIN.x + (sx! * WIN.w) / 2;
        const y = WIN.y + (sy! * WIN.h) / 2;
        p.setXYZ(i, x, y, -4);
        p.setXYZ(i + 4, x - l.toward[0] * reach, y - l.toward[1] * reach, -4 - l.toward[2] * reach);
      });
      p.needsUpdate = true;
    }

    lampLight.intensity = l.lamps * 14;
    warm.intensity = l.lamps * 11;
    cool.intensity = l.lamps * 3.4;
    lamp.bulb.emissiveIntensity = 0.1 + l.lamps * 3;
    lampHalo.material.opacity = l.lamps * 0.75;
    laptop.screen.color.setScalar(0.8 + l.lamps * 0.5);
    capiz.emissiveIntensity = 0.1 + l.lamps * 0.22;
    lamps = l.lamps;
    dress(performance.now());

    const turn = (minutes / 60) * (Math.PI / 6);
    clock.hour.rotation.z = -turn;
    clock.minute.rotation.z = -((minutes % 60) / 60) * Math.PI * 2;
    renderer.shadowMap.needsUpdate = true;
    wake();
  };
  let lamps = 0;
  const BULBS = ['#ffd27a', '#ff8f7a', '#7fe3ff', '#ffe9a8'].map((h) => new Color(h));
  /** The small lights: they breathe a little when the room may move. */
  const dress = (now: number) => {
    const t = o.still ? 0 : now / 1000;
    for (let i = 0; i < 40; i++) {
      const level = 0.16 + lamps * (0.95 + 0.4 * Math.sin(t * 1.4 + i * 1.9));
      bulbs.setColorAt(i, paint.copy(BULBS[i % 4]!).multiplyScalar(level));
    }
    bulbs.instanceColor!.needsUpdate = true;
    if (star) {
      star.glow.forEach((m, i) => {
        const chase = 0.55 + 0.45 * Math.sin(t * 2.2 - i * 1.25);
        m.emissiveIntensity = 0.25 + lamps * (0.2 + chase * 0.55);
      });
      starLight!.intensity = lamps * 3;
      starHalo!.material.opacity = 0.04 + lamps * 0.24;
    }
  };

  // ── Camera ─────────────────────────────────────────────────────────────
  const camera = new PerspectiveCamera(30, 1, 0.1, 90);
  let width = 1;
  let height = 1;
  let distance = 20;
  let shift = 0;
  const view = { turn: 0.66, lift: 0.5, dist: 34, look: HOME_LOOK.clone().setY(3) };
  const want = { turn: 0.72, lift: 0.46, dist: 20, look: HOME_LOOK.clone() };
  const nudge = { turn: 0, lift: 0 };
  let focused: SpotId | null = null;
  const HOME = { turn: 0.72, lift: 0.46 };
  const aim = () => {
    if (focused) {
      const p = PLACES[focused];
      const [x, y, z] = p.from;
      want.turn = Math.atan2(x, z);
      want.lift = Math.atan2(y, Math.hypot(x, z));
      const wide = width > 700;
      want.dist = wide ? 8.2 : 9;
      want.look.set(...p.at);
      // Leave room for the card: beside it on a computer, under it on a phone.
      if (wide) {
        want.look.x += Math.cos(want.turn) * 1.15;
        want.look.z -= Math.sin(want.turn) * 1.15;
      } else want.look.y -= 1.45;
    } else {
      want.turn = HOME.turn + nudge.turn;
      want.lift = HOME.lift + nudge.lift;
      want.dist = distance;
      want.look.copy(HOME_LOOK);
    }
  };
  const resize = () => {
    width = Math.max(1, o.host.clientWidth);
    height = Math.max(1, o.host.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // The whole room always fits: narrow screens stand further back.
    // Beside the words there is less width to stand in.
    distance = Math.max(19.6, (window.innerWidth >= 1024 ? 34.5 : 27.5) / camera.aspect);
    camera.updateProjectionMatrix();
    aim();
    if (o.still) settle();
    wake();
  };
  let quality = o.touch ? 1.5 : 1.75;
  const settle = () => {
    Object.assign(view, { turn: want.turn, lift: want.lift, dist: want.dist });
    view.look.copy(want.look);
  };

  const v = new Vector3();
  const pins = () => {
    for (const id of Object.keys(PLACES) as SpotId[]) {
      const el = o.pin(id);
      if (!el) continue;
      v.set(...PLACES[id].pin).project(camera);
      el.style.transform = `translate3d(${(((v.x + 1) / 2) * width).toFixed(1)}px, ${(((1 - v.y) / 2) * height).toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  };

  // ── The loop ───────────────────────────────────────────────────────────
  let running = true;
  let frame = 0;
  let last = 0;
  let slow = 0;
  let petted = -1e9;
  const ENTER = 1500;
  let born = -1;
  const entering = scene.children.filter((c) => c instanceof Group && c !== shell && c !== outside);
  const tick = (now: number) => {
    frame = 0;
    if (!running) return;
    const moving =
      Math.abs(want.turn - view.turn) + Math.abs(want.lift - view.lift) > 0.0015 ||
      Math.abs(want.dist - view.dist) > 0.01 ||
      want.look.distanceToSquared(view.look) > 0.0001;
    if (born < 0) born = now;
    const age = now - born;
    if (!moving && age > ENTER + 200 && now - last < 32) {
      frame = requestAnimationFrame(tick);
      return;
    }
    const dt = Math.min(0.06, (now - last) / 1000 || 0.016);
    // A struggling device gets a softer picture, never a stuttering one.
    if (last > 0 && moving) {
      slow = now - last > 42 ? slow + 1 : Math.max(0, slow - 0.5);
      if (slow > 14 && quality > 0.8) {
        quality = Math.max(0.75, quality - 0.35);
        slow = 0;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality));
        renderer.setSize(width, height, false);
      }
    }
    last = now;
    const ease = 1 - Math.exp(-dt * (age < ENTER ? 2.6 : 4.4));
    view.turn += (want.turn - view.turn) * ease;
    view.lift += (want.lift - view.lift) * ease;
    view.dist += (want.dist - view.dist) * ease;
    view.look.lerp(want.look, ease);
    const t = now / 1000;
    if (!o.still) {
      if (age < ENTER) {
        entering.forEach((g, i) => {
          const k = MathUtils.clamp((age - 120 - i * 45) / 620, 0, 1);
          // Lands a touch past its size, then settles.
          const s = k >= 1 ? 1 : Math.max(0.001, 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2);
          g.scale.setScalar(g === star?.group ? s * 0.92 : s);
        });
        renderer.shadowMap.needsUpdate = true;
      } else if (entering.length > 0) {
        entering.forEach((g) => g.scale.setScalar(g === star?.group ? 0.92 : 1));
        entering.length = 0;
        renderer.shadowMap.needsUpdate = true;
      }
      const breath = Math.sin(t * 1.7);
      cat.body.scale.set(1 + breath * 0.008, 1 + breath * 0.028, 1 + breath * 0.012);
      const happy = MathUtils.clamp(1 - (now - petted) / 2600, 0, 1);
      cat.tail.rotation.y = Math.sin(t * 0.8) * 0.05 + Math.sin(t * 9) * 0.16 * happy;
      cat.head.position.y = 0.27 + happy * 0.09;
      cat.head.rotation.z = 0.12 + Math.sin(t * 5) * 0.13 * happy;
      if (star) star.group.rotation.z = Math.sin(t * 0.9) * 0.04;
      steamSprites.forEach((s, i) => {
        const from = steam[i % Math.max(1, steam.length)];
        if (!from) {
          s.position.y = -20;
          return;
        }
        const k = (t * 0.28 + i / 6) % 1;
        s.position.set(0.85 + from.x + Math.sin(k * 6 + i) * 0.08, 0.95 + k * 0.9, 0.75 + from.z);
        s.scale.setScalar(0.22 + k * 0.42);
        s.material.opacity = Math.sin(k * Math.PI) * 0.2;
      });
      dress(now);
    }
    const bob = o.still ? 0 : Math.sin(t * 0.6) * 0.05;
    const flat = Math.cos(view.lift) * view.dist;
    camera.position.set(
      view.look.x + Math.sin(view.turn) * flat,
      view.look.y + Math.sin(view.lift) * view.dist + bob,
      view.look.z + Math.cos(view.turn) * flat,
    );
    camera.lookAt(view.look.x, view.look.y + bob, view.look.z);
    camera.updateMatrixWorld();
    // On a wide screen the room stands to the right of the words, and moves back for a close look.
    const beside = window.innerWidth >= 1024 && !focused ? 0.115 : 0;
    shift += (beside - shift) * (o.still ? 1 : ease);
    camera.setViewOffset(width, height, -shift * width, height * 0.012, width, height);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    pins();
    if (!o.still || moving) frame = requestAnimationFrame(tick);
  };
  const wake = () => {
    if (running && frame === 0) frame = requestAnimationFrame(tick);
  };

  // ── Hands ──────────────────────────────────────────────────────────────
  const ray = new Raycaster();
  const spotAt = (e: PointerEvent): SpotId | 'cat' | null => {
    const box = o.canvas.getBoundingClientRect();
    ray.setFromCamera(
      new Vector2(
        ((e.clientX - box.left) / box.width) * 2 - 1,
        1 - ((e.clientY - box.top) / box.height) * 2,
      ),
      camera,
    );
    const hits = ray.intersectObjects(
      scene.children.filter((c) => c instanceof Group && c !== outside),
      true,
    );
    let hit: Object3D | null = hits[0]?.object ?? null;
    while (hit && !hit.userData.spot) hit = hit.parent;
    return (hit?.userData.spot as SpotId | 'cat' | undefined) ?? null;
  };
  let down: { x: number; y: number; turn: number; lift: number; moved: boolean } | null = null;
  const onDown = (e: PointerEvent) => {
    down = { x: e.clientX, y: e.clientY, turn: nudge.turn, lift: nudge.lift, moved: false };
  };
  const onMove = (e: PointerEvent) => {
    if (down) {
      const dx = e.clientX - down.x;
      const dy = e.clientY - down.y;
      if (!down.moved && Math.hypot(dx, dy) > 6) {
        down.moved = true;
        o.canvas.setPointerCapture(e.pointerId);
      }
      if (down.moved && !focused) {
        nudge.turn = MathUtils.clamp(down.turn - dx * 0.0042, -0.62, 0.62);
        // A finger moving up or down scrolls the page instead.
        if (e.pointerType === 'mouse')
          nudge.lift = MathUtils.clamp(down.lift + dy * 0.003, -0.3, 0.5);
        aim();
        if (o.still) settle();
        wake();
      }
    } else if (e.pointerType === 'mouse' && !focused) {
      o.canvas.style.cursor = spotAt(e) ? 'pointer' : 'grab';
    }
  };
  const onUp = (e: PointerEvent) => {
    const tap = down && !down.moved;
    down = null;
    if (!tap) return;
    const hit = spotAt(e);
    if (hit === 'cat') {
      petted = performance.now();
      wake();
    }
    o.onPick(hit);
  };
  const onCancel = () => {
    down = null;
  };
  o.canvas.addEventListener('pointerdown', onDown);
  o.canvas.addEventListener('pointermove', onMove);
  o.canvas.addEventListener('pointerup', onUp);
  o.canvas.addEventListener('pointercancel', onCancel);

  const release = (root: Object3D) => {
    root.traverse((c) => {
      if (!(c instanceof Mesh)) return;
      (c.geometry as BufferGeometry).dispose();
      // Shared colours stay; drawings belong to one piece and go with it.
      for (const m of Array.isArray(c.material) ? c.material : [c.material]) {
        const map = (m as MeshStandardMaterial).map;
        if (map) {
          map.dispose();
          (m as Material).dispose();
        }
      }
    });
  };

  const observer = new ResizeObserver(resize);
  observer.observe(o.host);
  resize();
  if (o.still) settle();

  return {
    setShape: (s) => {
      const before = new Set(scene.children);
      setShape(s);
      if (born < 0 || entering.length > 0)
        for (const c of scene.children) if (!before.has(c) && c instanceof Group) entering.push(c);
    },
    setTime,
    focus: (id) => {
      focused = id;
      aim();
      if (o.still) settle();
      wake();
    },
    setRunning: (on) => {
      running = on;
      last = 0;
      if (on) wake();
    },
    dispose: () => {
      running = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      o.canvas.removeEventListener('pointerdown', onDown);
      o.canvas.removeEventListener('pointermove', onMove);
      o.canvas.removeEventListener('pointerup', onUp);
      o.canvas.removeEventListener('pointercancel', onCancel);
      release(scene);
      env.dispose();
      M.forgetMaterials();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
