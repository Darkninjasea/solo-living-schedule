/**
 * The furniture. Every piece is made here from simple shapes (nothing is downloaded), standing on
 * y = 0 with its own origin. Sizes are in the room's units: the floor is 10 by 8.
 */
import {
  BoxGeometry,
  type BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { RoomShape } from './room-state';

export const C = {
  wood: '#8a4a30',
  woodLight: '#c07a4c',
  woodDark: '#5a2b1e',
  coral: '#ff7a59',
  mango: '#ffb81c',
  pink: '#ec3f77',
  cobalt: '#2f55dc',
  white: '#f7f4ee',
  leaf: '#2fa36b',
  leafDark: '#1c7a50',
  ink: '#10302c',
} as const;

const cache = new Map<string, MeshStandardMaterial>();
/** One material per look, shared by every piece that has it. */
export function mat(color: string, rough = 0.75, metal = 0): MeshStandardMaterial {
  const id = `${color}/${rough}/${metal}`;
  let m = cache.get(id);
  if (!m) {
    m = new MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    cache.set(id, m);
  }
  return m;
}
export const forgetMaterials = () => cache.clear();

type At = [number, number, number];
export function add(
  to: Object3D,
  geometry: BufferGeometry,
  material: Material | Material[],
  at: At = [0, 0, 0],
  turn: At = [0, 0, 0],
): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(...at);
  mesh.rotation.set(...turn);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  to.add(mesh);
  return mesh;
}
const box = (w: number, h: number, d: number, r = 0.06) =>
  new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01));

/** A small drawing used as a surface. */
export function drawn(
  w: number,
  h: number,
  paint: (c: CanvasRenderingContext2D) => void,
): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  paint(canvas.getContext('2d')!);
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const FONT = '"Sora Variable", Sora, system-ui, sans-serif';

/** The same "random" every time, so the room never rearranges itself. */
export function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

export function floorTexture(): Texture {
  const r = seeded(7);
  const t = drawn(1024, 1024, (c) => {
    const tones = ['#b56b45', '#a95f3c', '#bd754e', '#a3593a', '#b8704a'];
    for (let row = 0; row < 8; row++) {
      let x = -r() * 300;
      while (x < 1024) {
        const w = 260 + r() * 220;
        c.fillStyle = tones[Math.floor(r() * tones.length)]!;
        c.fillRect(x, row * 128, w, 128);
        c.strokeStyle = 'rgb(70 28 14 / 0.16)';
        c.lineWidth = 2;
        for (let i = 0; i < 5; i++) {
          const y = row * 128 + 14 + r() * 100;
          c.beginPath();
          c.moveTo(x, y);
          c.bezierCurveTo(x + w / 3, y + r() * 16 - 8, x + w / 1.5, y + r() * 16 - 8, x + w, y);
          c.stroke();
        }
        c.fillStyle = 'rgb(56 20 10 / 0.7)';
        c.fillRect(x + w - 3, row * 128, 3, 128);
        x += w;
      }
      c.fillStyle = 'rgb(56 20 10 / 0.7)';
      c.fillRect(0, row * 128, 1024, 3);
    }
  });
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

export function bed(made: boolean): Group {
  const g = new Group();
  add(g, box(2.7, 0.4, 4.3, 0.1), mat(C.wood), [0, 0.42, 0]);
  for (const x of [-1.15, 1.15])
    add(g, new CylinderGeometry(0.09, 0.07, 0.3, 12), mat(C.woodDark), [x, 0.12, 1.95]);
  add(g, box(2.7, 1.75, 0.2, 0.18), mat(C.wood), [0, 1, -2.1]);
  for (const x of [-0.85, 0, 0.85])
    add(g, box(0.62, 1.05, 0.08, 0.04), mat(C.woodLight), [x, 1.2, -1.98]);
  add(g, box(2.5, 0.42, 4.05, 0.17), mat(C.white, 0.95), [0, 0.8, 0.03]);
  add(g, box(1.7, 0.36, 0.85, 0.18), mat('#ffd3e0', 0.95), [0, 1.14, -1.42], [0.16, 0, 0]);
  // The blanket carries a banig weave.
  const weave = drawn(512, 512, (c) => {
    c.fillStyle = '#2a4fd0';
    c.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const [cx, cy] = [x * 128 + 64, y * 128 + 64];
        for (const [size, color] of [
          [54, '#a9beff'],
          [40, '#2a4fd0'],
          [24, (x + y) % 2 ? '#ffb81c' : '#ec3f77'],
        ] as const) {
          c.fillStyle = color;
          c.beginPath();
          c.moveTo(cx, cy - size);
          c.lineTo(cx + size, cy);
          c.lineTo(cx, cy + size);
          c.lineTo(cx - size, cy);
          c.fill();
        }
      }
  });
  const cloth = new MeshStandardMaterial({ map: weave, roughness: 0.95 });
  const length = made ? 2.75 : 2.2;
  add(g, box(2.72, 0.42, length, 0.17), cloth, [0, 0.9, 2.12 - length / 2]);
  add(g, box(2.74, 0.12, 0.5, 0.06), mat(C.white, 0.95), [0, 1.08, 2.05 - length]);
  if (!made) add(g, box(1.6, 0.34, 0.7, 0.17), cloth, [0.3, 1.18, -0.05], [0.1, 0.5, 0.1]);
  return g;
}

