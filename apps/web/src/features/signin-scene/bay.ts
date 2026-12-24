/** Life on the bay: a paraw (the Visayan outrigger sailboat), a few birds, and lifted water. */
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Texture,
} from 'three';
import { DROP_FRAGMENT, DROP_VERTEX } from './shaders';

const TAU = Math.PI * 2;

export function createBoat() {
  const boat = new Group();
  const wood = new MeshStandardMaterial({ color: '#2a1c14', roughness: 0.7 });
  const cloth = new MeshStandardMaterial({ color: '#efe6d6', roughness: 0.9, side: DoubleSide });
  const accent = new MeshStandardMaterial({ color: '#0d8fb0', roughness: 0.9, side: DoubleSide });
  // The hull: a slim double-ended shell, higher at the ends.
  const hull = new SphereGeometry(1, 28, 12, 0, TAU, Math.PI / 2, Math.PI / 2);
  const at = hull.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i);
    at.setXYZ(i, x * 3.4, at.getY(i) * 0.42 + 0.3 + x ** 4 * 0.5, at.getZ(i) * 0.36);
  }
  hull.computeVertexNormals();
  boat.add(new Mesh(hull, wood));
  const pole = (a: Vector3, b: Vector3, r: number) => {
    const m = new Mesh(new CylinderGeometry(r, r, a.distanceTo(b), 8), wood);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.clone().sub(a).normalize());
    boat.add(m);
  };
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  pole(v(0.2, 0.2, 0), v(0.2, 6.1, 0), 0.05);
  pole(v(0.2, 0.75, 0), v(-2.9, 0.9, 0), 0.04);
  for (const s of [-1, 1]) {
    pole(v(-2.2, 0.08, s * 1.7), v(2.4, 0.08, s * 1.7), 0.07);
    pole(v(-1.1, 0.42, 0), v(-1.1, 0.1, s * 1.7), 0.045);
    pole(v(1.2, 0.42, 0), v(1.2, 0.1, s * 1.7), 0.045);
  }
  /** A sail with a little wind in it. */
  const sail = (a: Vector3, b: Vector3, c: Vector3, belly: number, m: MeshStandardMaterial) => {
    const N = 10;
    const points: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= N; i++)
      for (let j = 0; j <= N; j++) {
        const [u, w] = [i / N, (j / N) * (1 - i / N)];
        const p = a.clone().multiplyScalar(1 - u - w);
        p.addScaledVector(b, u).addScaledVector(c, w);
        p.z += belly * 6 * w * (1 - u - w);
        points.push(p.x, p.y, p.z);
        if (i < N && j < N) {
          const o = i * (N + 1) + j;
          index.push(o, o + 1, o + N + 1, o + 1, o + N + 2, o + N + 1);
        }
      }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
    g.setIndex(index);
    g.computeVertexNormals();
    boat.add(new Mesh(g, m));
  };
  sail(v(0.1, 0.95, 0), v(0.12, 6, 0), v(-2.8, 1.05, 0), 0.4, cloth);
  sail(v(0.4, 0.95, 0), v(0.28, 5.1, 0), v(3.1, 0.95, 0), 0.4, accent);
  return { boat, cloth, accent };
}

/** Gulls, two wings each. They leave at dusk. */
export function createBirds(count: number) {
  const g = new BufferGeometry();
  const at = new Float32Array(count * 18);
  g.setAttribute('position', new BufferAttribute(at, 3));
  const m = new MeshBasicMaterial({ color: '#141a28', side: DoubleSide, transparent: true });
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  const update = (t: number, spread: number) => {
    for (let i = 0; i < count; i++) {
      const lane = ((t * 0.017 + i * 0.041 + (i % 3) * 0.07) % 1) * 2 - 1;
      const x = lane * spread;
      const y = 17 + (i % 4) * 1.7 + Math.sin(t * 0.3 + i) * 0.8;
      const z = -64 - (i % 5) * 4;
      // A few beats, then a glide.
      const beat = Math.max(0, Math.sin(t * 0.5 + i * 1.9));
      const up = 0.16 + Math.sin(t * 7.5 + i * 2.1) * 0.42 * beat;
      const o = i * 18;
      const span = 1;
      for (const [k, s] of [
        [0, -1],
        [9, 1],
      ] as const) {
        at.set([x + 0.24, y, z, x - 0.2, y, z, x - 0.14, y + up, z + s * span], o + k);
        at[o + k + 6] = x + s * span - 0.1;
      }
    }
    g.getAttribute('position').needsUpdate = true;
  };
  return { mesh, material: m, update };
}

/** Drops drawn up from the bay in a slow spiral while the ring works, and let go when it stops. */
export function createDrops(count: number, random: () => number, around: Texture, fine: boolean) {
  const material = new ShaderMaterial({
    vertexShader: DROP_VERTEX,
    fragmentShader: DROP_FRAGMENT,
    uniforms: {
      uAround: { value: around },
      uCore: { value: new Vector3() },
      uGlow: { value: new Color(0) },
    },
  });
  const mesh = new InstancedMesh(
    new SphereGeometry(1, fine ? 24 : 12, fine ? 18 : 9),
    material,
    count,
  );
  mesh.frustumCulled = false;
  mesh.visible = false;
  const drops = Array.from({ length: count }, () => ({
    a: random() * TAU,
    d: random(),
    rad: 3.35 + random() * 1.5,
    size: 0.022 + random() ** 3 * 0.085,
    v: 0.1 + random() * 0.13,
  }));
  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const s = new Vector3();
  const update = (t: number, dt: number, energy: number, burst: number) => {
    mesh.visible = energy > 0.03;
    if (!mesh.visible) return;
    drops.forEach((o, i) => {
      o.d = (o.d + dt * o.v * (0.4 + energy + burst * 2)) % 1;
      const rise = o.d * energy;
      const rad = o.rad * (1 - 0.18 * Math.sin(rise * Math.PI)) + burst * 2.5;
      const a = o.a + rise * 4.2 + t * 0.35 * energy;
      p.set(Math.cos(a) * rad, rise * 7.4 - 0.08, Math.sin(a) * rad * 0.75);
      const size = o.size * Math.sin(Math.min(1, o.d * 1.02) * Math.PI) ** 0.5 * energy;
      // Pulled long as it leaves the water, round once it is up.
      // A free drop wobbles.
      const wobble = 1 + Math.sin(t * 9 + i * 1.7) * 0.09;
      s.set(size / wobble, size * wobble * (1 + 1.6 * Math.exp(-rise * 7)), size / wobble);
      mesh.setMatrixAt(i, m.compose(p, q, s));
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  return { mesh, uniforms: material.uniforms, update };
}
