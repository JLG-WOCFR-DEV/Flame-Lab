/**
 * C220: pure CPU procedural geometry and layout for the night clearing
 * (`nightClearing.ts`). Deterministic from fixed seeds: no image, no model,
 * no download, no WebGPU dependency. All lengths are in recipe heights (`h`).
 */
import * as THREE from 'three/webgpu';

export const CLEARING = {
  /** Flat ground, bare earth, then grass up to `meadow`. */
  flat: 1.3,
  earth: 0.62,
  meadow: 6.5,
  blades: 30000,
  needles: 32000,
  trunks: 12,
  birches: 7,
  firs: 48,
  broadleaves: 10,
  stones: 24,
  ferns: 108,
  stumps: 3,
  /** Nearest tree: beyond the usual camera distance (at most 2.2 h). */
  trees: 3.5,
  forest: 15,
  sky: 46,
} as const;

/** Normalized direction toward the moon: clear sky window between top-left controls and 3D/2D. */
const RAW_MOON = [-0.50, 0.138, -0.855] as const;
const MOON_LEN = Math.hypot(...RAW_MOON);
export const MOON_DIR: readonly [number, number, number] = [
  RAW_MOON[0] / MOON_LEN,
  RAW_MOON[1] / MOON_LEN,
  RAW_MOON[2] / MOON_LEN,
];
export const MOON_AZIMUTH = Math.atan2(MOON_DIR[2], MOON_DIR[0]);

/** Fixed draw 0…1 and smooth step, shared by the drawn places (openGrounds.ts). */
export const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Height of the ground at (x, z), all in units of h: flat around the fire, then gentle waves. */
export function groundHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const rise = smooth(CLEARING.flat, 7, r);
  const waves = 0.1 * Math.sin(x * 0.83 + 1.7) * Math.cos(z * 0.71 - 0.4)
    + 0.045 * Math.sin(x * 2.1 - z * 1.6);
  return rise * (waves + 0.05) + 0.9 * smooth(8, 30, r);
}

export interface Blade { readonly x: number; readonly z: number; readonly tall: number; readonly seed: number }
export interface NeedlePlace {
  readonly x: number;
  readonly z: number;
  readonly len: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly seed: number;
}

/** Deterministic fallen pine needles & fine twigs ringing the hearth stones outward (C240). */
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