export function desk(): Group {
  const g = new Group();
  add(g, box(3.7, 0.13, 1.35, 0.05), mat(C.woodLight, 0.6), [0, 1.52, 0]);
  for (const x of [-1.65, 1.65])
    for (const z of [-0.5, 0.5])
      add(
        g,
        new CylinderGeometry(0.07, 0.045, 1.46, 10),
        mat(C.woodDark),
        [x, 0.73, z],
        [0, 0, x > 0 ? 0.06 : -0.06],
      );
  add(g, box(1.1, 0.4, 1.1, 0.04), mat(C.wood), [1, 1.26, 0]);
  add(g, new SphereGeometry(0.05, 12, 8), mat(C.mango, 0.35, 0.4), [1, 1.26, 0.58]);
  return g;
}

export function laptop(): { group: Group; screen: MeshBasicMaterial } {
  const g = new Group();
  add(g, box(0.95, 0.04, 0.62, 0.02), mat('#aab6c8', 0.35, 0.6), [0, 0.02, 0]);
  add(g, box(0.95, 0.6, 0.03, 0.02), mat('#8b98ad', 0.35, 0.6), [0, 0.31, -0.36], [-0.22, 0, 0]);
  const picture = drawn(256, 160, (c) => {
    c.fillStyle = '#071428';
    c.fillRect(0, 0, 256, 160);
    c.fillStyle = '#00e5ff';
    c.fillRect(18, 20, 90, 12);
    c.fillStyle = '#5aa2ff';
    [60, 90, 40, 74, 104].forEach((h, i) => c.fillRect(140 + i * 20, 140 - h, 12, h));
    c.fillStyle = '#4b678c';
    for (let i = 0; i < 4; i++) c.fillRect(18, 52 + i * 22, 90 - i * 12, 8);
  });
  const screen = new MeshBasicMaterial({ map: picture });
  const face = add(g, new PlaneGeometry(0.88, 0.53), screen, [0, 0.315, -0.34], [-0.22, 0, 0]);
  face.castShadow = false;
  return { group: g, screen };
}

