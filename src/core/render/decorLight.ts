/**
 * C125 — the fire lights its decor. CPU mirror of the compute kernels of
 * DecorLightField.ts and of the surface shading of FireFieldLight.ts. Look only
 * (VFX): the units are those of the raymarch emission, not a calibrated flux.
 *
 * The fields stay on the GPU; nothing is read back.
 *
 *   emission cell  (block of s³ fine cells)      ε̄ · chroma · escape, and the solid cover of the block
 *   cluster        (block of 4³ emission cells)  mean ε̄ and the luminance-weighted centre of what burns in it
 *   light list     (one, for the whole box)      the DECOR_LIGHT_LIST brightest clusters above a share of the brightest
 *   visibility     (per receiver and listed light) what the solids let through between the two
 *   receiver       (one per emission cell)       F = Σ_clusters ε̄_c · V_c · (v / r² + β · (1 − v) / max(r, r_b)²)   (fluence, RGB)
 *                                                    v: visibility through the solids; β = DECOR_LIGHT_BOUNCE, the
 *                                                    share of the hidden light that still arrives, by bounces, as if
 *                                                    from r_b = DECOR_LIGHT_BOUNCE_REACH cells away at least
 *                                                m = luminance-weighted mean direction to the VISIBLE light, |m| = k ∈ [0, 1]
 *                                                R = luminance-weighted mean distance to the light (metres)
 *   surface        E(n) = F · ((1 − k) / 4 + k · max(0, n · m̂))        Lambert radiance = albedo / π · E
 *
 * One point source, no occluder: k = 1 and E = P / r² · max(0, n · d̂), a point
 * light of intensity P. A field lit evenly from everywhere: k = 0 and E = F / 4,
 * the irradiance of an isotropic radiance. In between, a linear blend.
 *
 * Outside the simulated box (most of a room, the studio floor) the field is not
 * known. A receiver q of the box rebuilds one virtual source from what it sees:
 * s = q + m̂ · R. From it, F falls as R² / |p − s|² and the direction is p → s.
 * The surface first reads the nearest receiver of the box to place that source,
 * then reads the receiver where the segment from itself to the source enters
 * the box (decorEntryPoint): what reaches a far point of the floor is what left
 * the box toward it, over the logs, not what its nearest corner of the box
 * receives behind them. Continuous on the faces of the box, exact for a single
 * source.
 */
import { blackbodyChromaticityRec709, BLACKBODY_TEMPERATURE_MAX_K, BLACKBODY_TEMPERATURE_MIN_K } from '../../shared/blackbody.ts';
import { blackbodyLutCoordinate, emissionIntensity, type FlameRenderParams } from './flameShading.ts';

/** The longest axis of the box holds at most this many emission cells, whatever the grid tier. */
export const DECOR_LIGHT_MAX_CELLS = 32;
/** Emission cells per cluster edge. */
export const DECOR_LIGHT_CLUSTER = 4;
/** Stored ceiling of the mean emission and of the fluence (half-float textures). */
export const DECOR_LIGHT_MAX = 60000;
/** Mean cluster luminance under which a cluster lights nothing (never listed). */
export const DECOR_LIGHT_CLUSTER_FLOOR = 1e-4;
/**
 * Clusters the gather reads: the brightest ones, at most this many. Every
 * receiver marches toward each of them, so this bounds the cost of the gather
 * whatever the size of the fire (first version: every lit cluster, 44 for the
 * wood fire, 1.3 ms per frame in grid M).
 */
export const DECOR_LIGHT_LIST = 24;
/** A cluster dimmer than this share of the brightest one is not listed. */
export const DECOR_LIGHT_SHARE = 0.01;
/** A receiver is never closer to a light than this many emission cells (it may sit inside the flame). */
export const DECOR_LIGHT_MIN_DISTANCE = 1;
/** Component of a segment under which it is parallel to the cell faces of that axis (emission cells). */
export const DECOR_LIGHT_PARALLEL = 1e-6;
/** Parameter of a face that a parallel segment never reaches. */
export const DECOR_LIGHT_NEVER = 1e30;
/** Transmission under which the occlusion march stops. */
export const DECOR_LIGHT_OPAQUE = 0.004;
/**
 * A surface reads the field this many emission cells in front of itself, along
 * its normal: the trilinear footprint of the read then lies strictly on its own
 * side of an axis-aligned wall (cells from 0 to 3 cells away), so no value of
 * the far side of a wall, nor of a cell that holds the wall, is blended in.
 */
