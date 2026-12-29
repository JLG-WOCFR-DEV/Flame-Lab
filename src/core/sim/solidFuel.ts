/**
 * Solid fuel (C52): a wood reserve per combustible solid cell, as pure CPU
 * formulas and a small-domain CPU mirror of the GPU passes in FlameSolver.ts
 * (`core/pyrolysis`, `core/wood-copy`, the reaction variant).
 *
 * Visual effect only: neither the spread speed nor the burn duration validate
 * a real fire behaviour. Recipes without combustible solids build none of it.
 *
 * Wood cell (RGBA32F, inside the combustible bounding box):
 *   r  w  remaining wood, 0…woodLoad
 *   g  θ  surface heating, 0…1
 *   b  e  pyrolysis rate per open face (wood units/s), ≥ 0
 *   a  c  char, 0…1, monotone
 *
 * One step, per wood cell (same order on GPU):
 *   1. H = max heat of the fluid 6-neighbours, F = their count;
 *   2. θ += (heatUp·drive·(1−θ) − coolDown·(1−drive)·θ)·dt,  drive = smoothstep(ignitionHeat, +ignitionWidth, H);
 *   3. θ += min(conduction·dt/h², 0.15) · Σ(θ_n − θ) over wood neighbours;
 *   4. θ ×= Π exp(−quench·w_brush·dt), clamped to [0, 1];
 *   5. burning = smoothstep(onset, onset + width, θ); rate = pyrolysisRate·burning·min(1, w/ε) if F > 0;
 * C171.3: with a wetness m (woodWetness.ts, 0 without), drive ×= 1 − m in step 2,
 * θ loses wetCooling·m·θ·dt there too, and rate ×= 1 − m in step 5. Char and
 * wood never go back.
 * C171.4: charred wood holds its heat: the cooling of step 2 is multiplied by
 * hold(c) = 1 − (1 − charCooling)·c (1 by default: unchanged), so a glowing
 * reserve outlives the flames. Conduction is left alone: slowed for char, it
 * also slowed the spread of the fire along the bark (journal C171.4).
 *      Δw = min(w, rate·dt); w −= Δw; e = Δw/dt/max(F, 1); c += charRate·burning·dt.
 * C177: `woodRate` k runs steps 2, 3 and 5 on k·dt (the breath and the water keep dt): e is a rate, so
 * the flames keep their size while the wood burns k times faster, or slower.
 * Each fluid cell then gains fuelYield·Σe·dt fuel from its wood neighbours and
 * keeps at least emberHeat·smoothstep(0, emberRate, Σe) heat, so the fuel
 * injected in total never exceeds fuelYield × the initial wood.
 */
import { smoothstep } from './stabilizers.ts';

/** Explicit diffusion stays stable below 1/6 in 3D; capped with a margin. */
export const CONDUCTION_DIFFUSION_CAP = 0.15;