export function lamp(): { group: Group; bulb: MeshStandardMaterial; head: Vector3 } {
  const g = new Group();
  add(g, new CylinderGeometry(0.2, 0.23, 0.06, 24), mat(C.ink, 0.4), [0, 0.03, 0]);
  add(
    g,
    new CylinderGeometry(0.03, 0.03, 0.75, 8),
    mat(C.ink, 0.4),
    [-0.08, 0.38, 0],
    [0, 0, 0.22],
  );
  add(g, new CylinderGeometry(0.03, 0.03, 0.55, 8), mat(C.ink, 0.4), [0.03, 0.88, 0], [0, 0, -0.9]);
  const shade = new ConeGeometry(0.27, 0.36, 28, 1, true);
  const cloth = new MeshStandardMaterial({ color: C.mango, roughness: 0.6, side: DoubleSide });
  add(g, shade, cloth, [0.3, 0.98, 0], [0, 0, 0.35]);
  const bulb = new MeshStandardMaterial({ color: '#fff6da', emissive: '#ffdf8a' });
  add(g, new SphereGeometry(0.1, 16, 12), bulb, [0.33, 0.9, 0]).castShadow = false;
  return { group: g, bulb, head: new Vector3(0.34, 0.82, 0) };
}

export function papers(count: number): Group {
  const g = new Group();
  const colors = ['#fff8e6', '#ffe28a', '#bfe9ff', '#ffc9da', '#cdf5d8'];
  const r = seeded(11);
  for (let i = 0; i < count; i++)
    add(
      g,
      box(0.5, 0.018, 0.62, 0.008),
      mat(colors[i % 5]!, 0.95),
      [r() * 0.12, 0.012 + i * 0.022, r() * 0.08],
      [0, r() * 0.7 - 0.35, 0],
    );
  add(
    g,
    new CylinderGeometry(0.022, 0.022, 0.5, 8),
    mat(C.pink, 0.4),
    [0.1, 0.04 + count * 0.022, 0],
    [Math.PI / 2, 0, 0.6],
  );
  return g;
}

/** A glass jar with real coins in it: the more of the month is left, the more there are. */
export function jar(fill: number): Group {
  const g = new Group();
  const profile = [
    [0, 0],
    [0.34, 0],
    [0.4, 0.06],
    [0.41, 0.72],
    [0.33, 0.88],
    [0.3, 0.94],
    [0.31, 0.98],
  ].map(([x, y]) => new Vector2(x, y));
  const total = fill <= 0 ? 0 : Math.max(4, Math.round(fill * 120));
  const coins = new InstancedMesh(
    new CylinderGeometry(0.1, 0.1, 0.026, 18),
    mat('#ffc53d', 0.28, 0.75),
    Math.max(1, total),
  );
  coins.count = total;
  coins.castShadow = true;
  const r = seeded(5);
  const m = new Matrix4();
  const one = new Vector3(1, 1, 1);
  for (let i = 0; i < total; i++) {
    const a = i * 2.39996;
    const d = Math.sqrt(((i % 9) + 0.4) / 9) * 0.27;
    const tilt = new Quaternion().setFromAxisAngle(
      new Vector3(Math.cos(a * 1.7), 0, Math.sin(a * 1.7)),
      r() * 0.75 - 0.35,
    );
    m.compose(
      new Vector3(Math.cos(a) * d, 0.05 + Math.floor(i / 9) * 0.056 + r() * 0.02, Math.sin(a) * d),
      tilt,
      one,
    );
    coins.setMatrixAt(i, m);
  }
  g.add(coins);
  const glass = new MeshStandardMaterial({
    color: '#d8f6ff',
    transparent: true,
    opacity: 0.24,
    roughness: 0.05,
    metalness: 0.1,
    envMapIntensity: 2.2,
    side: DoubleSide,
    depthWrite: false,
  });
  const body = add(g, new LatheGeometry(profile, 40), glass);
  body.castShadow = false;
  body.renderOrder = 3;
  add(g, new CylinderGeometry(0.35, 0.35, 0.15, 32), mat(C.cobalt, 0.4), [0, 1.03, 0]);
  return g;
}

