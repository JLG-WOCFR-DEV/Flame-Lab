/**
 * Flame Core v2 reduced combustion model (VFX, not a calibrated chemistry).
 *
 * Four scalars per cell, stored in one RGBA16F texel:
 *   r  fuel      unburnt gaseous fuel (arbitrary units)
 *   g  heat      normalised temperature above ambient, 1 ≈ +1000 K
 *   b  soot      soot / smoke volume fraction proxy
 *   a  reaction  burn rate of the last step (fuel units per second)
 *
 * This file is the CPU mirror of the `react` kernel in FlameSolver.ts. Any
 * change here must be reflected there, term by term, and the reverse.
 * Ordering inside one step: combustion → radiative + linear cooling →
 * soot oxidation (hot and fuel-lean only)/dissipation → fuel dissipation →
 * clamp.
 */

export const COMBUSTION_MODEL_ID = 'flame-core-reduced-combustion-v1' as const;

/** Upper clamps shared with the kernel (RGBA16F holds far more). */
export const FUEL_MAX = 4;
export const HEAT_MAX = 4;
export const SOOT_MAX = 4;

export interface CombustionParams {
  /** Reaction rate constant k (1/s) once fully ignited. */
  readonly burnRate: number;
  /** Heat at which the ignition gate starts to open. */
  readonly ignitionHeat: number;
  /** Width of the smooth ignition gate (heat units). */
  readonly ignitionWidth: number;
  /** Heat gained per unit of fuel burned. */
  readonly heatRelease: number;
  /** Soot produced per unit of fuel burned. */
  readonly sootYield: number;
  /** Radiative cooling constant c in dT/dt = −c·T⁴. */
  readonly radiativeCooling: number;
  /** Linear (convective/mixing) cooling rate (1/s). */
  readonly linearCooling: number;
  /** Soot oxidation rate (1/s) inside hot gas. */
  readonly sootOxidation: number;
  /** Heat above which soot oxidises; gate width 0.4. */
  readonly sootOxidationHeat: number;
  /**
   * Fuel level above which soot cannot oxidise (fuel-rich core, no oxygen).
   * Soot burns out only once the local fuel is spent: this ends the
   * luminous flame at a tip instead of along the whole hot plume.
   */
  readonly sootOxidationFuelCut: number;
  /** Background soot dissipation (1/s). */
  readonly sootDissipation: number;
  /** Fuel dissipation (1/s): unburnt fuel slowly mixes away. */
  readonly fuelDissipation: number;
  /** Gas expansion: velocity divergence per unit reaction rate. */
  readonly expansion: number;
  /**
   * C81 oxygen demand q: deficit gained per unit of fuel burned. 0 turns the
   * model off (historic graphs). TSL only, outside the frozen Rust contract.
   */
  readonly oxygenDemand: number;
  /** C81 rich-zone soot formation rate (1/s), scaled by the deficit. TSL only. */
  readonly sootFormation: number;
  /** C81b subgrid curl-driven oxygen mixing rate k (1/s); 0 = off. TSL only. */
  readonly oxygenMix: number;
}

/** C81/C81b keys outside the frozen Rust contract (wasm, exported recipes and oracles). */
export const TSL_ONLY_COMBUSTION_KEYS = ['oxygenDemand', 'sootFormation', 'oxygenMix'] as const;
export type TslOnlyCombustionKey = typeof TSL_ONLY_COMBUSTION_KEYS[number];

/** Lower bound for oxygenDemand division shared by CPU mirror and GPU kernel (C81b). */
export const OXYGEN_Q_EPSILON = 1e-6;
/** Reference vorticity magnitude ωref (1/s) scaling subgrid oxygen mixing (C81b). */
export const OXYGEN_MIX_CURL_REF = 8;
/** Maximum per-face mixing share (ensures 6 · (cflCap + mixShare) ≤ 1). */
export const OXYGEN_MIX_FACE_CAP = 1 / 12;

/** Projection on the frozen Rust contract: a copy without the TSL-only keys. */
export function frozenCombustionParams<T extends Partial<CombustionParams>>(params: T): Omit<T, TslOnlyCombustionKey> {
  const out: Record<string, unknown> = { ...params };
  for (const key of TSL_ONLY_COMBUSTION_KEYS) delete out[key];
  return out as Omit<T, TslOnlyCombustionKey>;
}

/** True when the C81 oxygen graphs are used (TypeScript choice, no shader branch). */
export function oxygenModelActive(params: Pick<CombustionParams, 'oxygenDemand'> | Partial<CombustionParams>): boolean {
  return (params.oxygenDemand ?? 0) > 0;
}

export interface CellScalars {
  fuel: number;
  heat: number;
  soot: number;
  reaction: number;
}