export interface SolidFuelParams {
  /** Initial wood of a fully covered combustible cell. */
  woodLoad: number;
  /** Neighbour gas heat at which wood starts heating, and the gate width. */
  ignitionHeat: number;
  ignitionWidth: number;
  /** Surface heating and cooling rates (1/s). */
  heatUpRate: number;
  coolDownRate: number;
  /** Heating diffusion inside wood (m²/s), capped per step. */
  conduction: number;
  /** θ at which pyrolysis starts, and the gate width. */
  pyrolysisOnset: number;
  pyrolysisWidth: number;
  /** Wood released per second at full pyrolysis. */
  pyrolysisRate: number;
  /** Remaining wood below which emission tapers (ε). */
  depletion: number;
  /** Gaseous fuel per unit of wood. */
  fuelYield: number;
  /** Char growth (1/s) while burning. */
  charRate: number;
  /** Ember heat floor of fluid cells next to burning wood, reached at Σe = emberRate. */
  emberHeat: number;
  emberRate: number;
  /** C53: wood at or below which a cell leaves the effective solid. */
  erosionThreshold: number;
  /** C53: simulated seconds between two erosion/collapse ticks. */
  erosionInterval: number;
  /** C53: cooling time (s) of the heat floor of fallen debris. */
  debrisCooling: number;
  /** C171.3: cooling (1/s) of wood wetted at m = 1 (woodWetness.ts). */
  wetCooling: number;
  /** C171.4: share of `coolDownRate` kept by fully charred wood (1: no change). */
  charCooling: number;
  /** C176.3: local surface heating gain (1/s) when bellows air strikes hot embers (0: off). */
  bellowsBoost: number;
  /** C176.3: minimum surface heating θ required before bellows can stoke wood. */
  bellowsMinTheta: number;
  /** C176.3: fractional pyrolysis boost under full bellows stoke (0: off). */
  bellowsPyrolysisGain: number;
  /** C188: spread (m, standard deviation) of the released gas around the wood; 0: the one-cell layer of before. Read when the solver is built. */
  vapourSpread: number;
  /** C188: slow variation of the spread gas in space and time, as the flicker of a brush (0: none). */
  vapourFlicker: number;
  /** C243: share of the spread gas that leaves by vents that move slowly along the wood, 0…1 (ventShare); the total stays the same. */
  vapourVents: number;
  /** C243: cycles of the vent pattern per metre; coarser for a house than for three logs. */
  vapourVentScale: number;
  /** C243: what holds a strong jet back (s): the gas let out at a place is r / (1 + r·vapourChoke) instead of r. 0: nothing. */
  vapourChoke: number;
  /** C203: water kept by the wood under a jet, per unit of its cooling rate (0: the walls keep none). Read when the solver is built. */
  soakRate: number;
  /** C203: share of the water of a cell that runs down to the wood below, per second. */
  soakRun: number;
  /** C203: drying (1/s) in calm air, and the drying added against hot gas. */
  soakDry: number;
  soakBoil: number;
}

export const DEFAULT_SOLID_FUEL: SolidFuelParams = {
  woodLoad: 1,
  ignitionHeat: 0.35,
  ignitionWidth: 0.4,
  heatUpRate: 0.6,
  coolDownRate: 0.1,
  conduction: 4e-4,
  pyrolysisOnset: 0.45,
  pyrolysisWidth: 0.3,
  pyrolysisRate: 0.012,
  depletion: 0.05,
  fuelYield: 250,
  charRate: 0.25,
  emberHeat: 0.9,
  emberRate: 0.001,
  erosionThreshold: 0.02,
  erosionInterval: 1,
  debrisCooling: 12,
  wetCooling: 1.5,
  charCooling: 1,
  bellowsBoost: 0,
  bellowsMinTheta: 0.28,
  bellowsPyrolysisGain: 0,
  vapourSpread: 0,
  vapourFlicker: 0,
  vapourVents: 0,
  vapourVentScale: 3,
  vapourChoke: 0,
  soakRate: 0,
  soakRun: 0.5,
  soakDry: 0.01,
  soakBoil: 0.12,
};

export interface WoodBellows {
  readonly center: readonly [number, number, number];
  readonly radius: number;
  readonly softness: number;
  readonly intensity: number;
}

/** C176.3: dimensionless local bellows stoking factor (0…1), zero on cold/wet/spent/interior wood. */
export function bellowsStoke(
  pos: readonly [number, number, number],
  wood: number,
  theta: number,
  fluidFaces: number,
  wet: number,
  bellows: WoodBellows | null | undefined,
  params: SolidFuelParams,
): number {
  if (!bellows || params.bellowsBoost <= 0 || bellows.intensity <= 0 || fluidFaces <= 0 || wood <= 0 || theta <= params.bellowsMinTheta) return 0;
  const d = Math.hypot(pos[0] - bellows.center[0], pos[1] - bellows.center[1], pos[2] - bellows.center[2]);
  const falloff = 1 - smoothstep(bellows.radius, bellows.radius + Math.max(bellows.softness, 1e-6), d);
  const hotGate = smoothstep(params.bellowsMinTheta, Math.min(1, params.bellowsMinTheta + 0.14), theta);
  const reserve = Math.min(1, wood / Math.max(params.depletion, 1e-6));
  return Math.min(1, Math.max(0, bellows.intensity)) * falloff * hotGate * reserve * (1 - wet);
}