export function fridge(notes: RoomShape['notes']): Group {
  const g = new Group();
  add(g, box(1.7, 3.7, 1.5, 0.2), mat(C.coral, 0.38), [0, 1.95, 0]);
  for (const x of [-0.6, 0.6])
    add(g, new CylinderGeometry(0.09, 0.09, 0.16, 12), mat(C.ink), [x, 0.08, 0.5]);
  add(g, box(1.62, 0.03, 0.05, 0.01), mat('#a83c22'), [0, 2.68, 0.74]);
  for (const [y, h] of [
    [2.2, 0.62],
    [3.1, 0.4],
  ] as const)
    add(g, new CapsuleGeometry(0.045, h, 4, 10), mat('#f4f7fb', 0.25, 0.7), [-0.66, y, 0.81]);
  notes.forEach((n, i) => {
    const face = drawn(256, 256, (c) => {
      c.fillStyle = n.late ? '#ffd9d2' : '#fffdf6';
      c.fillRect(0, 0, 256, 256);
      c.fillStyle = C.ink;
      c.font = `600 38px ${FONT}`;
      const name = n.name.length > 11 ? `${n.name.slice(0, 10)}…` : n.name;
      c.fillText(name, 20, 92);
      c.fillStyle = n.late ? '#c22a1c' : '#c22458';
      c.font = `700 50px ${FONT}`;
      c.fillText(n.amount, 20, 160);
      c.fillStyle = 'rgb(16 48 44 / 0.35)';
      c.fillRect(20, 196, 150, 9);
    });
    const [x, y] = [
      [0.1, 1.95],
      [0.42, 1.28],
      [-0.26, 1.15],
    ][i] as [number, number];
    const turn = [0.06, -0.09, 0.1][i]!;
    add(
      g,
      new PlaneGeometry(0.66, 0.66),
      new MeshStandardMaterial({ map: face, roughness: 0.9 }),
      [x, y, 0.765],
      [0, 0, turn],
    ).castShadow = false;
    add(
      g,
      new CylinderGeometry(0.06, 0.06, 0.04, 16),
      mat([C.pink, C.cobalt, C.mango][i]!, 0.4),
      [x, y + 0.27, 0.79],
      [Math.PI / 2, 0, 0],
    );
  });
  add(g, new SphereGeometry(0.09, 16, 12), mat(C.mango, 0.4), [0.3, 3.15, 0.76]);
  add(g, box(0.17, 0.17, 0.05, 0.02), mat(C.cobalt, 0.4), [0.55, 3.05, 0.76], [0, 0, 0.5]);
  // On top, a small basket of mangoes.
  add(g, new CylinderGeometry(0.38, 0.3, 0.2, 20), mat('#c88f48', 0.9), [0.2, 3.9, 0]);
  for (const [x, z] of [
    [0.05, 0.05],
    [0.32, -0.08],
    [0.24, 0.14],
  ] as const) {
    const fruit = add(g, new SphereGeometry(0.15, 16, 12), mat('#ffb32e', 0.5), [x, 4.04, z]);
    fruit.scale.set(1.25, 0.95, 0.95);
  }
  return g;
}

function leaf(length: number, width: number): BufferGeometry {
  const s = new Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(width, length * 0.25, width * 0.9, length * 0.75, 0, length);
  s.bezierCurveTo(-width * 0.9, length * 0.75, -width, length * 0.25, 0, 0);
  const geo = new ExtrudeGeometry(s, { depth: 0.015, bevelEnabled: false, curveSegments: 10 });
  // Bend it over its length, as a real leaf hangs.
  const p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / length;
    p.setZ(i, p.getZ(i) + t * t * length * 0.42 - Math.abs(p.getX(i)) * 0.35);
  }
  geo.computeVertexNormals();
  return geo;
}

