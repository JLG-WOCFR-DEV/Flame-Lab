/**
 * Cell-centred geometric multigrid for the Flame Core v2 pressure Poisson
 * problem ∇²q = rhs on a cubic-cell grid. This module is:
 *   1. the level planner shared with the GPU solver;
 *   2. a CPU reference of the exact GPU V-cycle (same smoother, same
 *      boundary rules, same transfer operators, same sweep parity), used by
 *      tests to bound the per-cycle convergence factor.
 *
 * Boundaries: the floor (y = −½) is a wall (Neumann). The top and the four
 * sides are open (Dirichlet q = 0 on the face) unless flagged otherwise.
 * Fully solid cells (fraction ≥ SOLID_CELL) hold q = 0; faces between c and
 * n carry β = 1 − max(s_c, s_n), binary on the fine level and fractional on
 * coarse levels where s is the child mean.
 *
 * Discrete operator for cell c:
 *   (L q)_c = (Σ β_n q_n − D q_c) / h²
 * D = Σ β_n plus 2 per open-boundary face (ghost value −q_c puts q = 0
 * exactly on the face, so the boundary sits at the same place on every
 * level); walls count 0 (Neumann). Prolongation uses the same ghosts.
 */

export const MULTIGRID_METHOD_ID = 'flame-core-cell-centred-vcycle-wjacobi-v1' as const;

export type Dims = readonly [number, number, number];

export interface MultigridLevel {
  readonly dims: Dims;
  /** Cell edge relative to the finest level (1, 2, 4…). */
  readonly spacingScale: number;
  readonly cellCount: number;
}

export interface BoundaryFlags {
  /** 1 = open (Dirichlet 0), 0 = wall. */
  readonly topOpen: 0 | 1;
  readonly sidesOpen: 0 | 1;
}

export interface VCycleSchedule {
  readonly preSmooth: number;
  /** Must be odd: prolongation writes B, smoothing must end in A. */
  readonly postSmooth: number;
  /** Must be even: the coarsest solve starts and ends in A. */
  readonly coarseSmooth: number;
  readonly omega: number;
}

export const DEFAULT_VCYCLE: VCycleSchedule = {
  preSmooth: 2,
  postSmooth: 1,
  coarseSmooth: 16,
  omega: 6 / 7,
};

/** Halve while every dimension stays even and the coarse grid keeps ≥ `minCells` per axis. */
export function planMultigridLevels(dims: Dims, maxLevels = 8, minCells = 1): MultigridLevel[] {
  const levels: MultigridLevel[] = [];
  let current: [number, number, number] = [dims[0], dims[1], dims[2]];
  let scale = 1;
  for (;;) {
    levels.push({ dims: current, spacingScale: scale, cellCount: current[0] * current[1] * current[2] });
    if (levels.length >= maxLevels) break;
    const canHalve = current.every((n) => n % 2 === 0 && n / 2 >= minCells);
    if (!canHalve) break;
    current = [current[0] / 2, current[1] / 2, current[2] / 2];
    scale *= 2;
  }
  return levels;
}

export function validateSchedule(schedule: VCycleSchedule): void {
  if (schedule.preSmooth % 2 !== 0) throw new RangeError('preSmooth doit être pair.');
  if (schedule.postSmooth % 2 !== 1) throw new RangeError('postSmooth doit être impair.');
  if (schedule.coarseSmooth % 2 !== 0) throw new RangeError('coarseSmooth doit être pair.');
  if (!(schedule.omega > 0 && schedule.omega <= 1)) throw new RangeError('omega hors ]0, 1].');
}

/**
 * Even number of Jacobi sweeps for the coarsest level: three times its
 * largest dimension, within [2, cap]. A 1×2×1 level gets 6 (M/L/XL tiers),
 * 3×6×3 (S) and 8×5×4 (wide jet domains) keep the cap. Each sweep is one GPU
 * dispatch. Known limit: closed-side (chimney) domains whose coarsest level
 * stays large converge slowly (≈0.7 per cycle) whatever the sweep count.
 */