export const DEFAULT_COMBUSTION: CombustionParams = {
  burnRate: 14,
  ignitionHeat: 0.3,
  ignitionWidth: 0.25,
  heatRelease: 2.2,
  sootYield: 0.35,
  radiativeCooling: 1.0,
  linearCooling: 2.2,
  sootOxidation: 4,
  sootOxidationHeat: 0.8,
  sootOxidationFuelCut: 0.15,
  sootDissipation: 0.12,
  fuelDissipation: 0.25,
  expansion: 1.2,
  oxygenDemand: 0,
  sootFormation: 0,
  oxygenMix: 0,
};

export const SOOT_OXIDATION_GATE_WIDTH = 0.4;

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Ignition gate g(T) in [0, 1]. Cold fuel never burns. */
export function ignitionGate(heat: number, params: Pick<CombustionParams, 'ignitionHeat' | 'ignitionWidth'>): number {
  return smoothstep(params.ignitionHeat, params.ignitionHeat + params.ignitionWidth, heat);
}

/**
 * Exact solution of dT/dt = −c·T⁴ over dt: T / (1 + 3cT³dt)^(1/3).
 * Unconditionally stable and monotone for any dt ≥ 0.
 */
export function radiativeCool(heat: number, c: number, dt: number): number {
  if (heat <= 0) return 0;
  return heat / Math.cbrt(1 + 3 * c * heat * heat * heat * dt);
}

/**
 * One reaction step for one cell. Pure; never mutates `cell`.
 * `deficit` is the C81 transported deficit Dₐ (the GPU reads it from `scalB.w`);
 * it is ignored, and the historic step runs, while `oxygenDemand` is 0 or absent.
 */
export function reactCell(cell: CellScalars, params: CombustionParams | Omit<CombustionParams, TslOnlyCombustionKey>, dt: number, deficit = 0): CellScalars {
  if (oxygenModelActive(params)) return reactCellOxygen(cell, params as CombustionParams, dt, deficit);
  let fuel = Math.max(0, cell.fuel);
  let heat = Math.max(0, cell.heat);
  let soot = Math.max(0, cell.soot);

  const gate = ignitionGate(heat, params);
  const burn = fuel * (1 - Math.exp(-params.burnRate * gate * dt));
  fuel -= burn;
  heat += params.heatRelease * burn;
  soot += params.sootYield * burn;
  const reaction = dt > 0 ? burn / dt : 0;

  heat = radiativeCool(heat, params.radiativeCooling, dt);
  heat *= Math.exp(-params.linearCooling * dt);

  const oxidation = params.sootOxidation
    * smoothstep(params.sootOxidationHeat, params.sootOxidationHeat + SOOT_OXIDATION_GATE_WIDTH, heat)
    * (1 - smoothstep(0, params.sootOxidationFuelCut, fuel));
  soot *= Math.exp(-(params.sootDissipation + oxidation) * dt);
  fuel *= Math.exp(-params.fuelDissipation * dt);

  return {
    fuel: Math.min(FUEL_MAX, fuel),
    heat: Math.min(HEAT_MAX, heat),
    soot: Math.min(SOOT_MAX, soot),
    reaction,
  };
}

/** Clamp to [0, 1]; non-finite values read as spent air (never as fresh air). */
export function clampDeficit(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
}

/**
 * C81/C81b step, in the brief's order (q = max(oxygenDemand, 1e-6), B and P per step, R per second):
 *   A = 1 − Dₐ;  B = min(F(1 − exp(−burnRate·g·dt)), A/q);  F₁ = F − B;  H₁ = H + heatRelease·B;
 *   D₁ = min(1, Dₐ + qB);  R = B/dt;  P = F₁(1 − exp(−sootFormation·g·D₁·dt));  F₂ = F₁ − P;
 *   S₁ = S + sootYield·(B + P) (C81b: burned fuel keeps its soot; no heat/blue reaction for P);
 *   cooling unchanged; soot oxidises with (1 − D₁) and the heat gate, in place of the fuel cut.
 */