export interface WoodCell {
  wood: number;
  theta: number;
  emission: number;
  char: number;
}

/** Steps 2–4: surface heating from the hottest fluid neighbour, bellows stoke, conduction, quench factor. */
export function heatWood(
  theta: number, neighbourHeat: number, laplacian: number, quench: number,
  params: SolidFuelParams, dt: number, h: number, wet = 0, char = 0, stoke = 0,
): number {
  const drive = smoothstep(params.ignitionHeat, params.ignitionHeat + params.ignitionWidth, neighbourHeat) * (1 - wet);
  let next = theta + (params.heatUpRate * drive * (1 - theta)
    + params.bellowsBoost * stoke * (1 - theta)
    - params.coolDownRate * charHold(params, char) * (1 - drive) * theta
    - params.wetCooling * wet * theta) * dt;
  next += conductionWeight(params, dt, h) * laplacian;
  next *= quench;
  return Math.min(1, Math.max(0, next));
}

/** C171.4: share of the cooling kept by wood of char `char` (1 without charCooling). */
export function charHold(params: SolidFuelParams, char: number): number {
  return 1 - (1 - params.charCooling) * char;
}

/**
 * C203: water 0…1 in a wood cell after one step. A jet wets the open faces, the water runs down from
 * wood to wood, hot gas boils it off. `above` is the water of the wood cell on top (0: none).
 */
export function soakWood(
  water: number, above: number, runsDown: boolean, fluidFaces: number, jet: number, neighbourHeat: number,
  params: SolidFuelParams, dt: number,
): number {
  const hot = smoothstep(params.ignitionHeat, params.ignitionHeat + params.ignitionWidth, neighbourHeat);
  const run = Math.min(1, params.soakRun * dt);
  const kept = water * (1 - (runsDown ? run : 0)) + above * run + (fluidFaces > 0 ? params.soakRate * jet * dt : 0);
  return Math.min(1, Math.max(0, kept * Math.exp(-(params.soakDry + params.soakBoil * hot) * dt)));
}

/** Diffusion number of one conduction step, capped below the explicit limit. */
export function conductionWeight(params: SolidFuelParams, dt: number, h: number): number {
  return Math.min(CONDUCTION_DIFFUSION_CAP, Math.max(0, params.conduction) * dt / (h * h));
}

/** Step 5: wood released by a heated cell with `fluidFaces` open faces. */
export function pyrolyseWood(
  wood: number, theta: number, char: number, fluidFaces: number,
  params: SolidFuelParams, dt: number, wet = 0, stoke = 0,
): WoodCell {
  const burning = smoothstep(params.pyrolysisOnset, params.pyrolysisOnset + params.pyrolysisWidth, theta);
  const taper = Math.min(1, wood / Math.max(params.depletion, 1e-6));
  const rate = fluidFaces > 0 ? params.pyrolysisRate * burning * taper * (1 - wet) * (1 + params.bellowsPyrolysisGain * stoke) : 0;
  const released = Math.min(wood, rate * dt);
  return {
    wood: wood - released,
    theta,
    emission: released / Math.max(dt, 1e-6) / Math.max(fluidFaces, 1),
    char: Math.min(1, char + params.charRate * burning * dt),
  };
}

/**
 * C215: `params` tuned on cells of `tuned` metres, read on finer cells `h`. The wood gives its gas in one layer of
 * cells: half the thickness, half the gas, and a duller fire that burns its logs less. The yield makes up for the
 * thickness; the thinner layer also heats a little faster. Coarser cells keep the settings as they are.
 * C243: `gas` is the share of that yield a recipe asks for. Flames standing on vents (VENTS) lose less on fine cells
 * and grow by themselves: the logs ask for none (0), or L and XL burnt half as high again as M.
 */
export function onFinerCells(params: Partial<SolidFuelParams>, h: number, tuned: number, gas = 1): Partial<SolidFuelParams> {
  const ratio = Math.min(2, tuned / h);
  if (!(ratio > 1 + 1e-6)) return params;
  return { ...params, fuelYield: (params.fuelYield ?? DEFAULT_SOLID_FUEL.fuelYield) * ratio ** gas, heatUpRate: (params.heatUpRate ?? DEFAULT_SOLID_FUEL.heatUpRate) * Math.sqrt(ratio) };
}