export function coarseSweepsFor(dims: Dims, cap = DEFAULT_VCYCLE.coarseSmooth): number {
  const wanted = 3 * Math.max(dims[0], dims[1], dims[2]);
  const even = Math.ceil(wanted / 2) * 2;
  return Math.min(Math.max(2, even), Math.max(2, cap - (cap % 2)));
}

/** Number of compute dispatches one GPU V-cycle encodes. */
export function vCycleDispatchCount(levelCount: number, schedule: VCycleSchedule): number {
  const perLevel = schedule.preSmooth + 1 /* residual */ + 1 /* restrict */ + 1 /* prolong */ + schedule.postSmooth;
  return (levelCount - 1) * perLevel + schedule.coarseSmooth;
}

// ---------------------------------------------------------------------------
// CPU reference
// ---------------------------------------------------------------------------

export interface CpuLevelState {
  readonly level: MultigridLevel;
  readonly a: Float32Array;
  readonly b: Float32Array;
  readonly rhs: Float32Array;
  /** 0 fluid … 1 solid; coarse levels hold the child mean. */
  readonly solid: Float32Array;
}

/** A cell is fully solid (excluded) at or above this fraction. */
export const SOLID_CELL = 0.999;

const index3 = (dims: Dims, x: number, y: number, z: number) => x + dims[0] * (y + dims[1] * z);

const NEIGHBOURS: readonly (readonly [number, number, number])[] = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
];

/** Diagonal and off-diagonal contribution of one neighbour (GPU mirror). */
function neighbourTerm(
  state: CpuLevelState,
  q: Float32Array,
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  dz: number,
  flags: BoundaryFlags,
  emptyDomain = false,
): { diagonal: number; sum: number } {
  const { dims } = state.level;
  const nx = x + dx;
  const ny = y + dy;
  const nz = z + dz;
  if (ny < 0) return { diagonal: 0, sum: 0 };
  if (ny >= dims[1]) return { diagonal: 2 * flags.topOpen, sum: 0 };
  if (nx < 0 || nx >= dims[0] || nz < 0 || nz >= dims[2]) return { diagonal: 2 * flags.sidesOpen, sum: 0 };
  const n = index3(dims, nx, ny, nz);
  // Face coefficient: fluid fraction of the more solid side. Binary on the
  // fine level, fractional on coarse levels (child mean) so the coarse
  // operator sees partially blocked faces instead of a thresholded shape.
  const beta = emptyDomain ? 1 : 1 - Math.max(state.solid[n], state.solid[index3(dims, x, y, z)]);
  return { diagonal: beta, sum: beta * q[n] };
}

export function createCpuHierarchy(dims: Dims, solidFine?: Float32Array): CpuLevelState[] {
  const levels = planMultigridLevels(dims);
  const states = levels.map((level) => ({
    level,
    a: new Float32Array(level.cellCount),
    b: new Float32Array(level.cellCount),
    rhs: new Float32Array(level.cellCount),
    solid: new Float32Array(level.cellCount),
  }));
  if (solidFine) states[0].solid.set(solidFine);
  for (let l = 1; l < states.length; l += 1) restrictSolid(states[l - 1], states[l]);
  return states;
}

function restrictSolid(fine: CpuLevelState, coarse: CpuLevelState): void {
  const [cx, cy, cz] = coarse.level.dims;
  for (let z = 0; z < cz; z += 1) for (let y = 0; y < cy; y += 1) for (let x = 0; x < cx; x += 1) {
    let sum = 0;
    for (let o = 0; o < 8; o += 1) {
      sum += fine.solid[index3(fine.level.dims, 2 * x + (o & 1), 2 * y + ((o >> 1) & 1), 2 * z + ((o >> 2) & 1))];
    }
    coarse.solid[index3(coarse.level.dims, x, y, z)] = sum / 8;
  }
}

