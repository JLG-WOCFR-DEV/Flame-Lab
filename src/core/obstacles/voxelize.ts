/**
 * Worker-only CPU voxelisation. The bounded triangle/AABB SAT shell is adapted
 * from Flame Lab's src/volume/solidVoxelizer.ts (first-party, kept read-only).
 * Closed oriented meshes use centre scanlines instead of the legacy flood:
 * this avoids a full-cell dilation and handles solids clipped by the domain.
 * Open/non-manifold/inconsistently oriented meshes keep only their SAT shell.
 * Static, approximate visual occupancy; no cut cells, SDF or moving walls.
 */
import { OBSTACLE_LIMITS as LIMIT, validateObstacleGrid, type ObstacleMeshSnapshot, type ObstacleRequest } from './contracts.ts';

type V3 = readonly [number, number, number];
interface Budget { candidates: number; hits: number; writes: number }
interface Hit { x: number; direction: number }

function spend(budget: Budget, key: keyof Budget, amount: number): void {
  budget[key] += amount;
  const limit = key === 'candidates' ? LIMIT.candidateTests : key === 'hits' ? LIMIT.scanlineHits : LIMIT.voxelWrites;
  if (budget[key] > limit) throw new RangeError(`Budget obstacle dépassé (${key} : limite ${limit}). Simplifier le modèle ou la grille.`);
}

function toGrid(mesh: ObstacleMeshSnapshot, origin: V3, h: number): Float64Array {
  const { triangles, matrixWorld: m } = mesh;
  if (!(triangles instanceof Float64Array) || triangles.length % 9 !== 0
    || m.length !== 16 || !m.every(Number.isFinite) || m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1) {
    throw new TypeError('Snapshot obstacle invalide.');
  }
  const out = new Float64Array(triangles.length);
  for (let i = 0; i < triangles.length; i += 3) {
    const x = triangles[i], y = triangles[i + 1], z = triangles[i + 2];
    out[i] = (m[0] * x + m[4] * y + m[8] * z + m[12] - origin[0]) / h;
    out[i + 1] = (m[1] * x + m[5] * y + m[9] * z + m[13] - origin[1]) / h;
    out[i + 2] = (m[2] * x + m[6] * y + m[10] * z + m[14] - origin[2]) / h;
    // Bounds both arithmetic precision and the welding keys below.
    if (![out[i], out[i + 1], out[i + 2]].every((n) => Number.isFinite(n) && Math.abs(n) <= 10_000_000)) {
      throw new RangeError('Coordonnées obstacle non finies ou trop éloignées du domaine.');
    }
  }
  return out;
}

function normal(t: Float64Array, o: number): V3 {
  const ax = t[o + 3] - t[o], ay = t[o + 4] - t[o + 1], az = t[o + 5] - t[o + 2];
  const bx = t[o + 6] - t[o], by = t[o + 7] - t[o + 1], bz = t[o + 8] - t[o + 2];
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
}

/** Weld seams at 1e-6 cell precision; require two opposite uses per edge. */
function topology(t: Float64Array): { offsets: number[]; closed: boolean } {
  const vertices = new Map<string, number>();
  const edges = new Map<string, { count: number; orientation: number }>();
  const offsets: number[] = [];
  const vertex = (i: number) => {
    const key = `${Math.round(t[i] * 1e6)},${Math.round(t[i + 1] * 1e6)},${Math.round(t[i + 2] * 1e6)}`;
    let id = vertices.get(key);
    if (id === undefined) { id = vertices.size; vertices.set(key, id); }
    return id;
  };
  for (let o = 0; o < t.length; o += 9) {
    const n = normal(t, o);
    if (Math.hypot(...n) <= 1e-12) continue; // degenerate poles/triangles have no volume or shell
    const ids = [vertex(o), vertex(o + 3), vertex(o + 6)];
    if (new Set(ids).size < 3) continue;
    offsets.push(o);
    for (let k = 0; k < 3; k += 1) {
      const a = ids[k], b = ids[(k + 1) % 3];
      const key = a < b ? `${a}/${b}` : `${b}/${a}`;
      const edge = edges.get(key) ?? { count: 0, orientation: 0 };
      edge.count += 1;
      edge.orientation += a < b ? 1 : -1;
      edges.set(key, edge);
    }
  }
  return { offsets, closed: edges.size > 0 && [...edges.values()].every((e) => e.count === 2 && e.orientation === 0) };
}