/** Blades of grass: none on the bare earth, thinner in the distance, in tufts. */
export function bladePlaces(count: number = CLEARING.blades): Blade[] {
  return Array.from({ length: count }, (_, i) => {
    const tuft = Math.floor(i / 9);
    const share = (tuft + hash(tuft + 3)) / (count / 9);
    const r = CLEARING.earth + (CLEARING.meadow - CLEARING.earth) * share ** 1.1;
    const angle = tuft * 2.39996 + hash(tuft) * 0.9;
    const spread = 0.035 + 0.03 * r / CLEARING.meadow;
    const a = hash(i + 0.5) * 2 * Math.PI;
    const d = spread * Math.sqrt(hash(i + 90.5));
    const grown = smooth(CLEARING.earth, CLEARING.earth + 0.55, r + 0.3 * (hash(tuft + 41) - 0.5));
    return {
      x: Math.cos(angle) * r + Math.cos(a) * d,
      z: Math.sin(angle) * r + Math.sin(a) * d,
      tall: (0.028 + 0.062 * grown) * (0.65 + 0.7 * hash(i + 7)),
      seed: hash(i + 1234),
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

export interface FernPlace {
  readonly x: number;
  readonly z: number;
  readonly scale: number;
  readonly turn: number;
  readonly seed: number;
}

export interface StonePlace {
  readonly x: number;
  readonly z: number;
  readonly scale: number;
  readonly turn: number;
  readonly size: number;
  readonly shape: number;
}

export interface FallenLogPlace {
  readonly x: number;
  readonly z: number;
  readonly turn: number;
  readonly scale: number;
}

export interface ClearingForestLayout {
  readonly trunks: readonly TreePlace[];
  readonly birches: readonly TreePlace[];
  readonly firs: readonly TreePlace[];
  readonly broadleaves: readonly TreePlace[];
  readonly stones: readonly StonePlace[];
  readonly ferns: readonly FernPlace[];
  readonly stumps: readonly TreePlace[];
  readonly fallenLog: FallenLogPlace;
}

/** Trees of a ring, about evenly spread, none nearer than CLEARING.trees. */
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

/** Composed 360-degree woodland layout: clear moon corridor, framed opening view, spaced trunks. */
export function clearingForestLayout(): ClearingForestLayout {
  const occupied: { x: number; z: number; minGap: number }[] = [];
  const inMoonCorridor = (x: number, z: number, r: number) =>
    r < CLEARING.forest + 2 && Math.abs(wrapAngle(Math.atan2(z, x) - MOON_AZIMUTH)) < 0.16;
  const fits = (x: number, z: number, minGap: number, checkMoon: boolean) => {
    const r = Math.hypot(x, z);
    if (r < CLEARING.trees) return false;
    if (checkMoon && inMoonCorridor(x, z, r)) return false;
    for (const o of occupied) {
      if (Math.hypot(x - o.x, z - o.z) < Math.max(minGap, o.minGap)) return false;
    }
    return true;
  };
  const take = (x: number, z: number, scale: number, turn: number, seed: number, minGap = 0.92): TreePlace => {
    occupied.push({ x, z, minGap });
    return { x, z, scale, turn, seed };
  };

  const trunks: TreePlace[] = [];
  const birches: TreePlace[] = [];
  const broadleaves: TreePlace[] = [];
  const firs: TreePlace[] = [];

  // Opening framing (camera looks toward azimuth ~ -2.24 rad, moon at ~ -2.10 rad).
  const polar = (az: number, r: number, scale: number, turn: number, seed: number, gap = 0.92) =>
    take(Math.cos(az) * r, Math.sin(az) * r, scale, turn, seed, gap);

  // Two readable silver birches flanking the opening clearing: one left-mid, one right-far.
  birches.push(
    polar(-2.48, 4.6, 0.98, 0.8, 0.17, 0.95),
    polar(-1.56, 5.4, 0.94, 2.3, 0.43, 0.95),
  );
  // Hero pines with low flared roots and gnarled limbs framing left, back-center and right.
  trunks.push(
    polar(-2.72, 4.4, 1.06, 1.4, 0.21, 1.05),
    polar(-2.34, 6.9, 1.05, 3.8, 0.62, 1.05),
    polar(-1.76, 4.5, 1.02, 5.1, 0.78, 1.05),
  );
  // Two broadleaf silhouettes framing deeper left and right.
  broadleaves.push(
    polar(-2.98, 6.8, 1.02, 0.4, 0.31, 1.1),
    polar(-1.46, 7.2, 1.08, 2.9, 0.84, 1.1),
  );
  // Framing firs flanking the open moon window (none inside MOON_AZIMUTH ± 0.16).
  firs.push(
    polar(-2.64, 7.8, 1.18, 2.1, 0.36, 1.05),
    polar(-2.90, 5.9, 0.96, 1.2, 0.67, 1.05),
    polar(-1.86, 8.5, 1.14, 4.4, 0.54, 1.05),
    polar(-1.66, 6.4, 1.04, 3.5, 0.89, 1.05),
  );

  // Fill remaining ring spots deterministically while respecting spacing and moon corridor.
  const fill = (
    list: TreePlace[],
    target: number,
    near: number,
    far: number,
    seed: number,
    scaleBase: number,
    scaleSpan: number,
    gap: number,
    checkMoon: boolean,
  ) => {
    let attempt = 0;
    while (list.length < target && attempt < target * 60) {
      const i = attempt;
      attempt += 1;
      const angle = ((i % target) + 0.85 * hash(i * 1.93 + seed)) / target * 2 * Math.PI + (Math.floor(i / target) * 0.37);
      const r = near + (far - near) * hash(i * 3.17 + seed + 17) ** 1.18;
      const x = Math.cos(angle) * r;
      const z = Math.sin(angle) * r;
      if (!fits(x, z, gap, checkMoon)) continue;
      list.push(take(x, z, scaleBase + scaleSpan * hash(i + seed + 57), hash(i + seed + 91) * 2 * Math.PI, hash(i * 1.3 + seed + 13), gap));
    }
  };

  fill(trunks, CLEARING.trunks, CLEARING.trees + 0.25, 8.4, 23, 0.82, 0.44, 1.05, true);
  fill(birches, CLEARING.birches, 4.1, 8.9, 61, 0.78, 0.38, 0.95, true);
  fill(broadleaves, CLEARING.broadleaves, 5.4, 11.4, 97, 0.82, 0.44, 1.05, true);
  fill(firs, CLEARING.firs, 4.9, CLEARING.forest, 131, 0.78, 0.56, 1.0, true);

  // Stones: 24 scattered outside the flat hearth circle, three varied shapes.
  const stones: StonePlace[] = [];
  const stoneRaw = treePlaces(CLEARING.stones, 1.48, 5.2, 5);
  stoneRaw.forEach((spot, i) => {
    const r = Math.hypot(spot.x, spot.z);
    const fixedR = Math.max(1.48, r);
    const a = Math.atan2(spot.z, spot.x);
    stones.push({
      x: Math.cos(a) * fixedR,
      z: Math.sin(a) * fixedR,
      scale: spot.scale,
      turn: spot.turn,
      size: 0.042 + 0.092 * hash(i + 11) ** 1.9,
      shape: i % 3,
    });
  });

  // Stumps: outside the flat zone, visible accents near the clearing rim.
  const stumps: TreePlace[] = [
    { x: Math.cos(-2.45) * 2.75, z: Math.sin(-2.45) * 2.75, scale: 0.95, turn: 0.7, seed: 0.2 },
    { x: Math.cos(-1.42) * 3.35, z: Math.sin(-1.42) * 3.35, scale: 1.08, turn: 2.2, seed: 0.5 },
    { x: Math.cos(0.95) * 3.9, z: Math.sin(0.95) * 3.9, scale: 0.9, turn: 4.1, seed: 0.8 },
  ];

  // One mossy fallen log on the left-rear edge of the opening view (well outside flat 1.3).
  const fallenAngle = -2.68;
  const fallenR = 2.85;
  const fallenLog: FallenLogPlace = {
    x: Math.cos(fallenAngle) * fallenR,
    z: Math.sin(fallenAngle) * fallenR,
    turn: -fallenAngle + Math.PI * 0.42,
    scale: 1.0,
  };

  // Ferns: clustered naturally near stones, stumps, fallen log, and outer tree feet.
  const ferns: FernPlace[] = [];
  const anchors = [
    ...stones.slice(0, 12).map((s) => ({ x: s.x, z: s.z })),
    ...stumps.map((s) => ({ x: s.x, z: s.z })),
    { x: fallenLog.x, z: fallenLog.z },
    ...trunks.slice(0, 6).map((t) => ({ x: t.x, z: t.z })),
    ...birches.slice(0, 3).map((b) => ({ x: b.x, z: b.z })),
  ];
  for (let i = 0; i < CLEARING.ferns; i += 1) {
    const useAnchor = i < 62;
    let x = 0;
    let z = 0;
    if (useAnchor) {
      const anchor = anchors[i % anchors.length];
      const a = hash(i * 4.3 + 211) * 2 * Math.PI;
      const dist = 0.16 + 0.52 * hash(i * 2.9 + 307);
      x = anchor.x + Math.cos(a) * dist;
      z = anchor.z + Math.sin(a) * dist;
    } else if (i < 88) {
      // Frame the left and right flanks behind the hearth outside the flat circle.
      const side = i % 2 === 0 ? -1 : 1;
      const a = Math.PI * 0.5 + side * (0.45 + 0.85 * hash(i * 1.7 + 911));
      const r = 1.48 + 2.0 * hash(i * 2.3 + 733);
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
    } else {
      const a = (i / CLEARING.ferns) * 2 * Math.PI + hash(i + 401) * 0.8;
      const r = 1.8 + 3.8 * hash(i * 2.1 + 503);
      x = Math.cos(a) * r;
      z = Math.sin(a) * r;
    }
    const r = Math.hypot(x, z);
    if (r < 1.36) {
      const k = 1.36 / Math.max(r, 1e-4);
      x *= k;
      z *= k;
    }
    ferns.push({
      x,
      z,
      scale: 0.72 + 0.62 * hash(i + 613),
      turn: hash(i + 719) * 2 * Math.PI,
      seed: hash(i + 827),
    });
  }

  return { trunks, birches, firs, broadleaves, stones, ferns, stumps, fallenLog };
}

/** Round ground of a place, its rings closer together near the fire; `heightOf` in units of h. */
export function ringGround(h: number, heightOf: (x: number, z: number) => number): THREE.BufferGeometry {
  const rings = 56;
  const sides = 72;
  const ground = new THREE.BufferGeometry();
  const points: number[] = [0, 0, 0];
  const index: number[] = [];
  for (let i = 1; i <= rings; i += 1) {
    for (let k = 0; k < sides; k += 1) {
      const r = CLEARING.sky * 0.9 * (i / rings) ** 2.6;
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

// ---------------------------------------------------------------------------
// Internal geometry assembly helpers
// ---------------------------------------------------------------------------

interface Builder {
  positions: number[];
  normals: number[];
  indices: number[];
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number): number;
  tri(a: number, b: number, c: number): void;
  flatTri(a: readonly [number, number, number], b: readonly [number, number, number], c: readonly [number, number, number], n: readonly [number, number, number]): void;
  build(): THREE.BufferGeometry;
}

function makeBuilder(): Builder {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const vertex = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    const id = positions.length / 3;
    const len = Math.hypot(nx, ny, nz) || 1;
    positions.push(x, y, z);
    normals.push(nx / len, ny / len, nz / len);
    return id;
  };
  const tri = (a: number, b: number, c: number) => { indices.push(a, b, c); };
  const flatTri = (
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    n: readonly [number, number, number],
  ) => {
    const ia = vertex(a[0], a[1], a[2], n[0], n[1], n[2]);
    const ib = vertex(b[0], b[1], b[2], n[0], n[1], n[2]);
    const ic = vertex(c[0], c[1], c[2], n[0], n[1], n[2]);
    indices.push(ia, ib, ic);
  };
  const build = () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setIndex(indices);
    return geo;
  };
  return { positions, normals, indices, vertex, tri, flatTri, build };
}

type V3 = readonly [number, number, number];
const norm3 = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function basisFor(dir: V3): [V3, V3] {
  const d = norm3(dir);
  const up: V3 = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const right = norm3(cross3(d, up));
  const other = norm3(cross3(right, d));
  return [right, other];
}

function addTube(
  b: Builder,
  points: readonly V3[],
  radii: readonly number[],
  sides: number,
  flute?: (angle: number, t: number) => number,
): void {
  const rings: number[][] = [];
  for (let i = 0; i < points.length; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const tangent: V3 = [next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]];
    const [u, v] = basisFor(tangent);
    const t = i / Math.max(1, points.length - 1);
    const ring: number[] = [];
    for (let k = 0; k < sides; k += 1) {
      const angle = k / sides * 2 * Math.PI;
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      const mult = flute ? flute(angle, t) : 1;
      const r = radii[i] * mult;
      const nx = u[0] * ca + v[0] * sa;
      const ny = u[1] * ca + v[1] * sa;
      const nz = u[2] * ca + v[2] * sa;
      ring.push(b.vertex(
        points[i][0] + nx * r,
        Math.min(0.996, points[i][1] + ny * r),
        points[i][2] + nz * r,
        nx, ny, nz,
      ));
    }
    rings.push(ring);
  }
  for (let i = 0; i < rings.length - 1; i += 1) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    for (let k = 0; k < sides; k += 1) {
      const kn = (k + 1) % sides;
      b.tri(r0[k], r0[kn], r1[kn]);
      b.tri(r0[k], r1[kn], r1[k]);
    }
  }
}

function addFoliageBlob(
  b: Builder,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number,
  seed: number,
  detail = 2,
): void {
  const ico = new THREE.IcosahedronGeometry(1, detail);
  const pos = ico.getAttribute('position');
  const start = b.positions.length / 3;
  const s1 = seed * 3.17;
  const s2 = seed * 5.71;
  for (let i = 0; i < pos.count; i += 1) {
    const ux = pos.getX(i);
    const uy = pos.getY(i);
    const uz = pos.getZ(i);
    // Smooth multi-frequency lobes instead of spiky per-vertex noise.
    const lobe = 0.88
      + 0.14 * Math.sin(ux * 3.1 + s1) * Math.cos(uz * 2.8 + s2)
      + 0.1 * Math.cos(uy * 3.6 - ux * 2.1 + s2)
      + 0.06 * Math.sin((ux + uy - uz) * 5.2 + s1);
    const x = cx + ux * rx * lobe;
    const y = Math.min(0.996, cy + uy * ry * lobe);
    const z = cz + uz * rz * lobe;
    b.vertex(x, y, z, ux * 0.82, uy * 0.86 + 0.3, uz * 0.82);
  }
  for (let i = 0; i < pos.count; i += 3) {
    b.tri(start + i, start + i + 1, start + i + 2);
  }
  ico.dispose();
}

// ---------------------------------------------------------------------------
// Exported tree, fern, stump, and fallen-log geometries
// ---------------------------------------------------------------------------

/** A slender pine/oak trunk of height 1 with low flared root buttresses and forked limbs. */
export function trunkGeometry(seed: number): THREE.BufferGeometry {
  const b = makeBuilder();
  const spine: V3[] = [];
  const radii: number[] = [];
  const segs = 18;
  const baseRadius = 1 / 58;
  const rootPhases = Array.from({ length: 5 }, (_, k) => (k / 5) * 2 * Math.PI + (hash(seed * 3 + k * 7) - 0.5) * 0.45);
  for (let i = 0; i <= segs; i += 1) {
    const t = i / segs;
    const y = -0.05 + t * 1.04;
    const bendX = 0.011 * Math.sin(t * 4.4 + seed) + 0.004 * Math.cos(t * 9.1 + seed * 1.7);
    const bendZ = 0.01 * Math.cos(t * 3.7 + seed * 2.1);
    spine.push([bendX, y, bendZ]);
    radii.push(baseRadius * (1 - 0.66 * t ** 0.9));
  }
  addTube(b, spine, radii, 16, (angle, t) => {
    const flare = Math.exp(-t * 32);
    let root = 0;
    for (let k = 0; k < rootPhases.length; k += 1) {
      const diff = wrapAngle(angle - rootPhases[k]);
      root = Math.max(root, Math.exp(-(diff * diff) / 0.16) * (0.65 + 0.35 * hash(seed + k * 13)));
    }
    const ridge = 1 + 0.055 * Math.sin(angle * 5 + t * 16 + seed) + 0.025 * Math.cos(angle * 9 - t * 22);
    return (1 + flare * (0.25 + 0.55 * root)) * ridge;
  });

  // 7 gnarled branches with secondary forks breaking the vertical silhouette.
  const branches = 7;
  for (let k = 0; k < branches; k += 1) {
    const f = k / (branches - 1);
    const y0 = 0.28 + f * 0.6 + (hash(seed + k * 19) - 0.5) * 0.028;
    const t = Math.min(1, Math.max(0, (y0 + 0.05) / 1.04));
    const ox = 0.011 * Math.sin(t * 4.4 + seed) + 0.004 * Math.cos(t * 9.1 + seed * 1.7);
    const oz = 0.01 * Math.cos(t * 3.7 + seed * 2.1);
    const angle = k * 2.39996 + seed * 1.4 + (hash(seed * 9 + k * 3) - 0.5) * 0.6;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const len = (0.095 + 0.075 * hash(seed + k * 23)) * (1.05 - 0.32 * f);
    const droop = -0.028 + 0.055 * f + 0.018 * (hash(seed + k * 29) - 0.5);
    const r0 = baseRadius * (1 - 0.65 * t) * 0.34;
    const mid: V3 = [ox + ca * len * 0.48, y0 + droop * 0.4 - 0.005, oz + sa * len * 0.48];
    const p2: V3 = [ox + ca * len * 0.78, y0 + droop * 0.78 + 0.003, oz + sa * len * 0.78];
    const tip: V3 = [ox + ca * len, Math.min(0.99, y0 + droop + 0.016), oz + sa * len];
    addTube(b, [[ox, y0, oz], mid, p2, tip], [r0, r0 * 0.68, r0 * 0.38, r0 * 0.14], 5);

    // One secondary twig splitting off near midpoint.
    const subA = angle + (k % 2 === 0 ? 0.58 : -0.58);
    const subLen = len * (0.4 + 0.16 * hash(seed * 3 + k * 17));
    const subEnd: V3 = [
      mid[0] + Math.cos(subA) * subLen,
      Math.min(0.99, mid[1] + 0.015 + 0.025 * f),
      mid[2] + Math.sin(subA) * subLen,
    ];
    addTube(
      b,
      [mid, [(mid[0] + subEnd[0]) * 0.5, (mid[1] + subEnd[1]) * 0.5 - 0.004, (mid[2] + subEnd[2]) * 0.5], subEnd],
      [r0 * 0.42, r0 * 0.24, r0 * 0.09],
      4,
    );
  }
  return b.build();
}

/** A silver birch: slender bowed/forked white trunk with fine twigs and delicate flat leaf tufts. */
export function birchGeometry(seed: number): { trunk: THREE.BufferGeometry; canopy: THREE.BufferGeometry } {
  const trunk = makeBuilder();
  const canopy = makeBuilder();
  const segs = 14;
  const baseR = 1 / 58;
  const leanA = hash(seed * 11 + 3) * 2 * Math.PI;
  const leanX = Math.cos(leanA) * 0.032;
  const leanZ = Math.sin(leanA) * 0.032;
  const at = (t: number): V3 => [
    leanX * t ** 1.35 + 0.014 * Math.sin(t * 5.2 + seed * 4),
    -0.04 + t * 0.99,
    leanZ * t ** 1.35 + 0.014 * Math.cos(t * 4.4 + seed * 3),
  ];
  const spine: V3[] = [];
  const radii: number[] = [];
  for (let i = 0; i <= segs; i += 1) {
    const t = i / segs;
    spine.push(at(t));
    radii.push(baseR * (1 - 0.72 * t) * (1 + 0.3 * Math.exp(-t * 22)));
  }
  addTube(trunk, spine, radii, 10, (angle, t) => 1 + 0.045 * Math.sin(angle * 4 + t * 12 + seed));

  // Secondary ascending fork starting partway up.
  const forkT = 0.42 + 0.1 * hash(seed * 17);
  const forkBase = at(forkT);
  const forkA = leanA + Math.PI * (0.65 + 0.7 * hash(seed * 23));
  const fx = Math.cos(forkA);
  const fz = Math.sin(forkA);
  const forkEnd: V3 = [forkBase[0] + fx * 0.095, Math.min(0.95, forkBase[1] + 0.36), forkBase[2] + fz * 0.095];
  addTube(
    trunk,
    [
      forkBase,
      [forkBase[0] + fx * 0.045, forkBase[1] + 0.14, forkBase[2] + fz * 0.045],
      [forkBase[0] + fx * 0.075, forkBase[1] + 0.25, forkBase[2] + fz * 0.075],
      forkEnd,
    ],
    [baseR * 0.52, baseR * 0.36, baseR * 0.24, baseR * 0.11],
    7,
  );

  // Eight fine upper twigs with delicate flattened, drooping leaf tufts.
  const twigs = 8;
  for (let k = 0; k < twigs; k += 1) {
    const frac = k / twigs;
    const t = 0.5 + frac * 0.4;
    const origin = k % 3 === 1 ? [
      forkBase[0] + fx * 0.065 * frac,
      forkBase[1] + 0.21 * frac + 0.07,
      forkBase[2] + fz * 0.065 * frac,
    ] as V3 : at(t);
    const angle = k * 2.39996 + seed * 5.1;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const len = 0.06 + 0.048 * hash(seed * 13 + k * 7);
    const tip: V3 = [origin[0] + dx * len, Math.min(0.95, origin[1] + 0.065 + 0.04 * hash(seed + k)), origin[2] + dz * len];
    addTube(
      trunk,
      [origin, [(origin[0] + tip[0]) * 0.5, (origin[1] + tip[1]) * 0.5 + 0.015, (origin[2] + tip[2]) * 0.5], tip],
      [baseR * 0.2, baseR * 0.12, baseR * 0.05],
      5,
    );
    const r = 0.036 + 0.016 * hash(k + seed);
    addFoliageBlob(canopy, tip[0], tip[1] - 0.008, tip[2], r, r * 0.52, r, seed + k * 3.1, 1);
  }
  const top = at(0.95);
  addFoliageBlob(canopy, top[0], top[1], top[2], 0.044, 0.025, 0.044, seed + 41, 1);
  addFoliageBlob(canopy, forkEnd[0], forkEnd[1], forkEnd[2], 0.038, 0.022, 0.038, seed + 53, 1);

  return { trunk: trunk.build(), canopy: canopy.build() };
}

/**
 * A dense drooping fir of height 1: tapered visible trunk, thirteen overlapping
 * irregular tiers of arched, pitched boughs with lateral sub-twigs, and a dense
 * spire crown. Three subtle shape styles from `seed`. (~1,350–1,480 tris).
 */
export function firGeometry(seed: number): THREE.BufferGeometry {
  const b = makeBuilder();
  const variant = Math.abs(Math.round(seed)) % 3;
  const spanMul = variant === 1 ? 1.1 : variant === 2 ? 0.94 : 0.84;
  const droopMul = variant === 1 ? 1.12 : variant === 2 ? 0.98 : 1.05;
  const leanX = variant === 2 ? 0.014 : 0;
  const leanZ = variant === 2 ? -0.01 : 0;

  addTube(
    b,
    [[0, -0.05, 0], [leanX * 0.3, 0.28, leanZ * 0.3], [leanX * 0.7, 0.66, leanZ * 0.7], [leanX, 0.99, leanZ]],
    [0.02, 0.015, 0.009, 0.002],
    7,
  );

  // Dense multi-whorl spire crown instead of a floating diamond pyramid.
  for (let w = 0; w < 3; w += 1) {
    const wy = 0.915 + w * 0.025;
    const wr = 0.048 - w * 0.012;
    const count = 4;
    for (let k = 0; k < count; k += 1) {
      const a = (k / count) * 2 * Math.PI + w * 0.78 + seed;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const rx = -dz;
      const rz = dx;
      const n = norm3([dx * 0.65, 0.75, dz * 0.65]);
      b.flatTri(
        [leanX + dx * 0.003, wy + 0.026, leanZ + dz * 0.003],
        [leanX + dx * wr - rx * wr * 0.42, wy - wr * 0.52, leanZ + dz * wr - rz * wr * 0.42],
        [leanX + dx * wr + rx * wr * 0.42, wy - wr * 0.52, leanZ + dz * wr + rz * wr * 0.42],
        n,
      );
    }
  }
  for (let k = 0; k < 4; k += 1) {
    const a = (k / 4) * 2 * Math.PI + seed;
    const bA = ((k + 1) / 4) * 2 * Math.PI + seed;
    const m = (a + bA) * 0.5;
    b.flatTri(
      [leanX + Math.cos(a) * 0.015, 0.952, leanZ + Math.sin(a) * 0.015],
      [leanX + Math.cos(bA) * 0.015, 0.952, leanZ + Math.sin(bA) * 0.015],
      [leanX, 0.996, leanZ],
      [Math.cos(m) * 0.72, 0.68, Math.sin(m) * 0.72],
    );
  }

  // Thirteen overlapping drooping tiers with lateral sub-twigs.
  const tiers = 13;
  for (let tier = 0; tier < tiers; tier += 1) {
    const t = tier / (tiers - 1);
    const yBase = 0.1 + t * 0.84;
    const count = tier < 3 ? 7 : tier < 7 ? 6 : tier < 10 ? 5 : 4;
    const tierSpan = (0.235 * (1 - t) ** 0.78 + 0.036) * spanMul;
    const baseAngle = tier * 2.39996 + seed * 3.7;
    const cx = leanX * t;
    const cz = leanZ * t;
    for (let k = 0; k < count; k += 1) {
      const jitter = hash(seed * 13 + tier * 17 + k * 29);
      const angle = baseAngle + (k / count) * 2 * Math.PI + (jitter - 0.5) * 0.48;
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);
      const rx = -dz;
      const rz = dx;
      const reach = tierSpan * (0.74 + 0.46 * hash(seed * 19 + tier * 23 + k * 7));
      const y = yBase + (hash(seed * 31 + tier * 11 + k * 5) - 0.5) * 0.045;
      const droop = (0.28 + 0.16 * (1 - t)) * droopMul * (0.86 + 0.28 * jitter);
      const maxWidth = (0.26 + 0.1 * (1 - t)) * reach;

      const centerAt = (u: number): V3 => [
        cx + dx * reach * u,
        Math.max(-0.08, Math.min(0.992, y - droop * reach * u ** 1.25 + 0.035 * reach * u ** 3)),
        cz + dz * reach * u,
      ];
      const wingAt = (u: number, side: number, width: number): V3 => {
        const c = centerAt(u);
        const sag = 0.045 * reach * (0.4 + 0.6 * u) + 0.14 * width;
        return [c[0] + rx * width * side, Math.max(-0.1, c[1] - sag), c[2] + rz * width * side];
      };
      const upLeft = norm3([dx * 0.42 - rx * 0.56, 0.71, dz * 0.42 - rz * 0.56]);
      const upRight = norm3([dx * 0.42 + rx * 0.56, 0.71, dz * 0.42 + rz * 0.56]);

      // Two pitched lengthwise segments + drooping pointed tip.
      const u0 = 0.04;
      const u1 = 0.46;
      const u2 = 0.84;
      const w0 = maxWidth * 0.6;
      const w1 = maxWidth * 1.05;
      const w2 = maxWidth * 0.56;
      const c0 = centerAt(u0);
      const c1 = centerAt(u1);
      const c2 = centerAt(u2);
      const l0 = wingAt(u0, -1, w0);
      const l1 = wingAt(u1, -1, w1);
      const l2 = wingAt(u2, -1, w2);
      const r0 = wingAt(u0, 1, w0);
      const r1 = wingAt(u1, 1, w1);
      const r2 = wingAt(u2, 1, w2);
      const tip = centerAt(1.03);
      b.flatTri(c0, l0, l1, upLeft);
      b.flatTri(c0, l1, c1, upLeft);
      b.flatTri(c1, l1, l2, upLeft);
      b.flatTri(c1, l2, c2, upLeft);
      b.flatTri(c0, r1, r0, upRight);
      b.flatTri(c0, c1, r1, upRight);
      b.flatTri(c1, r2, r1, upRight);
      b.flatTri(c1, c2, r2, upRight);
      b.flatTri(c2, l2, tip, upLeft);
      b.flatTri(c2, tip, r2, upRight);

      // Two angled drooping lateral sub-twigs (±32°) breaking up horizontal slab edges.
      for (const side of [-1, 1] as const) {
        const subA = angle + side * 0.56;
        const sdx = Math.cos(subA);
        const sdz = Math.sin(subA);
        const srx = -sdz;
        const srz = sdx;
        const anchor = centerAt(0.38);
        const subLen = reach * 0.54;
        const subW = maxWidth * 0.42;
        const sTip: V3 = [
          anchor[0] + sdx * subLen,
          Math.max(-0.1, anchor[1] - droop * subLen * 1.15),
          anchor[2] + sdz * subLen,
        ];
        const sMid: V3 = [
          anchor[0] + sdx * subLen * 0.5,
          Math.max(-0.1, anchor[1] - droop * subLen * 0.45),
          anchor[2] + sdz * subLen * 0.5,
        ];
        const sLeft: V3 = [sMid[0] - srx * subW, sMid[1] - 0.14 * subW, sMid[2] - srz * subW];
        const sRight: V3 = [sMid[0] + srx * subW, sMid[1] - 0.14 * subW, sMid[2] + srz * subW];
        const sn = side < 0 ? upLeft : upRight;
        b.flatTri(anchor, sLeft, sTip, sn);
        b.flatTri(anchor, sTip, sRight, sn);
      }
    }
  }
  return b.build();
}

/** A broadleaf woodland tree (young oak / beech): gnarled forked trunk + soft organic cloud canopy. */
export function broadleafGeometry(seed: number): { trunk: THREE.BufferGeometry; canopy: THREE.BufferGeometry } {
  const trunk = makeBuilder();
  const canopy = makeBuilder();
  const baseR = 1 / 32;
  const spine: V3[] = [
    [0, -0.05, 0],
    [0.015 * Math.sin(seed * 3), 0.14, 0.015 * Math.cos(seed * 3)],
    [0.022 * Math.sin(seed * 5 + 1), 0.31, 0.02 * Math.cos(seed * 4 + 1)],
    [0.012 * Math.sin(seed * 2 + 2), 0.48, 0.01 * Math.cos(seed * 2 + 2)],
  ];
  addTube(
    trunk,
    spine,
    [baseR * 1.35, baseR * 0.94, baseR * 0.8, baseR * 0.62],
    10,
    (angle, t) => 1 + 0.24 * Math.exp(-t * 14) * (0.6 + 0.4 * Math.sin(angle * 4 + seed)),
  );

  // Four scaffold limbs spreading out to carry overlapping smooth foliage masses.
  const crownBase = spine[3];
  const limbs = 4;
  for (let k = 0; k < limbs; k += 1) {
    const a = (k / limbs) * 2 * Math.PI + seed * 2.1 + (hash(seed + k * 11) - 0.5) * 0.5;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const spread = 0.12 + 0.06 * hash(seed + k * 19);
    const rise = 0.2 + 0.11 * hash(seed + k * 23);
    const mid: V3 = [crownBase[0] + dx * spread * 0.55, crownBase[1] + rise * 0.48, crownBase[2] + dz * spread * 0.55];
    const end: V3 = [crownBase[0] + dx * spread, Math.min(0.84, crownBase[1] + rise), crownBase[2] + dz * spread];
    addTube(trunk, [crownBase, mid, end], [baseR * 0.46, baseR * 0.28, baseR * 0.15], 6);
    const r = 0.135 + 0.042 * hash(seed * 7 + k * 5);
    addFoliageBlob(canopy, end[0], end[1] + 0.02, end[2], r, r * 0.68, r, seed + k * 13, 2);
    addFoliageBlob(canopy, mid[0] + dx * 0.05, mid[1] + 0.04, mid[2] + dz * 0.05, r * 0.78, r * 0.54, r * 0.78, seed + k * 17 + 2, 2);
  }
  addFoliageBlob(canopy, crownBase[0], 0.84, crownBase[2], 0.17, 0.13, 0.17, seed + 71, 2);
  return { trunk: trunk.build(), canopy: canopy.build() };
}

/** A woodland fern rosette of 10 slender, arched, serrated fronds (y in [-0.02, ~0.95]). */
export function fernGeometry(seed: number): THREE.BufferGeometry {
  const b = makeBuilder();
  const fronds = 10;
  for (let k = 0; k < fronds; k += 1) {
    const a = (k / fronds) * 2 * Math.PI + (hash(seed * 13 + k * 7) - 0.5) * 0.42;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const rx = -dz;
    const rz = dx;
    const len = 0.72 + 0.34 * hash(seed * 17 + k * 11);
    const arch = 0.5 + 0.36 * hash(seed * 19 + k * 5);
    const maxW = 0.085 + 0.03 * hash(seed * 23 + k * 3);
    const segs = 6;
    const up = norm3([dx * 0.25, 0.94, dz * 0.25]);
    const spine = (u: number): V3 => [
      dx * len * u,
      Math.max(-0.02, Math.min(0.95, arch * Math.sin(u * Math.PI * 0.76) - 0.24 * u * u)),
      dz * len * u,
    ];
    for (let s = 0; s < segs; s += 1) {
      const u0 = s / segs;
      const u1 = (s + 1) / segs;
      const serrate0 = s % 2 === 1 ? 1.12 : 0.82;
      const serrate1 = (s + 1) % 2 === 1 ? 1.12 : 0.82;
      const w0 = maxW * Math.sin(Math.pow(u0, 0.65) * Math.PI) * serrate0;
      const w1 = maxW * Math.sin(Math.pow(u1, 0.65) * Math.PI) * serrate1;
      const c0 = spine(u0);
      const c1 = spine(u1);
      const l0: V3 = [c0[0] - rx * w0, c0[1] + 0.018 * w0, c0[2] - rz * w0];
      const l1: V3 = [c1[0] - rx * w1, c1[1] + 0.018 * w1, c1[2] - rz * w1];
      const r0: V3 = [c0[0] + rx * w0, c0[1] + 0.018 * w0, c0[2] + rz * w0];
      const r1: V3 = [c1[0] + rx * w1, c1[1] + 0.018 * w1, c1[2] + rz * w1];
      b.flatTri(c0, l0, l1, up);
      b.flatTri(c0, l1, c1, up);
      b.flatTri(c0, r1, r0, up);
      b.flatTri(c0, c1, r1, up);
    }
  }
  return b.build();
}

/** A short rooted tree stump with flared roots and an uneven cut top. */
export function stumpGeometry(seed: number): THREE.BufferGeometry {
  const b = makeBuilder();
  const sides = 12;
  const rings = 5;
  const verts: number[][] = [];
  for (let i = 0; i <= rings; i += 1) {
    const t = i / rings;
    const ring: number[] = [];
    for (let k = 0; k < sides; k += 1) {
      const a = (k / sides) * 2 * Math.PI;
      const rootFlare = Math.exp(-t * 4.5) * (0.45 + 0.35 * Math.max(0, Math.sin(a * 5 + seed * 4)));
      const r = (0.14 - 0.03 * t) * (1 + rootFlare);
      const topJagged = i === rings ? 0.035 * Math.sin(a * 2 + seed) + 0.02 * (hash(seed * 7 + k) - 0.5) : 0;
      const y = -0.06 + t * 0.48 + topJagged;
      ring.push(b.vertex(Math.cos(a) * r, y, Math.sin(a) * r, Math.cos(a), 0.15, Math.sin(a)));
    }
    verts.push(ring);
  }
  for (let i = 0; i < rings; i += 1) {
    for (let k = 0; k < sides; k += 1) {
      const kn = (k + 1) % sides;
      b.tri(verts[i][k], verts[i][kn], verts[i + 1][kn]);
      b.tri(verts[i][k], verts[i + 1][kn], verts[i + 1][k]);
    }
  }
  const topY = 0.42;
  const center = b.vertex(0, topY + 0.01, 0, 0, 1, 0);
  const topRing = verts[rings];
  for (let k = 0; k < sides; k += 1) {
    const kn = (k + 1) % sides;
    const a = b.positions[topRing[k] * 3];
    const ay = b.positions[topRing[k] * 3 + 1];
    const az = b.positions[topRing[k] * 3 + 2];
    const c = b.positions[topRing[kn] * 3];
    const cy = b.positions[topRing[kn] * 3 + 1];
    const cz = b.positions[topRing[kn] * 3 + 2];
    const ia = b.vertex(a, ay, az, 0, 1, 0);
    const ib = b.vertex(c, cy, cz, 0, 1, 0);
    b.tri(center, ia, ib);
  }
  return b.build();
}

/** A mossy fallen dead log resting along X (length ~1.0, radius ~0.085) with a broken stub. */
export function fallenLogGeometry(seed: number): THREE.BufferGeometry {
  const b = makeBuilder();
  const spine: V3[] = [];
  const radii: number[] = [];
  const segs = 12;
  for (let i = 0; i <= segs; i += 1) {
    const t = i / segs;
    const x = -0.5 + t;
    const z = 0.045 * Math.sin(t * Math.PI * 1.15 + seed);
    const y = 0.058 + 0.012 * Math.sin(t * Math.PI);
    spine.push([x, y, z]);
    radii.push(0.082 * (1 - 0.16 * t) * (i === 0 || i === segs ? 0.88 : 1));
  }
  addTube(b, spine, radii, 11, (angle, t) => 1 + 0.07 * Math.sin(angle * 5 + t * 9 + seed));
  // Cap both ends roughly.
  for (const end of [0, segs]) {
    const dir = end === 0 ? -1 : 1;
    const c = spine[end];
    const r = radii[end];
    const ci = b.vertex(c[0] + dir * 0.012, c[1], c[2], dir, 0.1, 0);
    for (let k = 0; k < 11; k += 1) {
      const a0 = (k / 11) * 2 * Math.PI;
      const a1 = ((k + 1) / 11) * 2 * Math.PI;
      const p0 = b.vertex(c[0], c[1] + Math.sin(a0) * r, c[2] + Math.cos(a0) * r, dir, 0.1, 0);
      const p1 = b.vertex(c[0], c[1] + Math.sin(a1) * r, c[2] + Math.cos(a1) * r, dir, 0.1, 0);
      if (dir > 0) b.tri(ci, p0, p1);
      else b.tri(ci, p1, p0);
    }
  }
  // One short broken branch stub sticking up-back.
  addTube(
    b,
    [[0.12, 0.095, 0.03], [0.18, 0.185, 0.085], [0.22, 0.255, 0.12]],
    [0.024, 0.017, 0.01],
    6,
  );
  return b.build();
}