/** Fuel added to a fluid cell and its ember heat floor, from Σe of its wood neighbours. */
export function woodInjection(emissionSum: number, params: SolidFuelParams, dt: number): { fuel: number; emberHeat: number } {
  return {
    fuel: params.fuelYield * emissionSum * dt,
    emberHeat: params.emberHeat * smoothstep(0, params.emberRate, emissionSum),
  };
}

// --- C188: vapour spread ---------------------------------------------------------
// The wood releases its gas in the single layer of fluid cells that touches it.
// Heat, expansion and buoyancy confined to one cell excite the odd-even modes a
// collocated projection cannot see: the flames came out mottled at the scale of
// the grid. The gas is spread over a few cells first, by a separable Gaussian
// kernel, and each source is divided by the share of its kernel that falls in
// the fluid: the total never changes (Σ_i F_i Σ_j w_ij S_j / N_j = Σ_j S_j).

/** Reach of the kernel in cells, on each side. */
export const VAPOUR_REACH = 3;
/** Smallest share of fluid used as a divisor (a source always touches its own cell). */
export const VAPOUR_MIN_SHARE = 0.02;

/** Weights w0…w3 of the symmetric kernel, Σ = 1; the spread is held between 1 and 1.8 cells. */
export function vapourWeights(spread: number, h: number): number[] {
  const sigma = Math.min(1.8, Math.max(1, spread / h));
  const raw = Array.from({ length: VAPOUR_REACH + 1 }, (_, k) => Math.exp(-(k * k) / (2 * sigma * sigma)));
  const sum = raw[0] + 2 * raw.slice(1).reduce((total, w) => total + w, 0);
  return raw.map((w) => w / sum);
}

/** Box of the spread gas: the wood box and the reach of the kernel around it, inside the grid. */
export function vapourBox(box: { readonly offset: readonly number[]; readonly dims: readonly number[] }, grid: readonly number[]): { offset: [number, number, number]; dims: [number, number, number] } {
  const margin = VAPOUR_REACH + 1;
  const low = [0, 1, 2].map((a) => Math.max(0, box.offset[a] - margin)), high = [0, 1, 2].map((a) => Math.min(grid[a], box.offset[a] + box.dims[a] + margin));
  return { offset: low as [number, number, number], dims: [0, 1, 2].map((a) => high[a] - low[a]) as [number, number, number] };
}

function blur(values: Float64Array, dims: readonly number[], weights: readonly number[]): Float64Array {
  let from = values;
  const stride = [1, dims[0], dims[0] * dims[1]];
  for (const axis of [0, 1, 2]) {
    const to = new Float64Array(from.length);
    for (let i = 0; i < from.length; i += 1) {
      const at = Math.floor(i / stride[axis]) % dims[axis];
      let sum = weights[0] * from[i];
      for (let k = 1; k < weights.length; k += 1) {
        if (at - k >= 0) sum += weights[k] * from[i - k * stride[axis]];
        if (at + k < dims[axis]) sum += weights[k] * from[i + k * stride[axis]];
      }
      to[i] = sum;
    }
    from = to;
  }
  return from;
}

/**
 * Mirror of the `core/vapour-*` passes: Σe of each fluid cell (`source`), spread
 * over the fluid around it. The GPU divides by the shares of the step before
 * (`previous`); they only move when a log lands or erodes.
 */
export function spreadVapourCpu(source: ArrayLike<number>, fluid: ArrayLike<number>, dims: readonly number[], weights: readonly number[], previous?: ArrayLike<number>): { gas: Float64Array; share: Float64Array } {
  const share = blur(Float64Array.from(fluid), dims, weights), divisor = previous ?? share;
  const scaled = Float64Array.from(source, (s, i) => (fluid[i] ? s / (divisor[i] > VAPOUR_MIN_SHARE ? divisor[i] : 1) : 0));
  const gas = blur(scaled, dims, weights);
  for (let i = 0; i < gas.length; i += 1) if (!fluid[i]) gas[i] = 0;
  return { gas, share };
}