export function plant(leaves: number): Group {
  const g = new Group();
  add(g, new CylinderGeometry(0.5, 0.36, 0.72, 28), mat(C.mango, 0.6), [0, 0.36, 0]);
  add(
    g,
    new TorusGeometry(0.49, 0.06, 10, 32),
    mat('#ffd05c', 0.6),
    [0, 0.72, 0],
    [Math.PI / 2, 0, 0],
  );
  add(g, new CylinderGeometry(0.45, 0.45, 0.04, 24), mat('#4a2a1c', 1), [0, 0.7, 0]);
  const blade = leaf(1.15, 0.3);
  const greens = [C.leaf, C.leafDark, '#45bd80'].map(
    (color) => new MeshStandardMaterial({ color, roughness: 0.6, side: DoubleSide }),
  );
  const r = seeded(3);
  for (let i = 0; i < leaves; i++) {
    const holder = new Group();
    const young = i / Math.max(1, leaves - 1);
    holder.rotation.set(0, i * 2.39996, 0);
    const lean = 1.02 - young * 0.75 + r() * 0.12;
    const size = 0.8 + r() * 0.35 + young * 0.25;
    const stem = 0.35 + young * 0.55;
    const arm = new Group();
    arm.rotation.x = lean;
    add(arm, new CylinderGeometry(0.02, 0.028, stem, 6), mat(C.leafDark), [0, stem / 2, 0]);
    const l = add(arm, blade, greens[i % 3]!, [0, stem - 0.04, 0]);
    l.scale.setScalar(size);
    holder.position.y = 0.7;
    holder.add(arm);
    g.add(holder);
  }
  return g;
}

export function basket(clothes: number): Group {
  const g = new Group();
  const weave = drawn(256, 128, (c) => {
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 16; x++) {
        c.fillStyle = (x + y) % 2 ? '#d9a35c' : '#bd8138';
        c.fillRect(x * 16, y * 16, 16, 16);
        c.fillStyle = 'rgb(90 52 14 / 0.35)';
        c.fillRect(x * 16, y * 16 + 13, 16, 3);
      }
  });
  weave.wrapS = weave.wrapT = RepeatWrapping;
  weave.repeat.set(3, 1.5);
  const side = new MeshStandardMaterial({ map: weave, roughness: 0.95, side: DoubleSide });
  add(g, new CylinderGeometry(0.66, 0.52, 1.05, 32, 1, true), side, [0, 0.53, 0]);
  add(g, new CylinderGeometry(0.5, 0.5, 0.04, 24), mat('#8d5c22'), [0, 0.03, 0]);
  add(
    g,
    new TorusGeometry(0.66, 0.055, 10, 36),
    mat('#e4b36e', 0.8),
    [0, 1.05, 0],
    [Math.PI / 2, 0, 0],
  );
  const colors = ['#ffffff', '#a9beff', '#ff9db8', '#ffe08a', '#9fe3c4'];
  for (let i = 0; i < clothes; i++) {
    const a = i * 2.2;
    const c = add(
      g,
      new SphereGeometry(0.34, 20, 14),
      mat(colors[i % 5]!, 1),
      [Math.cos(a) * 0.27, 0.86 + i * 0.09, Math.sin(a) * 0.27],
      [i, i * 2, 0],
    );
    c.scale.set(1.15, 0.62, 0.95);
  }
  return g;
}

export function table(dishes: number): { group: Group; steam: Vector3[] } {
  const g = new Group();
  add(g, new CylinderGeometry(1.05, 1.05, 0.11, 48), mat(C.woodLight, 0.5), [0, 0.68, 0]);
  add(g, new CylinderGeometry(0.98, 0.9, 0.06, 40), mat(C.wood), [0, 0.6, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.7;
    add(g, new CylinderGeometry(0.06, 0.045, 0.6, 10), mat(C.woodDark), [
      Math.cos(a) * 0.68,
      0.3,
      Math.sin(a) * 0.68,
    ]);
  }
  const steam: Vector3[] = [];
  const spots = [
    [0.05, 0.05],
    [-0.5, -0.3],
    [0.48, -0.38],
    [-0.3, 0.55],
  ] as const;
  const bowl = new LatheGeometry(
    [
      [0, 0],
      [0.14, 0],
      [0.27, 0.16],
      [0.28, 0.18],
      [0.25, 0.17],
      [0, 0.07],
    ].map(([x, y]) => new Vector2(x, y)),
    28,
  );
  const bowls = ['#f7f4ee', '#bfe3ff', '#ffd3df', '#ffe7a8'];
  const food = ['#fffaf0', '#b8542c', '#5fae52', '#e9a23a'];
  for (let i = 0; i < dishes; i++) {
    const [x, z] = spots[i]!;
    const plate = new MeshStandardMaterial({ color: bowls[i], roughness: 0.3, side: DoubleSide });
    add(g, bowl, plate, [x, 0.74, z]);
    const top = add(g, new SphereGeometry(0.22, 20, 12), mat(food[i]!, 0.9), [x, 0.85, z]);
    top.scale.y = 0.42;
    if (i < 2) steam.push(new Vector3(x, 1, z));
  }
  if (dishes === 0) {
    const cup = new CylinderGeometry(0.12, 0.09, 0.22, 20);
    add(g, cup, mat('#bfe3ff', 0.3), [0.25, 0.85, 0.2]);
  }
  return { group: g, steam };
}

export function stool(): Group {
  const g = new Group();
  add(g, new CylinderGeometry(0.42, 0.42, 0.14, 32), mat(C.pink, 0.85), [0, 0.92, 0]);
  add(g, new CylinderGeometry(0.4, 0.4, 0.05, 32), mat(C.wood), [0, 0.83, 0]);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = add(g, new CylinderGeometry(0.045, 0.035, 0.84, 10), mat(C.woodDark), [
      Math.cos(a) * 0.3,
      0.41,
      Math.sin(a) * 0.3,
    ]);
    leg.rotation.set(-Math.sin(a) * 0.16, 0, Math.cos(a) * 0.16);
  }
  return g;
}

