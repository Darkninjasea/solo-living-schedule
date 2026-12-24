/**
 * What makes the dial a machine: armour plates that unlock and slide apart, a plasma core, the
 * instruments projected around it, and the beam it sends up. Everything is built once; per frame
 * only matrices and uniforms change.
 */
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  ShaderMaterial,
  Shape,
  Vector3,
  type Material,
} from 'three';
import {
  ARC_FRAGMENT,
  BEAM_FRAGMENT,
  FLAT_VERTEX,
  HOLO_FRAGMENT,
  PLASMA_FRAGMENT,
  PLASMA_VERTEX,
  PORTAL_FRAGMENT,
} from './machine-shaders';

const TAU = Math.PI * 2;
const Z = new Vector3(0, 0, 1);
const PLATES = 12;

/** A piece of a ring with real thickness and rounded edges, centred on twelve o'clock. */
function sector(
  inner: number,
  outer: number,
  angle: number,
  depth: number,
  bevel: number,
  fine: boolean,
) {
  const s = new Shape();
  const [a, b] = [Math.PI / 2 - angle / 2, Math.PI / 2 + angle / 2];
  s.absarc(0, 0, outer, a, b, false);
  s.absarc(0, 0, inner, b, a, true);
  s.closePath();
  const g = new ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: fine ? 3 : 1,
    curveSegments: fine ? 18 : 7,
  });
  g.translate(0, 0, -depth / 2);
  return g;
}

export interface MachineState {
  t: number;
  dt: number;
  /** 0 at rest, 1 at full work. */
  energy: number;
  burst: number;
  tint: Color;
  /** Parts of the day, 0 to 1. */
  day: number;
  minute: number;
  night: number;
  arrive: number;
  /** No lightning: it jumps about. */
  calm: boolean;
}