export function reactCellOxygen(cell: CellScalars, params: CombustionParams, dt: number, deficit: number): CellScalars {
  const q = Math.max(params.oxygenDemand, OXYGEN_Q_EPSILON);
  let fuel = Math.max(0, cell.fuel);
  let heat = Math.max(0, cell.heat);
  let soot = Math.max(0, cell.soot);
  const transported = clampDeficit(deficit);

  const gate = ignitionGate(heat, params);
  const air = 1 - transported;
  const burn = Math.min(fuel * (1 - Math.exp(-params.burnRate * gate * dt)), air / q);
  fuel -= burn;
  heat += params.heatRelease * burn;
  const spent = Math.min(1, transported + q * burn);
  const reaction = dt > 0 ? burn / dt : 0;

  const formed = fuel * (1 - Math.exp(-params.sootFormation * gate * spent * dt));
  fuel -= formed;
  soot += params.sootYield * (burn + formed);

  heat = radiativeCool(heat, params.radiativeCooling, dt);
  heat *= Math.exp(-params.linearCooling * dt);

  const oxidation = params.sootOxidation
    * smoothstep(params.sootOxidationHeat, params.sootOxidationHeat + SOOT_OXIDATION_GATE_WIDTH, heat)
    * (1 - spent);
  soot *= Math.exp(-(params.sootDissipation + oxidation) * dt);
  fuel *= Math.exp(-params.fuelDissipation * dt);

  return {
    fuel: Math.min(FUEL_MAX, fuel),
    heat: Math.min(HEAT_MAX, heat),
    soot: Math.min(SOOT_MAX, soot),
    reaction,
  };
}

/**
 * C81 velocity pass: deficit written to `velB.w` from the transported deficit
 * (`scalB.w`) and the stored reaction rate, clamp(Dₐ + q·dt·R, 0, 1). Solid
 * cells store 1: a cell freed by a moving wall or by erosion brings no air.
 */
export function deficitAfterStep(transported: number, reaction: number, oxygenDemand: number, dt: number, fluid = 1): number {
  const updated = clampDeficit(transported + oxygenDemand * dt * reaction);
  return fluid * updated + (1 - fluid);
}

/**
 * C81 transport of the deficit at a back-traced point (uvw), mirror of the
 * scalar advection: trilinear weights over the eight texels around the point,
 * coordinates clamped into the grid (closed faces and the floor prolong the
 * edge), solid texels excluded and the fluid weights renormalised. With no
 * fluid donor, the starting cell's own value. The open-face entry
 * (`enteredFromOutside`) is applied by the caller: fresh air, D = 0.
 */
export function sampleDeficit(
  deficit: ArrayLike<number>, fluid: ArrayLike<number>, dims: readonly [number, number, number],
  uvw: readonly [number, number, number], start: number,
): number {
  const [nx, ny, nz] = dims;
  const p = [uvw[0] * nx - 0.5, uvw[1] * ny - 0.5, uvw[2] * nz - 0.5];
  const base = p.map(Math.floor);
  const f = p.map((v, axis) => v - base[axis]);
  let sum = 0, weight = 0;
  for (let o = 0; o < 8; o += 1) {
    const offset = [o & 1, (o >> 1) & 1, (o >> 2) & 1];
    const tap = offset.map((d, axis) => Math.min(dims[axis] - 1, Math.max(0, base[axis] + d)));
    const w = offset.reduce((product, d, axis) => product * (d ? f[axis] : 1 - f[axis]), 1);
    const index = tap[0] + nx * (tap[1] + ny * tap[2]);
    const wf = w * fluid[index];
    sum += wf * deficit[index];
    weight += wf;
  }
  return weight > DEFICIT_DONOR_EPSILON ? sum / weight : deficit[start];
}

/** Transported deficit Dₐ of one cell: the sample, clamped, and 0 (fresh air) after an open-face entry. */
export function transportDeficit(
  deficit: ArrayLike<number>, fluid: ArrayLike<number>, dims: readonly [number, number, number],
  uvw: readonly [number, number, number], start: number, flags: { topOpen: number; sidesOpen: number },
): number {
  return clampDeficit(sampleDeficit(deficit, fluid, dims, uvw, start)) * (1 - enteredFromOutside(uvw, dims, flags));
}

/** Below this total fluid weight, the transport falls back to the starting cell. */
export const DEFICIT_DONOR_EPSILON = 1e-4;

/**
 * C81b per-face mixing coefficient cap and paired conservative Courant cap:
 *   mixShare = min((1 − exp(−max(oxygenMix, 0)·dt)) / 6, 1/12)
 *   cflCap   = 1/6 − mixShare
 * Both are uniform across the grid so fluxes are strictly antisymmetric and
 * mixing coefficients are strictly symmetric, guaranteeing exact sum
 * conservation in closed enclosures and strict [0, 1] monotonicity.
 */
export function conservativeDeficitCaps(oxygenMix: number, dt: number): { readonly mixShare: number; readonly cflCap: number } {
  const k = Math.max(0, Number.isFinite(oxygenMix) ? oxygenMix : 0);
  const step = Math.max(0, Number.isFinite(dt) ? dt : 0);
  const mixShare = Math.min((1 - Math.exp(-k * step)) / 6, OXYGEN_MIX_FACE_CAP);
  return { mixShare, cflCap: 1 / 6 - mixShare };
}