export function rug(): Mesh {
  const art = drawn(1024, 1024, (c) => {
    c.translate(512, 512);
    const ring = (r: number, color: string) => {
      c.fillStyle = color;
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      c.fill();
    };
    ring(512, '#a81f55');
    ring(486, '#ffb81c');
    ring(462, '#e23a72');
    for (let i = 0; i < 24; i++) {
      c.save();
      c.rotate((i / 24) * Math.PI * 2);
      c.fillStyle = i % 2 ? '#fff4e2' : '#ffd05c';
      c.beginPath();
      c.moveTo(0, -440);
      c.lineTo(34, -388);
      c.lineTo(0, -336);
      c.lineTo(-34, -388);
      c.fill();
      c.restore();
    }
    ring(312, '#ffb81c');
    ring(296, '#c92b62');
    ring(200, '#fff4e2');
    ring(186, '#2f55dc');
  });
  const m = new Mesh(new CylinderGeometry(2.35, 2.35, 0.05, 72), [
    mat('#a81f55', 1),
    new MeshStandardMaterial({ map: art, roughness: 1 }),
    mat('#a81f55', 1),
  ]);
  m.receiveShadow = true;
  m.position.y = 0.025;
  return m;
}

/** An orange puspin asleep on its cushion. */
export function cat(): { group: Group; body: Group; tail: Object3D; head: Group } {
  const g = new Group();
  add(g, new CylinderGeometry(0.72, 0.78, 0.18, 36), mat('#5a6fe0', 0.95), [0, 0.09, 0]);
  const body = new Group();
  body.position.y = 0.18;
  const fur = mat('#ef9a45', 0.95);
  const pale = mat('#fff1dc', 0.95);
  const dark = mat('#c9702a', 0.95);
  const trunk = add(body, new SphereGeometry(0.46, 32, 22), fur, [0, 0.26, -0.03]);
  trunk.scale.set(1.18, 0.66, 0.92);
  for (const [x, turn] of [
    [-0.24, 0.35],
    [0, 0],
    [0.24, -0.35],
  ] as const) {
    const stripe = add(
      body,
      new TorusGeometry(0.33, 0.034, 8, 20, Math.PI * 0.72),
      dark,
      [x, 0.25, -0.05],
      [0, Math.PI / 2, 0],
    );
    stripe.rotation.x = -0.35;
    stripe.rotation.y = Math.PI / 2 + turn;
    stripe.scale.y = 0.93;
  }
  const head = new Group();
  head.position.set(0.4, 0.27, 0.3);
  head.rotation.set(0.15, 0.55, 0.12);
  const skull = add(head, new SphereGeometry(0.25, 28, 20), fur);
  skull.scale.set(1.06, 0.9, 0.95);
  const muzzle = add(head, new SphereGeometry(0.11, 16, 12), pale, [0, -0.05, 0.2]);
  muzzle.scale.set(1.25, 0.8, 0.7);
  add(head, new SphereGeometry(0.026, 10, 8), mat('#e4667c'), [0, -0.01, 0.285]);
  for (const s of [-1, 1]) {
    add(
      head,
      new ConeGeometry(0.1, 0.18, 4),
      fur,
      [s * 0.15, 0.22, 0],
      [0, Math.PI / 4, -s * 0.28],
    );
    // Eyes closed: two small smiles.
    add(
      head,
      new TorusGeometry(0.045, 0.011, 6, 12, Math.PI),
      mat('#4a2412'),
      [s * 0.1, 0.035, 0.222],
      [0.1, s * 0.35, Math.PI],
    );
  }
  body.add(head);
  const curve = new CatmullRomCurve3([
    new Vector3(-0.45, 0.14, -0.1),
    new Vector3(-0.56, 0.1, 0.2),
    new Vector3(-0.3, 0.09, 0.46),
    new Vector3(0.05, 0.1, 0.5),
  ]);
  const tail = new Group();
  add(tail, new TubeGeometry(curve, 24, 0.07, 10), fur);
  add(tail, new SphereGeometry(0.076, 12, 10), pale, [0.05, 0.1, 0.5]);
  body.add(tail);
  g.add(body);
  return { group: g, body, tail, head };
}