export const DECOR_LIGHT_NORMAL_BIAS = 1.5;
/**
 * Share of the light hidden from a receiver by solids that still reaches it,
 * as a stand-in for the bounces off the decor (none is traced). It has no
 * direction: it lowers k, so a fully hidden receiver gets β · F / 4 on every
 * normal, a twentieth of what the same surface would get facing the fire.
 * Direct light never crosses a wall; 0 here gives black shadows.
 */
export const DECOR_LIGHT_BOUNCE = 0.2;
/**
 * The bounced share never counts the light as closer than this many emission
 * cells: what reaches the back of a wall that touches the fire has first
 * crossed the room, it does not grow like the direct light at its foot.
 */
export const DECOR_LIGHT_BOUNCE_REACH = 12;
/** Rec. 709 luminance weights. */
export const DECOR_LIGHT_LUMA: readonly [number, number, number] = [0.2126, 0.7152, 0.0722];

type Vec3 = readonly [number, number, number];
type Dims = readonly [number, number, number];

/** Edge of an emission cell, in fine cells. Grid M (128 cells high): 4. */
export function decorLightBlock(dims: Dims): number {
  return Math.max(2, Math.ceil(Math.max(dims[0], dims[1], dims[2]) / DECOR_LIGHT_MAX_CELLS));
}

/** Emission cells along each axis; the last one may be partial (only the cells of the grid count). */
export function decorLightDims(dims: Dims, block = decorLightBlock(dims)): [number, number, number] {
  return [Math.ceil(dims[0] / block), Math.ceil(dims[1] / block), Math.ceil(dims[2] / block)];
}

/** Clusters along each axis. */
export function decorClusterDims(cellDims: Dims): [number, number, number] {
  return [Math.ceil(cellDims[0] / DECOR_LIGHT_CLUSTER), Math.ceil(cellDims[1] / DECOR_LIGHT_CLUSTER), Math.ceil(cellDims[2] / DECOR_LIGHT_CLUSTER)];
}

export const decorLuma = (rgb: Vec3): number => DECOR_LIGHT_LUMA[0] * rgb[0] + DECOR_LIGHT_LUMA[1] * rgb[1] + DECOR_LIGHT_LUMA[2] * rgb[2];

/**
 * Share of the light emitted in a block that leaves it, for a mean optical
 * thickness τ across the block: (1 − e^−τ) / τ, the same integral as one march
 * step. Thin flames give 1; a block of thick soot does not light as if it were
 * transparent.
 */
export function decorEscape(tau: number): number {
  const t = Math.max(tau, 0);
  return t > 1e-3 ? (1 - Math.exp(-t)) / t : 1 - t / 2;
}

/** One fine cell read by the emission kernel. */
export interface DecorFineCell { heat: number; soot: number; solid: number }

export interface DecorEmissionCell {
  /** Linear RGB mean emission coefficient of the block (radiance per metre), escape applied. */
  rgb: [number, number, number];
  /** Mean solid cover of the block, 0 … 1. */
  solid: number;
}

/**
 * Emission kernel: one block of fine cells (those inside the grid). The colour
 * is one blackbody look-up at the emission-weighted mean LUT coordinate. Solid
 * cells do not emit (the raymarch stops at them).
 */