// --- C243: vents ------------------------------------------------------------------
// Wood does not let its gas out evenly: it blows through cracks and knots, and each jet carries its own small flame.
// Released everywhere at once, the gas made one column above the logs. A pattern fixed to the hearth, that drifts over
// some ten seconds, gathers it; its mean is 1, so the wood gives what it gave.

/** Pattern: usual cycles of the noise volume per metre, drift (1/s), band of the noise where a vent opens. */
export const VENTS = { scale: 3, drift: 0.012, band: [0.48, 0.58], gain: 2.317 } as const;

/** Gas let out at a place, as a multiple of the even release, from the noise (y channel) read there. */
export function ventShare(noise: number, vents: number): number {
  return 1 + (VENTS.gain * smoothstep(VENTS.band[0], VENTS.band[1], noise) - 1) * vents;
}

/**
 * Fuel per second a jet really lets out. Where two hot logs face each other the jets grew so strong that the gas they
 * push away in one cell excited the odd-even modes again, and the flame came out spotted; a crack only blows so hard.
 */
export function chokedJet(rate: number, choke: number): number {
  return rate / (1 + Math.max(0, rate) * choke);
}

// --- Combustible bounding box ----------------------------------------------------

export interface WoodBox {
  /** First grid cell of the box. */
  readonly offset: readonly [number, number, number];
  readonly dims: readonly [number, number, number];
  /** Combustible occupancy of the box cells (x fastest), 0…255. */
  readonly occupancy: Uint8Array;
  /** C176.2: RGBA8 occupancy of up to four logs that may be added later, one per channel (0: not theirs). */
  readonly reserve?: Uint8Array;
}

/** C176.2: places a wood box can prepare (one channel of the reserve texture each). */
export const MAX_RESERVE_LOGS = 4;

/**
 * Bounding box of the combustible cells (occupancy > half, the solver's solid
 * threshold), grown by one cell and clamped to the grid. Null without wood.
 * C176.2: `reserve` holds the occupancy of logs that may be added later; the
 * box covers them too. A cell belongs to the first log that covers it, so
 * adding one never rewrites the wood, the char or the heat of another.
 */
export function woodBoxOf(gridDims: readonly [number, number, number], combustible: Uint8Array, reserve: readonly Uint8Array[] = []): WoodBox | null {
  const [nx, ny, nz] = gridDims;
  if (combustible.length !== nx * ny * nz) throw new RangeError(`Occupation combustible : ${combustible.length} valeurs pour ${nx * ny * nz} cellules.`);
  if (reserve.length > MAX_RESERVE_LOGS || reserve.some((log) => log.length !== combustible.length)) throw new RangeError('Réserve de bûches invalide.');
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-1, -1, -1];
  for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
    const cell = x + nx * (y + ny * z);
    if (combustible[cell] <= 127 && !reserve.some((log) => log[cell] > 127)) continue;
    lo[0] = Math.min(lo[0], x); lo[1] = Math.min(lo[1], y); lo[2] = Math.min(lo[2], z);
    hi[0] = Math.max(hi[0], x); hi[1] = Math.max(hi[1], y); hi[2] = Math.max(hi[2], z);
  }
  if (hi[0] < 0) return null;
  const offset: [number, number, number] = [Math.max(0, lo[0] - 1), Math.max(0, lo[1] - 1), Math.max(0, lo[2] - 1)];
  const end = [Math.min(nx - 1, hi[0] + 1), Math.min(ny - 1, hi[1] + 1), Math.min(nz - 1, hi[2] + 1)];
  const dims: [number, number, number] = [end[0] - offset[0] + 1, end[1] - offset[1] + 1, end[2] - offset[2] + 1];
  const occupancy = new Uint8Array(dims[0] * dims[1] * dims[2]);
  for (let z = 0; z < dims[2]; z += 1) for (let y = 0; y < dims[1]; y += 1) for (let x = 0; x < dims[0]; x += 1) {
    occupancy[x + dims[0] * (y + dims[1] * z)] = combustible[(x + offset[0]) + nx * ((y + offset[1]) + ny * (z + offset[2]))];
  }
  if (reserve.length === 0) return { offset, dims, occupancy };
  const added = new Uint8Array(occupancy.length * 4);
  for (let z = 0; z < dims[2]; z += 1) for (let y = 0; y < dims[1]; y += 1) for (let x = 0; x < dims[0]; x += 1) {
    const i = x + dims[0] * (y + dims[1] * z);
    if (occupancy[i] > 127) continue;
    const cell = (x + offset[0]) + nx * ((y + offset[1]) + ny * (z + offset[2]));
    const owner = reserve.findIndex((log) => log[cell] > 127);
    if (owner >= 0) added[i * 4 + owner] = reserve[owner][cell];
  }
  return { offset, dims, occupancy, reserve: added };
}