export function wallCalendar(words: RoomShape['calendar']): Group {
  const g = new Group();
  const face = drawn(384, 480, (c) => {
    c.fillStyle = '#fffdf8';
    c.fillRect(0, 0, 384, 480);
    c.fillStyle = '#ec3f77';
    c.fillRect(0, 0, 384, 104);
    c.textAlign = 'center';
    c.fillStyle = '#ffffff';
    c.font = `600 50px ${FONT}`;
    c.fillText(words.month, 192, 70);
    c.fillStyle = '#10302c';
    c.font = `700 220px ${FONT}`;
    c.fillText(words.day, 192, 312);
    c.font = `500 40px ${FONT}`;
    c.fillText(words.weekday, 192, 378);
    for (let i = 0; i < Math.min(6, words.count); i++) {
      c.fillStyle = ['#2f55dc', '#ec3f77', '#ffb81c', '#2fa36b', '#ff7a59', '#00a9c4'][i]!;
      c.beginPath();
      c.arc(192 + (i - (Math.min(6, words.count) - 1) / 2) * 40, 428, 13, 0, Math.PI * 2);
      c.fill();
    }
  });
  add(g, box(1.24, 1.55, 0.06, 0.02), mat('#e8e2d6'), [0, 0, 0]);
  add(
    g,
    new PlaneGeometry(1.2, 1.5),
    new MeshStandardMaterial({ map: face, roughness: 0.9 }),
    [0, 0, 0.035],
  ).castShadow = false;
  for (const x of [-0.35, 0.35])
    add(
      g,
      new TorusGeometry(0.06, 0.014, 8, 16),
      mat('#c6ced8', 0.3, 0.8),
      [x, 0.77, 0.02],
      [0, Math.PI / 2, 0],
    );
  return g;
}

export function wallClock(): { group: Group; hour: Group; minute: Group } {
  const g = new Group();
  add(
    g,
    new CylinderGeometry(0.52, 0.52, 0.09, 48),
    mat(C.ink, 0.4),
    [0, 0, 0],
    [Math.PI / 2, 0, 0],
  );
  add(g, new CircleGeometry(0.45, 48), mat('#fffdf6', 0.8), [0, 0, 0.05]).castShadow = false;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const long = i % 3 === 0;
    add(
      g,
      new BoxGeometry(long ? 0.03 : 0.016, long ? 0.09 : 0.05, 0.01),
      mat(C.ink),
      [Math.sin(a) * 0.37, Math.cos(a) * 0.37, 0.055],
      [0, 0, -a],
    ).castShadow = false;
  }
  const hand = (length: number, width: number, color: string, z: number) => {
    const h = new Group();
    add(h, box(width, length, 0.014, 0.006), mat(color, 0.5), [
      0,
      length / 2 - 0.04,
      z,
    ]).castShadow = false;
    g.add(h);
    return h;
  };
  const hour = hand(0.26, 0.045, C.ink, 0.066);
  const minute = hand(0.38, 0.03, C.pink, 0.08);
  return { group: g, hour, minute };
}