export function decorEmissionCell(cells: readonly DecorFineCell[], blockWorld: number, params: FlameRenderParams): DecorEmissionCell {
  if (cells.length === 0) return { rgb: [0, 0, 0], solid: 0 };
  let emission = 0, weighted = 0, sigma = 0, solid = 0;
  for (const cell of cells) {
    const cover = Math.min(1, Math.max(0, cell.solid));
    const soot = Math.max(cell.soot, 0);
    const e = emissionIntensity(cell.heat, soot, params) * (1 - cover);
    emission += e;
    weighted += e * blackbodyLutCoordinate(cell.heat, params);
    sigma += params.sootExtinction * soot;
    solid += cover;
  }
  const n = cells.length;
  if (!(emission > 0)) return { rgb: [0, 0, 0], solid: solid / n };
  const kelvin = BLACKBODY_TEMPERATURE_MIN_K + (weighted / emission) * (BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K);
  const chroma = blackbodyChromaticityRec709(kelvin);
  const scale = (emission / n) * decorEscape((sigma / n) * blockWorld);
  return { rgb: [Math.min(DECOR_LIGHT_MAX, chroma[0] * scale), Math.min(DECOR_LIGHT_MAX, chroma[1] * scale), Math.min(DECOR_LIGHT_MAX, chroma[2] * scale)], solid: solid / n };
}

export interface DecorCluster {
  /** Mean emission over the DECOR_LIGHT_CLUSTER³ cells of the cluster (cells outside the grid count zero). */
  rgb: [number, number, number];
  /** Mean luminance of the same. */
  luma: number;
  /** Luminance-weighted centre, 0 … 1 inside the cluster (0.5 when nothing burns). */
  centre: [number, number, number];
}

/**
 * Cluster kernel. `cell(x, y, z)` returns the emission of a cell of the cluster
 * (0 ≤ x, y, z < DECOR_LIGHT_CLUSTER), or null outside the grid.
 */
export function decorCluster(cell: (x: number, y: number, z: number) => Vec3 | null): DecorCluster {
  const n = DECOR_LIGHT_CLUSTER;
  const sum = [0, 0, 0], centre = [0, 0, 0];
  let luma = 0;
  for (let z = 0; z < n; z += 1) for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) {
    const rgb = cell(x, y, z);
    if (!rgb) continue;
    const l = decorLuma(rgb);
    sum[0] += rgb[0]; sum[1] += rgb[1]; sum[2] += rgb[2];
    luma += l;
    centre[0] += l * (x + 0.5) / n; centre[1] += l * (y + 0.5) / n; centre[2] += l * (z + 0.5) / n;
  }
  const count = n ** 3;
  return {
    rgb: [sum[0] / count, sum[1] / count, sum[2] / count], luma: luma / count,
    centre: luma > 0 ? [centre[0] / luma, centre[1] / luma, centre[2] / luma] : [0.5, 0.5, 0.5],
  };
}

/**
 * Light list kernel: indices of the clusters that light the decor, brightest
 * first (ties: lowest index first). A cluster is listed when its luminance is
 * above DECOR_LIGHT_CLUSTER_FLOOR and above DECOR_LIGHT_SHARE of the brightest;
 * at most DECOR_LIGHT_LIST are kept.
 */
export function decorLightList(count: number, clusterAt: (index: number) => DecorCluster): number[] {
  let brightest = 0;
  for (let index = 0; index < count; index += 1) brightest = Math.max(brightest, clusterAt(index).luma);
  const floor = Math.max(brightest * DECOR_LIGHT_SHARE, DECOR_LIGHT_CLUSTER_FLOOR);
  const list: number[] = [];
  let previousLuma = Infinity, previousIndex = -1;
  for (let slot = 0; slot < DECOR_LIGHT_LIST; slot += 1) {
    let luma = -1, chosen = -1;
    for (let index = 0; index < count; index += 1) {
      const l = clusterAt(index).luma;
      const after = l < previousLuma || (l === previousLuma && index > previousIndex);
      if (after && l > floor && l > luma) { luma = l; chosen = index; }
    }
    if (chosen < 0) break;
    list.push(chosen);
    previousLuma = luma; previousIndex = chosen;
  }
  return list;
}

/**
 * C208: the flame as one ball of light, summed over the first `count` listed clusters. Emission cells
 * for the centre and the two deviations (sideways, upward), one cell of width of its own included.
 */