const edge2 = (ay: number, az: number, by: number, bz: number, y: number, z: number) => (by - ay) * (z - az) - (bz - az) * (y - ay);
const topLeft = (ay: number, az: number, by: number, bz: number) => bz > az || (bz === az && by < ay);
const edgeInside = (edge: number, inclusive: boolean) => edge > 1e-9 || (edge >= -1e-9 && inclusive);

function fillClosed(t: Float64Array, offsets: readonly number[], dims: V3, mask: Uint8Array, budget: Budget): void {
  const [nx, ny, nz] = dims;
  const rows = new Map<number, Hit[]>();
  for (const o of offsets) {
    let b = o + 3, c = o + 6;
    const signedArea = edge2(t[o + 1], t[o + 2], t[b + 1], t[b + 2], t[c + 1], t[c + 2]);
    if (Math.abs(signedArea) <= 1e-12) continue; // parallel to the scanline
    if (signedArea < 0) [b, c] = [c, b];
    const area = Math.abs(signedArea);
    const minY = Math.max(0, Math.ceil(Math.min(t[o + 1], t[b + 1], t[c + 1]) - 0.5));
    const maxY = Math.min(ny - 1, Math.floor(Math.max(t[o + 1], t[b + 1], t[c + 1]) - 0.5));
    const minZ = Math.max(0, Math.ceil(Math.min(t[o + 2], t[b + 2], t[c + 2]) - 0.5));
    const maxZ = Math.min(nz - 1, Math.floor(Math.max(t[o + 2], t[b + 2], t[c + 2]) - 0.5));
    if (minY > maxY || minZ > maxZ) continue;
    spend(budget, 'candidates', (maxY - minY + 1) * (maxZ - minZ + 1));
    const inclusive = [topLeft(t[b + 1], t[b + 2], t[c + 1], t[c + 2]),
      topLeft(t[c + 1], t[c + 2], t[o + 1], t[o + 2]), topLeft(t[o + 1], t[o + 2], t[b + 1], t[b + 2])];
    for (let z = minZ; z <= maxZ; z += 1) for (let y = minY; y <= maxY; y += 1) {
      const u = edge2(t[b + 1], t[b + 2], t[c + 1], t[c + 2], y + 0.5, z + 0.5);
      const v = edge2(t[c + 1], t[c + 2], t[o + 1], t[o + 2], y + 0.5, z + 0.5);
      const w = edge2(t[o + 1], t[o + 2], t[b + 1], t[b + 2], y + 0.5, z + 0.5);
      if (!edgeInside(u, inclusive[0]) || !edgeInside(v, inclusive[1]) || !edgeInside(w, inclusive[2])) continue;
      spend(budget, 'hits', 1);
      const row = y + ny * z;
      const hits = rows.get(row) ?? [];
      hits.push({ x: (u * t[o] + v * t[b] + w * t[c]) / area, direction: Math.sign(signedArea) });
      rows.set(row, hits);
    }
  }
  // Non-zero winding: overlapping outward-oriented components form a union.
  // Separate meshes are OR-ed too. Opposite winding supports authored cavities.
  for (const [row, hits] of rows) {
    hits.sort((a, b) => a.x - b.x);
    let winding = 0, previous = 0;
    for (const hit of hits) {
      if (winding !== 0) {
        const start = Math.max(0, Math.min(nx, Math.ceil(previous - 0.5)));
        const end = Math.max(0, Math.min(nx, Math.ceil(hit.x - 0.5)));
        spend(budget, 'writes', end - start);
        mask.fill(255, nx * row + start, nx * row + end);
      }
      winding += hit.direction;
      previous = hit.x;
    }
    if (winding !== 0) throw new Error('Scanline obstacle incohérente : aucun masque partiel appliqué.');
  }
}