/** One weighted-Jacobi sweep src → dst. `h` is the level cell edge. */
export function smoothCpu(
  state: CpuLevelState,
  src: Float32Array,
  dst: Float32Array,
  h: number,
  omega: number,
  flags: BoundaryFlags,
  emptyDomain = false,
): void {
  const [nx, ny, nz] = state.level.dims;
  const h2 = h * h;
  for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
    const c = index3(state.level.dims, x, y, z);
    if (state.solid[c] >= SOLID_CELL) { dst[c] = 0; continue; }
    let sum = 0;
    let diagonal = 0;
    for (const [dx, dy, dz] of NEIGHBOURS) {
      const term = neighbourTerm(state, src, x, y, z, dx, dy, dz, flags, emptyDomain);
      sum += term.sum;
      diagonal += term.diagonal;
    }
    if (diagonal < 1e-6) { dst[c] = 0; continue; }
    const jacobi = (sum - h2 * state.rhs[c]) / diagonal;
    dst[c] = (1 - omega) * src[c] + omega * jacobi;
  }
}

/** Residual rhs − L q written into `out`. */
export function residualCpu(
  state: CpuLevelState,
  q: Float32Array,
  out: Float32Array,
  h: number,
  flags: BoundaryFlags,
  emptyDomain = false,
): void {
  const [nx, ny, nz] = state.level.dims;
  const inverseH2 = 1 / (h * h);
  for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
    const c = index3(state.level.dims, x, y, z);
    if (state.solid[c] >= SOLID_CELL) { out[c] = 0; continue; }
    let sum = 0;
    let diagonal = 0;
    for (const [dx, dy, dz] of NEIGHBOURS) {
      const term = neighbourTerm(state, q, x, y, z, dx, dy, dz, flags, emptyDomain);
      sum += term.sum;
      diagonal += term.diagonal;
    }
    out[c] = state.rhs[c] - (sum - diagonal * q[c]) * inverseH2;
  }
}

/** Coarse rhs = mean of the eight child residuals; coarse A cleared. */
function restrictCpu(fine: CpuLevelState, residual: Float32Array, coarse: CpuLevelState): void {
  const [cx, cy, cz] = coarse.level.dims;
  for (let z = 0; z < cz; z += 1) for (let y = 0; y < cy; y += 1) for (let x = 0; x < cx; x += 1) {
    let sum = 0;
    for (let o = 0; o < 8; o += 1) {
      sum += residual[index3(fine.level.dims, 2 * x + (o & 1), 2 * y + ((o >> 1) & 1), 2 * z + ((o >> 2) & 1))];
    }
    const c = index3(coarse.level.dims, x, y, z);
    coarse.rhs[c] = sum / 8;
    coarse.a[c] = 0;
  }
}

/**
 * Trilinear sample of a cell-centred coarse field at fine cell (x, y, z).
 * Taps outside the grid use the boundary ghost: −e beyond an open face
 * (Dirichlet on the face), +e beyond a wall (Neumann).
 */
export function prolongSample(
  coarse: Float32Array,
  dims: Dims,
  x: number,
  y: number,
  z: number,
  flags: BoundaryFlags,
): number {
  const px = (x + 0.5) / 2 - 0.5;
  const py = (y + 0.5) / 2 - 0.5;
  const pz = (z + 0.5) / 2 - 0.5;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const z0 = Math.floor(pz);
  const fx = px - x0;
  const fy = py - y0;
  const fz = pz - z0;
  const at = (i: number, j: number, k: number) => {
    let sign = 1;
    if (j < 0) j = 0; // floor wall: mirror
    if (j >= dims[1]) { j = dims[1] - 1; if (flags.topOpen) sign = -sign; }
    if (i < 0 || i >= dims[0]) { i = Math.min(Math.max(i, 0), dims[0] - 1); if (flags.sidesOpen) sign = -sign; }
    if (k < 0 || k >= dims[2]) { k = Math.min(Math.max(k, 0), dims[2] - 1); if (flags.sidesOpen) sign = -sign; }
    return sign * coarse[index3(dims, i, j, k)];
  };
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  return lerp(
    lerp(lerp(at(x0, y0, z0), at(x0 + 1, y0, z0), fx), lerp(at(x0, y0 + 1, z0), at(x0 + 1, y0 + 1, z0), fx), fy),
    lerp(lerp(at(x0, y0, z0 + 1), at(x0 + 1, y0, z0 + 1), fx), lerp(at(x0, y0 + 1, z0 + 1), at(x0 + 1, y0 + 1, z0 + 1), fx), fy),
    fz,
  );
}