/**
 * C176.2: `core/wood-add` mirror. The cells of place `slot` become fresh cold
 * wood, every other cell is left as it is; `occupancy` gains them.
 */
export function addReserveLog(box: WoodBox, slot: number, params: SolidFuelParams, wood: Float32Array, occupancy: Uint8Array): number {
  let cells = 0;
  if (!box.reserve) return cells;
  for (let i = 0; i < occupancy.length; i += 1) {
    const value = box.reserve[i * 4 + slot];
    if (value <= 127) continue;
    occupancy[i] = value;
    wood.fill(0, i * 4, i * 4 + 4);
    wood[i * 4] = value / 255 * params.woodLoad;
    cells += 1;
  }
  return cells;
}

// --- Small-domain CPU mirror ------------------------------------------------------

export interface SolidFuelDomain {
  readonly dims: readonly [number, number, number];
  readonly h: number;
  /** Solid level 0 (1 solid, 0 fluid), x fastest. */
  readonly solid: Uint8Array;
  /** Gas heat and fuel, x fastest (fluid cells only are meaningful). */
  readonly heat: Float32Array;
  readonly fuel: Float32Array;
  readonly box: WoodBox;
  /** Wood cells of the box: [w, θ, e, c] × cells. */
  readonly wood: Float32Array;
}

const DIRECTIONS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;

/** Reset pass mirror: w = occupancy/255 × woodLoad on wood cells, zero elsewhere. */
export function resetWood(box: WoodBox, params: SolidFuelParams, out = new Float32Array(box.occupancy.length * 4)): Float32Array {
  out.fill(0);
  for (let i = 0; i < box.occupancy.length; i += 1) {
    if (box.occupancy[i] > 127) out[i * 4] = box.occupancy[i] / 255 * params.woodLoad;
  }
  return out;
}

/**
 * C53 erosion/collapse context of the CPU step: wood only counts while its
 * cell is solid; a wood cell outside the solid keeps its wood and char, emits
 * nothing, and fallen debris (`debrisFall` ≥ 0) keeps a decaying heat floor.
 */
export interface WoodCollapseContext {
  readonly time: number;
  /** Fall time of the debris group of a box cell, or −1 (no debris, or not fallen). */
  readonly debrisFall: (bx: number, by: number, bz: number) => number;
}

/**
 * One `core/pyrolysis` + `core/wood-copy` step on the CPU. `quench(x, y, z)`
 * returns the brush quench factor of a grid cell (1 without water).
 */
