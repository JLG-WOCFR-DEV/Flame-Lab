/**
 * Erosion and discrete collapses (C53), as pure CPU formulas and a CPU mirror
 * of the GPU passes in FlameSolver.ts (`core/support-sum`, `core/collapse`,
 * `core/state-copy`, `core/solid-effective`).
 *
 * Visual effect only: a group falls when the wood left in its supports drops
 * below a fraction of the initial wood, without any mechanics. Everything is
 * decided on the GPU; the CPU only schedules the ticks from simulated time and
 * never reads a field back.
 *
 *   effective solid = occupancy, then debris of collapsed groups (max), then 0
 *                     for eroded wood (w ≤ erosionThreshold) and members of
 *                     collapsed groups.
 *   support sum     = Σ w over the support cells of a group still in the
 *                     solid, per z slice then over z (fixed order: the GPU
 *                     reduction is deterministic). A fallen group thus removes
 *                     the support it gave to another one: falls can cascade.
 *   collapse        = collapsed before, or sum < threshold × initial sum.
 */
import { rasterizeSolids, type SolidShape } from './solids.ts';
import { woodBoxOf, type WoodBox } from './solidFuel.ts';
import type { Vec3 } from './emitters.ts';
import type { GridSpec } from './gridSpec.ts';

/** Groups per recipe; also the width of the GPU state texture. */
export const MAX_COLLAPSE_GROUPS = 8;
/** Visual fall duration (simulated seconds) of a collapsed group. */
export const COLLAPSE_FALL_SECONDS = 0.8;

export interface CollapseGroup {
  readonly id: string;
  /** Tags of the solids that fall (SolidShape.tag). */
  readonly members: readonly string[];
  /** Tags of the solids whose remaining wood holds the group up. */
  readonly supports: readonly string[];
  /** Fraction of the initial support wood below which the group falls. */
  readonly threshold: number;
  /** Fall: rotation of `angle` radians around `axis` through `pivot`, plus a drop. */
  readonly pivot: Vec3;
  readonly axis: Vec3;
  readonly angle: number;
  readonly drop: number;
  /** Latent combustible solids on the floor, solid once the group has fallen. */
  readonly debris: readonly SolidShape[];
}

export interface CollapseLayout {
  /** Occupancy of the recipe solids (grid, 0…255), debris excluded. */
  readonly occupancy: Uint8Array;
  /** Wood box over every combustible cell, debris included. */
  readonly box: WoodBox;
  /**
   * Box cells, RGBA8: r member group + 1 (0 none), g support bit mask,
   * b debris group + 1 (0 none), a debris coverage (0…255).
   */
  readonly groups: Uint8Array;
  /** Initial support wood per group (sum of w0 over support cells, see supportSums). */
  readonly initialSupport: Float32Array;
  readonly groupCount: number;
}

const tagged = (solids: readonly SolidShape[], tags: readonly string[]) => solids.filter((solid) => solid.tag !== undefined && tags.includes(solid.tag));