function prolongCpu(fine: CpuLevelState, coarse: CpuLevelState, flags: BoundaryFlags): void {
  const [nx, ny, nz] = fine.level.dims;
  for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
    const c = index3(fine.level.dims, x, y, z);
    fine.b[c] = fine.solid[c] >= SOLID_CELL ? 0 : fine.a[c] + prolongSample(coarse.a, coarse.level.dims, x, y, z, flags);
  }
}

/**
 * One V-cycle on the CPU hierarchy, solution in states[0].a, rhs in
 * states[0].rhs. Mirrors FlameSolver.encodePressure() pass by pass.
 */
export function vCycleCpu(
  states: CpuLevelState[],
  h0: number,
  flags: BoundaryFlags,
  schedule: VCycleSchedule = DEFAULT_VCYCLE,
): void {
  validateSchedule(schedule);
  const last = states.length - 1;
  const sweep = (state: CpuLevelState, count: number, startInA: boolean) => {
    const h = h0 * state.level.spacingScale;
    let inA = startInA;
    for (let i = 0; i < count; i += 1) {
      if (inA) smoothCpu(state, state.a, state.b, h, schedule.omega, flags);
      else smoothCpu(state, state.b, state.a, h, schedule.omega, flags);
      inA = !inA;
    }
  };
  for (let l = 0; l < last; l += 1) {
    const state = states[l];
    sweep(state, schedule.preSmooth, true);
    residualCpu(state, state.a, state.b, h0 * state.level.spacingScale, flags);
    restrictCpu(state, state.b, states[l + 1]);
  }
  sweep(states[last], coarseSweepsFor(states[last].level.dims, schedule.coarseSmooth), true);
  for (let l = last - 1; l >= 0; l -= 1) {
    prolongCpu(states[l], states[l + 1], flags);
    sweep(states[l], schedule.postSmooth, false);
  }
}

/** Root-mean-square of the fine residual (fluid cells only). */
export function residualRms(states: CpuLevelState[], h0: number, flags: BoundaryFlags): number {
  const state = states[0];
  const scratch = new Float32Array(state.level.cellCount);
  residualCpu(state, state.a, scratch, h0, flags);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < scratch.length; i += 1) {
    if (state.solid[i] >= SOLID_CELL) continue;
    sum += scratch[i] * scratch[i];
    count += 1;
  }
  return Math.sqrt(sum / Math.max(1, count));
}

/**
 * C82 mirror of divergencePass boundary velocity ghost along `axis` (0=x, 1=y, 2=z)
 * in direction `dir` (+1 or -1): impermeable walls (floor, closed ceiling, closed
 * sides) mirror the normal component (`-v`) so the face velocity is zero; open
 * faces use zero-gradient (`+v`).
 */
export function boundaryGhostVelocity(centerComponent: number, axis: 0 | 1 | 2, dir: 1 | -1, flags: BoundaryFlags): number {
  if (axis === 1 && dir < 0) return -centerComponent;
  const open = axis === 1 ? flags.topOpen : flags.sidesOpen;
  return -centerComponent + 2 * open * centerComponent;
}

/**
 * C82 mirror of projectPass boundary non-penetration clamp on domain faces:
 * enforces zero outward flux across the floor and any closed ceiling/side face,
 * while leaving open faces untouched.
 */
export function clampBoundaryVelocity(
  velocity: readonly [number, number, number],
  cell: readonly [number, number, number],
  dims: Dims,
  flags: BoundaryFlags,
): [number, number, number] {
  let [vx, vy, vz] = velocity;
  if (cell[1] === 0) vy = Math.max(vy, 0);
  if (flags.topOpen < 0.5 && cell[1] === dims[1] - 1) vy = Math.min(vy, 0);
  if (flags.sidesOpen < 0.5) {
    if (cell[0] === 0) vx = Math.max(vx, 0);
    if (cell[0] === dims[0] - 1) vx = Math.min(vx, 0);
    if (cell[2] === 0) vz = Math.max(vz, 0);
    if (cell[2] === dims[2] - 1) vz = Math.min(vz, 0);
  }
  return [vx, vy, vz];
}