export function stepWoodCpu(
  domain: SolidFuelDomain, params: SolidFuelParams, dt: number,
  quench: (x: number, y: number, z: number) => number = () => 1,
  collapse?: WoodCollapseContext,
  /** C171.3: wetness 0…1 of a grid cell (woodWetness.ts); absent: dry. */
  wet?: (x: number, y: number, z: number) => number,
  /** C176.3: local bellows air jet aimed at a hot ember surface. */
  bellows?: WoodBellows | null,
  origin: readonly [number, number, number] = [0, 0, 0],
  /** C177: speed of the wood against the gas. */
  woodRate = 1,
): void {
  const [nx, ny, nz] = domain.dims;
  const { offset, dims: bd, occupancy } = domain.box;
  const prev = domain.wood.slice();
  const solidAt = (x: number, y: number, z: number) => domain.solid[(x + offset[0]) + nx * ((y + offset[1]) + ny * (z + offset[2]))] !== 0;
  const isWood = (x: number, y: number, z: number) => x >= 0 && y >= 0 && z >= 0 && x < bd[0] && y < bd[1] && z < bd[2]
    && occupancy[x + bd[0] * (y + bd[1] * z)] > 127 && (!collapse || solidAt(x, y, z));
  for (let bz = 0; bz < bd[2]; bz += 1) for (let by = 0; by < bd[1]; by += 1) for (let bx = 0; bx < bd[0]; bx += 1) {
    const i = bx + bd[0] * (by + bd[1] * bz);
    if (collapse && occupancy[i] > 127 && !solidAt(bx, by, bz)) {
      const fall = collapse.debrisFall(bx, by, bz);
      const floor = fall >= 0 ? Math.exp(-Math.max(0, collapse.time - fall) / Math.max(params.debrisCooling, 1e-6)) : 0;
      domain.wood[i * 4 + 1] = Math.max(prev[i * 4 + 1], floor);
      domain.wood[i * 4 + 2] = 0;
      continue;
    }
    if (!isWood(bx, by, bz)) { domain.wood.fill(0, i * 4, i * 4 + 4); continue; }
    const gx = bx + offset[0], gy = by + offset[1], gz = bz + offset[2];
    let neighbourHeat = 0, fluidFaces = 0, laplacian = 0;
    const theta = prev[i * 4 + 1];
    for (const [dx, dy, dz] of DIRECTIONS) {
      const x = gx + dx, y = gy + dy, z = gz + dz;
      const outside = x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz;
      if (!outside) {
        const g = x + nx * (y + ny * z);
        if (domain.solid[g] === 0) { fluidFaces += 1; neighbourHeat = Math.max(neighbourHeat, domain.heat[g]); }
      }
      if (isWood(bx + dx, by + dy, bz + dz)) laplacian += prev[(bx + dx + bd[0] * (by + dy + bd[1] * (bz + dz))) * 4 + 1] - theta;
    }
    const m = wet ? wet(gx, gy, gz) : 0;
    const pos: readonly [number, number, number] = [origin[0] + (gx + 0.5) * domain.h, origin[1] + (gy + 0.5) * domain.h, origin[2] + (gz + 0.5) * domain.h];
    const stoke = bellows ? bellowsStoke(pos, prev[i * 4], theta, fluidFaces, m, bellows, params) : 0;
    const heated = heatWood(theta, neighbourHeat, laplacian, quench(gx, gy, gz), params, dt * woodRate, domain.h, m, prev[i * 4 + 3], stoke / woodRate);
    const cell = pyrolyseWood(prev[i * 4], heated, prev[i * 4 + 3], fluidFaces, params, dt * woodRate, m, stoke);
    domain.wood[i * 4] = cell.wood;
    domain.wood[i * 4 + 1] = cell.theta;
    domain.wood[i * 4 + 2] = cell.emission;
    domain.wood[i * 4 + 3] = cell.char;
  }
}

/** Reaction-variant mirror: Σe of the wood neighbours of each fluid cell into fuel and ember heat. */
export function injectWoodCpu(domain: SolidFuelDomain, params: SolidFuelParams, dt: number): number {
  const [nx, ny, nz] = domain.dims;
  const { offset, dims: bd } = domain.box;
  let injected = 0;
  for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
    const g = x + nx * (y + ny * z);
    if (domain.solid[g] !== 0) continue;
    let sum = 0;
    for (const [dx, dy, dz] of DIRECTIONS) {
      const bx = x + dx - offset[0], by = y + dy - offset[1], bz = z + dz - offset[2];
      if (bx < 0 || by < 0 || bz < 0 || bx >= bd[0] || by >= bd[1] || bz >= bd[2]) continue;
      sum += domain.wood[(bx + bd[0] * (by + bd[1] * bz)) * 4 + 2];
    }
    if (sum <= 0) continue;
    const { fuel, emberHeat } = woodInjection(sum, params, dt);
    domain.fuel[g] += fuel;
    domain.heat[g] = Math.max(domain.heat[g], emberHeat);
    injected += fuel;
  }
  return injected;
}
