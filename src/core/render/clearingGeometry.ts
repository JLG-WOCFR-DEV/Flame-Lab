/**
 * C241: layout of the night forest (`nightClearing.ts`): where the scans stand, and the ground under them.
 * Deterministic from fixed seeds, no WebGPU dependency. Ground, needles and `treePlaces` are in recipe
 * heights (`h`); the layout is in metres of a hearth 1.8 m tall, the real size of the scans.
 */
import * as THREE from 'three/webgpu';

export const CLEARING = {
  /** Flat ground around the fire. */
  flat: 1.3,
  needles: 32000,
  /** Nearest tree: beyond the usual camera distance (at most 2.2 h). */
  trees: 3.2,
  /** Where the photograph stands, and where the soil goes into the mist at its foot. */
  photo: 8,
  merge: [3.4, 7.4],
  sky: 46,
} as const;

/** Fixed draw 0…1 and smooth step, shared by the drawn places (openGrounds.ts). */
export const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Height of the ground at (x, z), all in units of h: flat around the fire, then gentle waves. */
export function groundHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const rise = smooth(CLEARING.flat, 7, r);
  const waves = 0.1 * Math.sin(x * 0.83 + 1.7) * Math.cos(z * 0.71 - 0.4)
    + 0.045 * Math.sin(x * 2.1 - z * 1.6);
  return rise * (waves + 0.05) + 0.9 * smooth(8, 30, r);
}

export interface NeedlePlace {
  readonly x: number;
  readonly z: number;
  readonly len: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly seed: number;
}

export function needlePlaces(count: number = CLEARING.needles, innerRadius = 0.29): NeedlePlace[] {
  const outerRadius = 3.9;
  const span = Math.max(outerRadius - innerRadius, 1e-4);
  return Array.from({ length: count }, (_, i) => {
    const share = (i + hash(i * 0.73 + 17)) / count;
    const r = innerRadius + span * share ** 1.35;
    const angle = i * 2.3999632 + (hash(i + 511) - 0.5) * 0.35;
    const s = hash(i + 2027);
    return {
      x: Math.cos(angle) * r,
      z: Math.sin(angle) * r,
      len: 0.022 + 0.03 * hash(i + 997),
      yaw: hash(i + 1543) * 2 * Math.PI,
      pitch: -0.14 + 0.38 * hash(i + 3011),
      seed: s,
    };
  });
}

export interface TreePlace {
  readonly x: number;
  readonly z: number;
  readonly scale: number;
  readonly turn: number;
  readonly seed: number;
}

export function treePlaces(count: number, near: number, far: number, seed: number): TreePlace[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i + 0.8 * hash(i + seed)) / count * 2 * Math.PI;
    const r = near + (far - near) * hash(i * 3.1 + seed + 17) ** 1.2;
    return {
      x: Math.cos(angle) * r,
      z: Math.sin(angle) * r,
      scale: 0.75 + 0.5 * hash(i + seed + 57),
      turn: hash(i + seed + 91) * 2 * Math.PI,
      seed: hash(i * 1.7 + seed + 13),
    };
  });
}

export function ringGround(h: number, heightOf: (x: number, z: number) => number, reach: number = CLEARING.sky * 0.9): THREE.BufferGeometry {
  const rings = 56;
  const sides = 72;
  const ground = new THREE.BufferGeometry();
  const points: number[] = [0, 0, 0];
  const index: number[] = [];
  for (let i = 1; i <= rings; i += 1) {
    for (let k = 0; k < sides; k += 1) {
      const r = reach * (i / rings) ** 2.6;
      const a = k / sides * 2 * Math.PI;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      points.push(x * h, heightOf(x, z) * h, z * h);
      const here = 1 + (i - 1) * sides + k;
      const next = 1 + (i - 1) * sides + (k + 1) % sides;
      if (i === 1) index.push(0, next, here);
      else index.push(here - sides, next, here, here - sides, next - sides, next);
    }
  }
  ground.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  ground.setIndex(index);
  ground.computeVertexNormals();
  return ground;
}

/** Height of a hearth the scans are true to (m). */
export const SCAN_HEIGHT = 1.8;

/** Height of the scanned ring of stones, every 15° from +x towards +z (m): what stops the light of the fire. */
export const PIT_TOPS = [0.19, 0.12, 0.11, 0.12, 0.14, 0.12, 0.19, 0.15, 0.16, 0.14, 0.16, 0.15, 0.15, 0.15, 0.16, 0.16, 0.12, 0.15, 0.18, 0.19, 0.19, 0.16, 0.16, 0.17] as const;

export interface ScanPlace {
  /** Which scan of its kind. */
  readonly shape: number;
  readonly x: number;
  readonly z: number;
  readonly turn: number;
  readonly scale: number;
}
export interface TrunkPlace { readonly x: number; readonly z: number; readonly radius: number; readonly seed: number }
export interface ForestLayout {
  readonly trunks: readonly TrunkPlace[];
  readonly ferns: readonly ScanPlace[];
  readonly tufts: readonly ScanPlace[];
  readonly branches: readonly ScanPlace[];
  readonly debris: readonly ScanPlace[];
  readonly log: ScanPlace;
  readonly stump: ScanPlace;
}

/** Trunks near enough to take the light of the fire: azimuth (°) and distance (m). None stands behind the flame of the opening view (232°). */
const TRUNKS = [[199, 6.3], [214, 8.4], [246, 6.9], [259, 9.2], [276, 6.1], [303, 7.8], [332, 6.4], [8, 8.1], [41, 7], [77, 8.6], [106, 6.6], [139, 7.7], [168, 8.9], [184, 7.4]] as const;