export function createMachine(shell: Material, trim: Material, fine: boolean) {
  const group = new Group();
  const step = TAU / PLATES;

  // Outer armour in two layers: a dark carrier, and a lighter plate that floats off it.
  const carriers = new InstancedMesh(
    sector(3.17, 3.32, step - 0.034, 0.24, 0.014, fine),
    trim,
    PLATES,
  );
  const plates = new InstancedMesh(
    sector(3.205, 3.375, step * 0.62, 0.1, 0.016, fine),
    shell,
    PLATES,
  );
  const bolts = new InstancedMesh(
    sector(3.24, 3.29, step * 0.07, 0.05, 0.008, false),
    trim,
    PLATES * 2,
  );
  // Light behind the armour. It shows as hairlines at rest and floods out as the plates part.
  const seamMaterial = new MeshBasicMaterial({ color: 0 });
  const seam = new Mesh(new RingGeometry(3.12, 3.24, 240), seamMaterial);
  seam.position.z = -0.02;
  for (const m of [carriers, plates, bolts]) m.frustumCulled = false;
  group.add(carriers, plates, bolts, seam);

  const flat = (fragmentShader: string, uniforms: Record<string, { value: unknown }>) =>
    new ShaderMaterial({
      vertexShader: FLAT_VERTEX,
      fragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 0 },
        uTint: { value: new Color() },
        ...uniforms,
      },
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });

  const plasma = new Mesh(
    new IcosahedronGeometry(1, fine ? 24 : 9),
    new ShaderMaterial({
      vertexShader: PLASMA_VERTEX,
      fragmentShader: PLASMA_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uEnergy: { value: 0 },
        uTint: { value: new Color() },
      },
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  plasma.renderOrder = 4;

  // Discharges from the core to the inner ring.
  const boltGeometry = new PlaneGeometry(1.75, 0.7);
  boltGeometry.translate(0.3 + 1.75 / 2, 0, 0);
  const discharges = Array.from({ length: fine ? 6 : 3 }, (_, i) => {
    const m = new Mesh(boltGeometry, flat(ARC_FRAGMENT, { uSeed: { value: i * 7.3 } }));
    m.renderOrder = 4;
    group.add(m);
    return m;
  });

  const portal = new Mesh(
    new RingGeometry(0.001, 2.42, 96, 1),
    flat(PORTAL_FRAGMENT, { uBurst: { value: 0 } }),
  );
  portal.position.z = -0.12;

  // Two instrument layers, one in front and one behind, so they part when the view moves.
  const holo = [0.62, -0.7].map((z, i) => {
    const m = new Mesh(
      new RingGeometry(1.2, 5, 128, 1),
      flat(HOLO_FRAGMENT, {
        uLayer: { value: i },
        uDay: { value: 0 },
        uMinute: { value: 0 },
        uGain: { value: 1 },
        uDraw: { value: 1 },
      }),
    );
    m.position.z = z;
    m.renderOrder = 5;
    group.add(m);
    return m;
  });

  const beam = new Mesh(new PlaneGeometry(2.4, 60, 1, 1), flat(BEAM_FRAGMENT, {}));
  beam.position.set(0, 0, -0.4);
  group.add(plasma, portal, beam);

  const matrix = new Matrix4();
  const q = new Quaternion();
  const lift = new Quaternion();
  const p = new Vector3();
  const one = new Vector3(1, 1, 1);
  const X = new Vector3(1, 0, 0);
  const out = new Vector3();

  /** Each stage waits for the one before: unlock, ignite, then project. */
  const stage = (e: number, from: number, to: number) => {
    const k = Math.min(1, Math.max(0, (e - from) / (to - from)));
    return k * k * (3 - 2 * k);
  };

  const update = (s: MachineState) => {
    const { t, energy, tint, burst } = s;
    const unlock = stage(energy, 0.02, 0.5);
    const ignite = stage(energy, 0.3, 0.85);
    const project = stage(energy, 0.45, 0.95);
    for (let i = 0; i < PLATES; i++) {
      const a = -(i + 0.5) * step;
      q.setFromAxisAngle(Z, a);
      out.set(-Math.sin(a), Math.cos(a), 0);
      // The plates leave in turn, and breathe a little once they are out.
      const own = stage(unlock * 1.5 - ((i * 5) % PLATES) * 0.04, 0, 1);
      const breath = Math.sin(t * 3.1 + i * 1.3) * 0.018 * own;
      p.copy(out).multiplyScalar(own * 0.1 + burst * 0.5);
      carriers.setMatrixAt(i, matrix.compose(p, q, one));
      p.copy(out).multiplyScalar(own * 0.33 + breath + burst * 1.4);
      p.z = 0.12 + own * 0.2;
      lift.setFromAxisAngle(X, -own * 0.14).premultiply(q);
      plates.setMatrixAt(i, matrix.compose(p, lift, one));
      for (const side of [0, 1]) {
        q.setFromAxisAngle(Z, a + (side - 0.5) * step * 0.78);
        p.copy(out).multiplyScalar(own * 0.07 + burst * 0.5);
        p.z = 0.14;
        bolts.setMatrixAt(i * 2 + side, matrix.compose(p, q, one));
      }
    }
    for (const m of [carriers, plates, bolts]) m.instanceMatrix.needsUpdate = true;
    seamMaterial.color.copy(tint).multiplyScalar(0.35 + unlock * 0.95);

    const set = (m: { material: ShaderMaterial }, e: number) => {
      const u = m.material.uniforms;
      u.uTime!.value = t;
      u.uEnergy!.value = e;
      (u.uTint!.value as Color).copy(tint);
    };
    plasma.visible = ignite > 0.01;
    set(plasma, ignite);
    plasma.scale.setScalar(ignite * 0.52 * (1 + Math.sin(t * 6.3) * 0.03) + burst * 1.2);
    plasma.rotation.set(t * 0.7, t * 1.1, 0);

    discharges.forEach((m, i) => {
      set(m, ignite);
      // A new path several times a second, each on its own beat.
      const beat = Math.floor(t * (7 + i) + i * 0.37);
      const roll = Math.abs(Math.sin(beat * 12.9898 + i * 78.233) * 43758.5453) % 1;
      m.visible = !s.calm && ignite > 0.25 && roll > 0.32;
      m.rotation.z = roll * 97 + i;
      m.material.uniforms.uSeed!.value = roll * 50;
    });

    portal.visible = beam.visible = energy > 0.02;
    set(portal, ignite);
    portal.material.uniforms.uBurst!.value = burst;
    set(beam, ignite);
    for (const m of holo) {
      set(m, project);
      const u = m.material.uniforms;
      u.uDay!.value = s.day;
      u.uMinute!.value = s.minute;
      u.uDraw!.value = s.arrive;
      u.uGain!.value = (0.27 + s.night * 0.16 + project * 1.0) * (1 - burst);
    }
  };
  return { group, update };
}