export function shelf(): Group {
  const g = new Group();
  add(g, box(2.5, 0.09, 0.42, 0.03), mat(C.woodLight), [0, 0, 0]);
  const colors = [C.pink, C.mango, C.cobalt, '#2fa36b', '#f7f4ee', C.coral, '#7a62d8'];
  const r = seeded(9);
  let x = -1.12;
  for (let i = 0; i < 9; i++) {
    const w = 0.09 + r() * 0.08;
    const h = 0.42 + r() * 0.24;
    add(
      g,
      box(w, h, 0.3, 0.015),
      mat(colors[i % 7]!, 0.85),
      [x + w / 2, h / 2 + 0.045, 0],
      [0, 0, i === 8 ? -0.16 : 0],
    );
    x += w + 0.014;
  }
  // A small framed picture and a globe of the night sky.
  add(g, box(0.46, 0.56, 0.05, 0.02), mat(C.ink), [0.55, 0.32, 0.02], [-0.12, 0, 0]);
  add(g, new PlaneGeometry(0.36, 0.46), mat('#ff9d6c', 0.9), [0.55, 0.32, 0.052], [-0.12, 0, 0]);
  add(g, new CircleGeometry(0.1, 24), mat('#fff2c0', 0.9), [0.55, 0.38, 0.06], [-0.12, 0, 0]);
  add(g, new SphereGeometry(0.17, 24, 18), mat('#3558c8', 0.3, 0.2), [1, 0.26, 0]);
  add(g, new CylinderGeometry(0.06, 0.1, 0.07, 16), mat(C.mango, 0.4, 0.4), [1, 0.08, 0]);
  return g;
}

/** The star lantern of a Filipino Christmas. */
export function parol(): { group: Group; glow: MeshStandardMaterial[] } {
  const g = new Group();
  const glow: MeshStandardMaterial[] = [];
  const colors = ['#ff4f7d', '#ffd24a', '#3fe0c8', '#ff8a3d', '#8f7dff'];
  for (let i = 0; i < 5; i++) {
    const s = new Shape();
    const [a, b] = [(i / 5) * Math.PI * 2, Math.PI / 5];
    const at = (r: number, t: number): [number, number] => [Math.sin(t) * r, Math.cos(t) * r];
    s.moveTo(0, 0);
    s.lineTo(...at(0.26, a - b));
    s.lineTo(...at(0.62, a));
    s.lineTo(...at(0.26, a + b));
    const m = new MeshStandardMaterial({
      color: colors[i],
      emissive: new Color(colors[i]),
      roughness: 0.5,
    });
    glow.push(m);
    add(
      g,
      new ExtrudeGeometry(s, {
        depth: 0.12,
        bevelEnabled: true,
        bevelSize: 0.012,
        bevelThickness: 0.03,
        bevelSegments: 1,
      }),
      m,
      [0, 0, -0.06],
    ).castShadow = false;
  }
  add(g, new TorusGeometry(0.64, 0.02, 8, 48), mat('#ffe9b0', 0.4, 0.3));
  for (const s of [-1, 1]) {
    const tassel = add(g, new ConeGeometry(0.075, 0.42, 10), mat(s > 0 ? C.pink : C.mango, 0.9), [
      s * 0.39,
      -0.82,
      0,
    ]);
    tassel.castShadow = false;
  }
  add(g, new CylinderGeometry(0.008, 0.008, 0.7, 4), mat('#f4e6c0'), [0, 0.98, 0]);
  return { group: g, glow };
}