export function decorFlame(count: number, list: readonly number[], clusters: Dims, clusterAt: (index: number) => DecorCluster): { centre: [number, number, number]; power: [number, number, number]; side: number; up: number } {
  const power: [number, number, number] = [0, 0, 0], sum = [0, 0, 0], square = [0, 0, 0];
  let luma = 0;
  for (const index of list.slice(0, count)) {
    const cluster = clusterAt(index), cell = [index % clusters[0], Math.floor(index / clusters[0]) % clusters[1], Math.floor(index / (clusters[0] * clusters[1]))], l = decorLuma(cluster.rgb);
    luma += l;
    for (let a = 0; a < 3; a += 1) { const at = (cell[a] + cluster.centre[a]) * DECOR_LIGHT_CLUSTER; power[a] += cluster.rgb[a]; sum[a] += at * l; square[a] += at * at * l; }
  }
  const centre = sum.map((v) => v / Math.max(luma, 1e-20)) as [number, number, number];
  const spread = square.map((v, a) => Math.sqrt(Math.max(v / Math.max(luma, 1e-20) - centre[a] ** 2, 0) + 1 / 3));
  return { centre, power, side: (spread[0] + spread[2]) / 2, up: spread[1] };
}

/** Share of the light an emission cell lets through: a plane one fine cell thick across the block is opaque. */
export function decorCellTransmission(meanSolid: number, block: number): number {
  return 1 - Math.min(1, Math.max(0, meanSolid * block));
}

/**
 * Visibility of a light at `to` from a receiver at `from` (both in emission
 * cells). The walk visits EVERY cell the segment crosses, one after the other
 * (a grid traversal: at each step it enters the next cell through the nearest
 * face; ties go to x, then y, then z), so no opaque cell is stepped over,
 * whatever the direction. The receiver's own cell is read (a cell that holds a
 * wall is shaded by it), the cell that holds the light is not (a flame hugging
 * a log still lights). `solid(x, y, z)` is the mean solid cover of a cell.
 *
 * What it guarantees (tests of scripts/test-core-sim.mjs, blocks of 4 cells):
 * an axis-aligned wall one fine cell thick is never crossed; a wall at 45° is
 * never crossed from two fine cells along an axis (1.4 across); at one fine
 * cell, where it splits its cover between two blocks, at most a quarter of the
 * light gets through. The first kernel read one cell per layer of the dominant
 * axis and could pass between two samples: a 45° wall one cell thick let all
 * the light through, and it took six cells to stop it everywhere.
 */
export function decorVisibility(
  solid: (x: number, y: number, z: number) => number, from: Vec3, to: Vec3, cellDims: Dims, block: number,
): number {
  const cellOf = (p: readonly number[]) => p.map((v, axis) => Math.min(cellDims[axis] - 1, Math.max(0, Math.floor(v))));
  const cell = cellOf(from), source = cellOf(to);
  const delta = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const step = delta.map((v) => Math.sign(v));
  // Parameter (0 at the receiver, 1 at the light) at which the segment leaves the current cell along each axis.
  const next = delta.map((v, axis) => (Math.abs(v) > DECOR_LIGHT_PARALLEL ? (cell[axis] + (v > 0 ? 1 : 0) - from[axis]) / v : DECOR_LIGHT_NEVER));
  const span = delta.map((v) => (Math.abs(v) > DECOR_LIGHT_PARALLEL ? 1 / Math.abs(v) : DECOR_LIGHT_NEVER));
  const limit = Math.abs(source[0] - cell[0]) + Math.abs(source[1] - cell[1]) + Math.abs(source[2] - cell[2]) + 2;
  let visibility = 1;
  for (let i = 0; i < limit; i += 1) {
    if (cell[0] === source[0] && cell[1] === source[1] && cell[2] === source[2]) break;
    visibility *= decorCellTransmission(solid(cell[0], cell[1], cell[2]), block);
    if (visibility < DECOR_LIGHT_OPAQUE) return 0;
    const axis = next[0] <= next[1] && next[0] <= next[2] ? 0 : next[1] <= next[2] ? 1 : 2;
    if (next[axis] > 1) break; // the segment ends inside this cell
    cell[axis] += step[axis];
    next[axis] += span[axis];
  }
  return visibility;
}

export interface DecorReceiver {
  /** Fluence, linear RGB. */
  fluence: [number, number, number];
  /** Luminance-weighted mean unit direction to the light; its length is k. */
  direction: [number, number, number];
  /** Luminance-weighted mean distance to the light, metres. */
  distance: number;
}