/**
 * C81b CPU mirror of conservative face-upwind deficit transport + curl-driven
 * subgrid mixing across the 6 cell faces. Zero flux across solid walls, the
 * floor, and closed domain faces; open domain faces vent D_i outward and admit
 * fresh air (D = 0) inward.
 */
export function transportDeficitConservative(
  deficit: ArrayLike<number>,
  velocity: ArrayLike<number>,
  curlMag: ArrayLike<number>,
  fluid: ArrayLike<number>,
  dims: readonly [number, number, number],
  cell: readonly [number, number, number],
  dt: number,
  h: number,
  oxygenMix: number,
  flags: { topOpen: number; sidesOpen: number },
): number {
  const [nx, ny] = dims;
  const idx = (x: number, y: number, z: number) => x + nx * (y + ny * z);
  const i = idx(cell[0], cell[1], cell[2]);
  if (!(fluid[i] > 0.5)) return 1;
  const dc = clampDeficit(deficit[i]);
  const vc = [velocity[i * 3], velocity[i * 3 + 1], velocity[i * 3 + 2]];
  const uc = Math.min(1, Math.max(0, (Number.isFinite(curlMag[i]) ? curlMag[i] : 0) / OXYGEN_MIX_CURL_REF));
  const { mixShare, cflCap } = conservativeDeficitCaps(oxygenMix, dt);
  const invH = h > 1e-8 ? dt / h : 0;
  let delta = 0;

  for (let axis = 0; axis < 3; axis += 1) {
    for (const dir of [-1, 1] as const) {
      const nCoord: [number, number, number] = [cell[0], cell[1], cell[2]];
      nCoord[axis] += dir;
      const outside = nCoord[axis] < 0 || nCoord[axis] >= dims[axis];
      if (outside) {
        const open = axis === 1 && dir < 0 ? 0 : axis === 1 ? flags.topOpen : flags.sidesOpen;
        if (open > 0.5) {
          const vOut = vc[axis] * dir;
          const cfl = Math.min(cflCap, Math.max(-cflCap, vOut * invH));
          // Outward flow carries dc out; inward flow brings fresh air (0).
          if (cfl > 0) delta -= cfl * dc;
        }
        continue;
      }
      const j = idx(nCoord[0], nCoord[1], nCoord[2]);
      if (!(fluid[j] > 0.5)) continue;
      const dn = clampDeficit(deficit[j]);
      const vFace = 0.5 * (vc[axis] + velocity[j * 3 + axis]) * dir;
      const cfl = Math.min(cflCap, Math.max(-cflCap, vFace * invH));
      // Each face owns one share of the receiving cell’s free capacity.
      // Without this limit, converging flows overfill a cell and the final clamp destroys D.
      const flux = cfl > 0
        ? Math.min(cfl * dc, cflCap * (1 - dn))
        : -Math.min(-cfl * dn, cflCap * (1 - dc));
      delta -= flux;
      if (mixShare > 0) {
        const un = Math.min(1, Math.max(0, (Number.isFinite(curlMag[j]) ? curlMag[j] : 0) / OXYGEN_MIX_CURL_REF));
        const aij = mixShare * Math.min(uc, un);
        delta += aij * (dn - dc);
      }
    }
  }
  return clampDeficit(dc + delta);
}

/** Mirror of FlameSolver.enteredFromOutside: 1 when a back-traced point left through an open face. */
export function enteredFromOutside(uvw: readonly [number, number, number], dims: readonly [number, number, number], flags: { topOpen: number; sidesOpen: number }): number {
  const margin = 0.5 / Math.max(...dims);
  const side = uvw[0] < -margin || uvw[0] > 1 + margin || uvw[2] < -margin || uvw[2] > 1 + margin;
  const top = uvw[1] > 1 + margin;
  return Math.max(side ? flags.sidesOpen : 0, top ? flags.topOpen : 0);
}

/** Divergence source S (1/s) fed to the pressure solve: ∇·u = S. */
export function expansionSource(reaction: number, params: CombustionParams): number {
  return params.expansion * Math.max(0, reaction);
}

/**
 * Lagrangian parcel history: integrate one fluid parcel that starts with
 * `initial` and is fed nothing else. Used by tests and by preset tuning to
 * check the blue-base → yellow-body → red-tip → smoke sequence.
 */
export function integrateParcel(
  initial: CellScalars,
  params: CombustionParams,
  dt: number,
  steps: number,
): CellScalars[] {
  const history: CellScalars[] = [];
  let cell = { ...initial };
  for (let index = 0; index < steps; index += 1) {
    cell = reactCell(cell, params, dt);
    history.push(cell);
  }
  return history;
}