export function forestLayout(): ForestLayout {
  const at = (degrees: number, r: number) => ({ x: Math.cos(degrees * Math.PI / 180) * r, z: Math.sin(degrees * Math.PI / 180) * r });
  const log: ScanPlace = { shape: 0, ...at(203, 3.5), turn: 0.62, scale: 1 };
  const stump: ScanPlace = { shape: 0, ...at(262, 4.5), turn: 2.1, scale: 0.92 };
  const trunks = TRUNKS.map(([degrees, r], i) => ({ ...at(degrees, r), radius: 0.17 + 0.09 * hash(i + 40), seed: i }));
  const free = (x: number, z: number, margin: number) =>
    trunks.every((t) => Math.hypot(t.x - x, t.z - z) > t.radius + margin * 0.6)
    && Math.hypot(stump.x - x, stump.z - z) > 0.7 + margin * 0.5
    && Math.abs((x - log.x) * Math.sin(log.turn) + (z - log.z) * Math.cos(log.turn)) + Math.max(0, Math.abs((x - log.x) * Math.cos(log.turn) - (z - log.z) * Math.sin(log.turn)) - 1.5) > 0.2 + margin * 0.5;
  /** Clumps, not an even sowing: a few hearts each kind gathers around. */
  const sow = (count: number, shapes: number, near: number, far: number, seed: number, hearts: number, margin: number, scale: readonly [number, number]): ScanPlace[] => {
    const places: ScanPlace[] = [];
    for (let i = 0; places.length < count && i < count * 12; i += 1) {
      const heart = Math.floor(hash(i + seed) * hearts), loose = hash(i * 1.7 + seed + 9) < 0.3;
      const angle = loose ? hash(i + seed + 3) * 2 * Math.PI : (heart + hash(heart + seed + 5)) / hearts * 2 * Math.PI + (hash(i + seed + 21) - 0.5) * 0.55;
      const r = near + (far - near) * (loose ? hash(i + seed + 33) : (hash(heart + seed + 61) * 0.7 + hash(i + seed + 33) * 0.3));
      const x = Math.cos(angle) * r, z = Math.sin(angle) * r;
      if (!free(x, z, margin)) continue;
      places.push({ shape: Math.floor(hash(i + seed + 77) * shapes), x, z, turn: hash(i + seed + 91) * 2 * Math.PI, scale: scale[0] + (scale[1] - scale[0]) * hash(i + seed + 57) });
    }
    return places;
  };
  return {
    trunks, log, stump,
    ferns: sow(44, 4, 2.7, 7.4, 131, 9, 0.35, [0.6, 1.15]),
    tufts: sow(120, 5, 1.7, 6.2, 517, 13, 0.1, [0.7, 1.25]),
    branches: sow(12, 3, 1.05, 3.6, 823, 12, 0.2, [0.7, 1.1]),
    debris: sow(34, 4, 0.95, 4, 1201, 10, 0.05, [0.25, 0.6]),
  };
}

/** A pine trunk (m): flared at the foot, never quite straight nor round. `u` turns once around the bark, `v` follows it. */
export function pineTrunk(place: TrunkPlace, tall = 15): THREE.BufferGeometry {
  const sides = 26, rows = 34, { radius, seed } = place;
  const position: number[] = [], uv: number[] = [], index: number[] = [];
  const lean = [(hash(seed + 5) - 0.5) * 0.035, (hash(seed + 6) - 0.5) * 0.035], turn = hash(seed + 7) * 6.28;
  for (let j = 0; j <= rows; j += 1) {
    const y = tall * (j / rows) ** 1.9 - 0.06;
    const bend = 0.05 * Math.sin(y * 0.55 + turn) + 0.02 * Math.sin(y * 1.7 + turn * 2);
    for (let k = 0; k <= sides; k += 1) {
      const a = k / sides * 2 * Math.PI, root = Math.exp(-Math.max(0, y) * 5.5);
      const lobes = 0.5 + 0.5 * Math.sin(a * 5 + turn * 3 + Math.sin(a * 2 + turn));
      const r = radius * (1 - 0.035 * y) * (1 + 0.035 * Math.sin(a * 3 + y * 1.3 + turn) + 0.02 * Math.sin(a * 7 - y * 2.1)) + root * radius * (0.25 + 0.75 * lobes);
      position.push(Math.cos(a) * r + lean[0] * y + bend, y, Math.sin(a) * r + lean[1] * y + bend * 0.6);
      uv.push(k / sides + hash(seed), y / (2 * Math.PI * radius) + hash(seed + 1));
    }
  }
  for (let j = 0; j < rows; j += 1) for (let k = 0; k < sides; k += 1) {
    const a = j * (sides + 1) + k, b = a + sides + 1;
    index.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // The seam of the angle keeps one normal.
  const normal = geometry.getAttribute('normal') as THREE.BufferAttribute;
  for (let j = 0; j <= rows; j += 1) {
    const a = j * (sides + 1), b = a + sides, n = new THREE.Vector3(normal.getX(a) + normal.getX(b), normal.getY(a) + normal.getY(b), normal.getZ(a) + normal.getZ(b)).normalize();
    normal.setXYZ(a, n.x, n.y, n.z); normal.setXYZ(b, n.x, n.y, n.z);
  }
  return geometry;
}