/**
 * Gather kernel for the receiver at the centre of emission cell `cell`.
 * `clusterAt(index)` returns a cluster by linear index (x fastest); `list` is
 * the light list (decorLightList), built from the clusters when not given.
 */
export function decorGather(
  cell: Vec3, cellDims: Dims, block: number, cellSize: number,
  clusterAt: (index: number) => DecorCluster, solid: (x: number, y: number, z: number) => number,
  list?: readonly number[],
): DecorReceiver {
  const zero: DecorReceiver = { fluence: [0, 0, 0], direction: [0, 0, 0], distance: 0 };
  const clusters = decorClusterDims(cellDims), blockWorld = block * cellSize, n = DECOR_LIGHT_CLUSTER;
  const from: Vec3 = [cell[0] + 0.5, cell[1] + 0.5, cell[2] + 0.5];
  const fluence = [0, 0, 0], direction = [0, 0, 0];
  let luma = 0, distance = 0;
  for (const index of list ?? decorLightList(clusters[0] * clusters[1] * clusters[2], clusterAt)) {
    const cluster = clusterAt(index);
    const origin = [index % clusters[0], Math.floor(index / clusters[0]) % clusters[1], Math.floor(index / (clusters[0] * clusters[1]))];
    const to: Vec3 = [(origin[0] + cluster.centre[0]) * n, (origin[1] + cluster.centre[1]) * n, (origin[2] + cluster.centre[2]) * n];
    const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const length = Math.hypot(d[0], d[1], d[2]);
    const reach = Math.max(length, DECOR_LIGHT_MIN_DISTANCE);
    const visibility = decorVisibility(solid, from, to, cellDims, block);
    // ε̄ · V / r², V = n³ · blockWorld³ and r = reach · blockWorld; the hidden part arrives by bounces only.
    const far = Math.max(reach, DECOR_LIGHT_BOUNCE_REACH);
    const scale = n ** 3 * blockWorld * (visibility / (reach * reach) + DECOR_LIGHT_BOUNCE * (1 - visibility) / (far * far));
    const w: Vec3 = [cluster.rgb[0] * scale, cluster.rgb[1] * scale, cluster.rgb[2] * scale];
    const l = decorLuma(w);
    fluence[0] += w[0]; fluence[1] += w[1]; fluence[2] += w[2];
    luma += l;
    distance += l * reach * blockWorld;
    // Only the light that is seen has a direction.
    const seen = decorLuma(cluster.rgb) * n ** 3 * blockWorld / (reach * reach) * visibility;
    if (length > 1e-6) { direction[0] += seen * d[0] / length; direction[1] += seen * d[1] / length; direction[2] += seen * d[2] / length; }
  }
  if (!(luma > 0)) return zero;
  return {
    fluence: [Math.min(fluence[0], DECOR_LIGHT_MAX), Math.min(fluence[1], DECOR_LIGHT_MAX), Math.min(fluence[2], DECOR_LIGHT_MAX)],
    direction: [direction[0] / luma, direction[1] / luma, direction[2] / luma], distance: distance / luma,
  };
}

export interface DecorSurfaceLight {
  /** Irradiance of the directional part at normal incidence, linear RGB (the lighting model applies n · l). */
  direct: [number, number, number];
  /** Unit direction from the surface to the light, world space. */
  toLight: [number, number, number];
  /** Irradiance of the isotropic part, linear RGB. */
  ambient: [number, number, number];
}

/**
 * Surface kernel (FireFieldLight). `position` is the world point already moved
 * by the normal bias; `nearest` is the point of the box where the field was
 * read (decorFieldRead) and `sample` the field there. Inside the box the two
 * points are the same.
 */