/** CPU layout of a recipe's collapse groups (bounded by the grid and ≤ 8 groups). */
export function buildCollapseLayout(
  grid: GridSpec, solids: readonly SolidShape[], groups: readonly CollapseGroup[], woodLoad: number, candidateLimit = Infinity,
): CollapseLayout | null {
  if (groups.length > MAX_COLLAPSE_GROUPS) throw new RangeError(`Au plus ${MAX_COLLAPSE_GROUPS} groupes d'effondrement.`);
  const raster = (shapes: readonly SolidShape[]) => rasterizeSolids(grid, [0, 0, 0], shapes, candidateLimit);
  const occupancy = raster(solids);
  const debris = groups.map((group) => raster(group.debris));
  const combustible = raster(solids.filter((solid) => solid.combustible === true));
  for (const layer of debris) for (let i = 0; i < layer.length; i += 1) combustible[i] = Math.max(combustible[i], layer[i]);
  const box = woodBoxOf(grid.dims, combustible);
  if (!box) return null;
  const [nx, ny] = grid.dims;
  const [bx, by, bz] = box.dims;
  const toBox = (i: number) => {
    const x = i % nx, y = Math.floor(i / nx) % ny, z = Math.floor(i / (nx * ny));
    const lx = x - box.offset[0], ly = y - box.offset[1], lz = z - box.offset[2];
    return lx < 0 || ly < 0 || lz < 0 || lx >= bx || ly >= by || lz >= bz ? -1 : lx + bx * (ly + by * lz);
  };
  const data = new Uint8Array(bx * by * bz * 4);
  groups.forEach((group, g) => {
    const members = raster(tagged(solids, group.members));
    const supports = raster(tagged(solids, group.supports));
    for (let i = 0; i < members.length; i += 1) {
      const b = toBox(i);
      if (b < 0) continue;
      if (members[i] > 127 && data[b * 4] === 0) data[b * 4] = g + 1;
      if (supports[i] > 127) data[b * 4 + 1] |= 1 << g;
      if (debris[g][i] > 127 && data[b * 4 + 2] === 0) { data[b * 4 + 2] = g + 1; data[b * 4 + 3] = debris[g][i]; }
    }
  });
  // Initial wood as the GPU reset writes it: occupancy/255 × woodLoad on wood cells.
  const initialSupport = new Float32Array(MAX_COLLAPSE_GROUPS);
  const wood0 = new Float32Array(bx * by * bz);
  for (let i = 0; i < wood0.length; i += 1) if (box.occupancy[i] > 127) wood0[i] = Math.fround(box.occupancy[i] / 255 * woodLoad);
  const sums = supportSums(wood0, 1, box, data, () => true);
  initialSupport.set(sums);
  return { occupancy, box, groups: data, initialSupport, groupCount: groups.length };
}

/**
 * Σ w of the support cells of each group that are solid (`solid(box index)`):
 * per z slice (y outer, x inner), then over z, in float32 like the GPU passes.
 * `wood` holds `stride` floats per cell.
 */
export function supportSums(
  wood: Float32Array, stride: number, box: WoodBox, groups: Uint8Array, solid: (index: number) => boolean,
): Float32Array {
  const [bx, by, bz] = box.dims;
  const out = new Float32Array(MAX_COLLAPSE_GROUPS);
  const slice = new Float32Array(1);
  for (let g = 0; g < MAX_COLLAPSE_GROUPS; g += 1) {
    const total = new Float32Array(1);
    for (let z = 0; z < bz; z += 1) {
      slice[0] = 0;
      for (let y = 0; y < by; y += 1) for (let x = 0; x < bx; x += 1) {
        const i = x + bx * (y + by * z);
        if (((groups[i * 4 + 1] >> g) & 1) !== 0 && solid(i)) slice[0] += wood[i * stride];
      }
      total[0] += slice[0];
    }
    out[g] = total[0];
  }
  return out;
}

export interface GroupState {
  /** 1 once fallen (monotone until reset). */
  collapsed: number;
  /** Simulated time of the fall. */
  time: number;
}

/** `core/collapse` mirror: a group falls once, when its support wood is below the threshold. */
export function decideCollapse(
  previous: readonly GroupState[], sums: Float32Array, layout: CollapseLayout,
  groups: readonly CollapseGroup[], time: number,
): GroupState[] {
  return previous.map((state, g) => {
    if (state.collapsed > 0.5) return { ...state };
    const group = groups[g];
    const limit = group ? Math.fround(group.threshold * layout.initialSupport[g]) : -1;
    return layout.initialSupport[g] > 0 && sums[g] < limit ? { collapsed: 1, time } : { collapsed: 0, time: 0 };
  });
}

export const emptyGroupStates = (): GroupState[] => Array.from({ length: MAX_COLLAPSE_GROUPS }, () => ({ collapsed: 0, time: 0 }));

/**
 * `core/solid-effective` mirror on the whole grid, coverage 0…1: debris of
 * fallen groups added, eroded wood and fallen members removed.
 */