/** Separating-axis test adapted from legacy triangleIntersectsUnitVoxel. */
function overlapsVoxel(t: Float64Array, o: number, x: number, y: number, z: number): boolean {
  const a: V3 = [t[o] - x - 0.5, t[o + 1] - y - 0.5, t[o + 2] - z - 0.5];
  const b: V3 = [t[o + 3] - x - 0.5, t[o + 4] - y - 0.5, t[o + 5] - z - 0.5];
  const c: V3 = [t[o + 6] - x - 0.5, t[o + 7] - y - 0.5, t[o + 8] - z - 0.5];
  const overlap = (dx: number, dy: number, dz: number) => {
    const p = [a[0] * dx + a[1] * dy + a[2] * dz, b[0] * dx + b[1] * dy + b[2] * dz, c[0] * dx + c[1] * dy + c[2] * dz];
    const radius = 0.500001 * (Math.abs(dx) + Math.abs(dy) + Math.abs(dz));
    return Math.min(...p) <= radius && Math.max(...p) >= -radius;
  };
  if (!overlap(1, 0, 0) || !overlap(0, 1, 0) || !overlap(0, 0, 1)) return false;
  for (const [p, q] of [[a, b], [b, c], [c, a]]) {
    const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2];
    if (!overlap(0, dz, -dy) || !overlap(-dz, 0, dx) || !overlap(dy, -dx, 0)) return false;
  }
  return overlap(...normal(t, o));
}

function markShell(t: Float64Array, offsets: readonly number[], dims: V3, mask: Uint8Array, budget: Budget): void {
  const [nx, ny] = dims;
  // Preflight the whole shell before the expensive SAT loop.
  const boxes = offsets.map((o) => {
    const lo = [0, 1, 2].map((axis) => Math.max(0, Math.floor(Math.min(t[o + axis], t[o + 3 + axis], t[o + 6 + axis]) - 1e-7)));
    const hi = [0, 1, 2].map((axis) => Math.min(dims[axis] - 1, Math.floor(Math.max(t[o + axis], t[o + 3 + axis], t[o + 6 + axis]) + 1e-7)));
    if (lo.some((value, i) => value > hi[i])) return null;
    spend(budget, 'candidates', (hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1));
    return { o, lo, hi };
  });
  for (const box of boxes) {
    if (!box) continue;
    const { o, lo, hi } = box;
    for (let z = lo[2]; z <= hi[2]; z += 1) for (let y = lo[1]; y <= hi[1]; y += 1) for (let x = lo[0]; x <= hi[0]; x += 1) {
      if (overlapsVoxel(t, o, x, y, z)) {
        spend(budget, 'writes', 1);
        mask[x + nx * (y + ny * z)] = 255;
      }
    }
  }
}

/** Internal Worker entry, exported only for CPU oracles/cost-bound tests. */
export function voxelizeObstacles(request: ObstacleRequest): Uint8Array {
  const { grid, floorCenter, meshes } = request;
  validateObstacleGrid(grid, floorCenter);
  if (meshes.length > LIMIT.meshes) throw new RangeError('Limite de meshes obstacles dépassée.');
  const triangleCount = meshes.reduce((sum, mesh) => sum + mesh.triangles.length / 9, 0);
  if (!Number.isSafeInteger(triangleCount) || triangleCount > LIMIT.triangles) throw new RangeError('Limite de triangles obstacles dépassée.');
  const origin: V3 = [floorCenter[0] - grid.worldSize[0] / 2, floorCenter[1], floorCenter[2] - grid.worldSize[2] / 2];
  const mask = new Uint8Array(grid.cellCount);
  const budget: Budget = { candidates: 0, hits: 0, writes: 0 };
  for (const mesh of meshes) {
    const triangles = toGrid(mesh, origin, grid.cellSize);
    const { offsets, closed } = topology(triangles);
    if (closed) fillClosed(triangles, offsets, grid.dims, mask, budget);
    else markShell(triangles, offsets, grid.dims, mask, budget);
  }
  return mask;
}