export function decorSurfaceLight(sample: DecorReceiver, position: Vec3, nearest: Vec3, gain: number): DecorSurfaceLight {
  const m = sample.direction;
  const length = Math.hypot(m[0], m[1], m[2]);
  const k = Math.min(1, length);
  const unit: Vec3 = length > 1e-4 ? [m[0] / length, m[1] / length, m[2] / length] : [0, 1, 0];
  const outside = position[0] !== nearest[0] || position[1] !== nearest[1] || position[2] !== nearest[2];
  let toLight: [number, number, number] = [unit[0], unit[1], unit[2]];
  let falloff = 1;
  if (outside) {
    const v = [nearest[0] + unit[0] * sample.distance - position[0], nearest[1] + unit[1] * sample.distance - position[1],
      nearest[2] + unit[2] * sample.distance - position[2]];
    const r2 = Math.max(v[0] * v[0] + v[1] * v[1] + v[2] * v[2], 1e-8), r = Math.sqrt(r2);
    falloff = Math.min(1, sample.distance * sample.distance / r2);
    toLight = [v[0] / r, v[1] / r, v[2] / r];
  }
  const f = sample.fluence.map((value) => value * falloff * Math.max(gain, 0));
  return {
    direct: [f[0] * k, f[1] * k, f[2] * k], toLight,
    ambient: [f[0] * (1 - k) / 4, f[1] * (1 - k) / 4, f[2] * (1 - k) / 4],
  };
}

/**
 * Where the segment from `position` (outside the box) to `source` enters the
 * box [min, max] (the centres of its outer emission cells). `nearest` when the
 * segment misses the box or there is no source to aim at.
 */
export function decorEntryPoint(position: Vec3, source: Vec3, min: Vec3, max: Vec3, nearest: Vec3): [number, number, number] {
  let enter = -Infinity, exit = Infinity;
  const d = [source[0] - position[0], source[1] - position[1], source[2] - position[2]];
  for (let axis = 0; axis < 3; axis += 1) {
    const step = Math.abs(d[axis]) < 1e-6 ? 1e-6 : d[axis];
    const t0 = (min[axis] - position[axis]) / step, t1 = (max[axis] - position[axis]) / step;
    enter = Math.max(enter, Math.min(t0, t1));
    exit = Math.min(exit, Math.max(t0, t1));
  }
  if (!(enter <= exit) || !(enter >= 0) || !(enter <= 1)) return [nearest[0], nearest[1], nearest[2]];
  return [0, 1, 2].map((axis) => Math.min(max[axis], Math.max(min[axis], position[axis] + d[axis] * enter))) as [number, number, number];
}

/** World position of the virtual source a receiver at `at` rebuilds; null when it receives nothing. */
export function decorVirtualSource(sample: DecorReceiver, at: Vec3): [number, number, number] | null {
  const length = Math.hypot(sample.direction[0], sample.direction[1], sample.direction[2]);
  if (!(length > 1e-4) || !(sample.distance > 0)) return null;
  return [0, 1, 2].map((axis) => at[axis] + sample.direction[axis] / length * sample.distance) as [number, number, number];
}

/**
 * Field read of a surface point (already moved by the normal bias), world
 * space: inside the box, the field at the point; outside, the field where the
 * segment to the virtual source of the nearest receiver enters the box.
 * `read(point)` returns the field at a point of the box. Returns the sample and
 * the point it was read at, the inputs of decorSurfaceLight.
 */
export function decorFieldRead(
  position: Vec3, min: Vec3, max: Vec3, read: (point: Vec3) => DecorReceiver,
): { sample: DecorReceiver; at: [number, number, number] } {
  const nearest = [0, 1, 2].map((axis) => Math.min(max[axis], Math.max(min[axis], position[axis]))) as [number, number, number];
  const first = read(nearest);
  if (nearest[0] === position[0] && nearest[1] === position[1] && nearest[2] === position[2]) return { sample: first, at: nearest };
  const source = decorVirtualSource(first, nearest);
  if (!source) return { sample: first, at: nearest };
  const at = decorEntryPoint(position, source, min, max, nearest);
  return { sample: read(at), at };
}

/** Lambert irradiance of a surface of unit normal `normal` under a surface light. */
export function decorIrradiance(light: DecorSurfaceLight, normal: Vec3): [number, number, number] {
  const cos = Math.max(0, normal[0] * light.toLight[0] + normal[1] * light.toLight[1] + normal[2] * light.toLight[2]);
  return [light.direct[0] * cos + light.ambient[0], light.direct[1] * cos + light.ambient[1], light.direct[2] * cos + light.ambient[2]];
}