export function effectiveSolid(
  gridDims: readonly [number, number, number], layout: CollapseLayout, wood: Float32Array,
  states: readonly GroupState[], erosionThreshold: number,
): Float32Array {
  const [nx, ny, nz] = gridDims;
  const { offset, dims: [bx, by, bz], occupancy: init } = layout.box;
  const out = new Float32Array(nx * ny * nz);
  for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
    const i = x + nx * (y + ny * z);
    let value = layout.occupancy[i] / 255;
    const lx = x - offset[0], ly = y - offset[1], lz = z - offset[2];
    if (lx >= 0 && ly >= 0 && lz >= 0 && lx < bx && ly < by && lz < bz) {
      const b = lx + bx * (ly + by * lz);
      const member = layout.groups[b * 4], debris = layout.groups[b * 4 + 2];
      if (debris > 0 && states[debris - 1].collapsed > 0.5) value = Math.max(value, layout.groups[b * 4 + 3] / 255);
      const eroded = init[b] > 127 && wood[b * 4] <= erosionThreshold;
      if (eroded || (member > 0 && states[member - 1].collapsed > 0.5)) value = 0;
    }
    out[i] = value;
  }
  return out;
}

/** Debris heat floor after a fall: θ ≥ exp(−(t − fall)/cooling). */
export function debrisHeat(time: number, fallTime: number, cooling: number): number {
  return Math.exp(-Math.max(0, time - fallTime) / Math.max(cooling, 1e-6));
}

/** Fall progress 0…1 of a group, quadratic in time like a drop. */
export function fallProgress(time: number, state: GroupState): number {
  if (state.collapsed < 0.5) return 0;
  const t = Math.min(1, Math.max(0, (time - state.time) / COLLAPSE_FALL_SECONDS));
  return t * t;
}

/**
 * C209: when the pieces of a group land (rubble.ts), the air they push out carries ash along the ground and
 * makes the coals flare. `at`, `half`: the box where they land; `peak`: s after the fall.
 */
export interface CollapsePuff { readonly at: Vec3; readonly half: Vec3; readonly peak: number }
export const PUFF = {
  /** Lead over the peak, rise and fading time (s); softness of the box (m). */
  lead: 0.16, rise: 0.1, fade: 0.26, soft: 0.16,
  /** Per second at full strength: ash, gas of the coals, volume of air pushed out. */
  ash: 46, gas: 7, gust: 10,
} as const;

/** Strength of the puff in time, `since` seconds after the fall. */
export function puffTime(since: number, peak: number): number {
  const t = since - (peak - PUFF.lead);
  if (t <= 0) return 0;
  const x = Math.min(1, t / PUFF.rise);
  return x * x * (3 - 2 * x) * Math.exp(-Math.max(0, t - PUFF.rise) / PUFF.fade);
}

/** Strength of the puffs of the fallen groups at `p`. */
export function puffAt(p: Vec3, puffs: readonly CollapsePuff[], states: readonly GroupState[], time: number): number {
  return puffs.reduce((sum, puff, g) => {
    if (states[g].collapsed < 0.5) return sum;
    const d = Math.hypot(...[0, 1, 2].map((k) => Math.max(0, Math.abs(p[k] - puff.at[k]) - puff.half[k]))), x = Math.min(1, d / PUFF.soft);
    return sum + (1 - x * x * (3 - 2 * x)) * puffTime(time - states[g].time, puff.peak);
  }, 0);
}

/**
 * Boxes of the puffs of `groups` groups: low, around the places where the pieces of each one knock.
 * A group whose pieces never knock has an empty box that never blows.
 */
export function collapsePuffs(groups: number, knocks: readonly { group: number; point: Vec3; power: number }[], landing: readonly number[]): CollapsePuff[] {
  return Array.from({ length: groups }, (_, g) => {
    const mine = knocks.filter((knock) => knock.group === g), total = mine.reduce((sum, knock) => sum + knock.power, 0);
    if (total <= 0) return { at: [0, 0, 0], half: [0, 0, 0], peak: 1e9 };
    const mean = (f: (p: Vec3) => number) => mine.reduce((sum, knock) => sum + f(knock.point) * knock.power, 0) / total;
    const x = mean((p) => p[0]), z = mean((p) => p[2]);
    return { at: [x, 0.08, z], half: [Math.sqrt(mean((p) => (p[0] - x) ** 2)), 0.04, Math.sqrt(mean((p) => (p[2] - z) ** 2))], peak: landing[g] };
  });
}
