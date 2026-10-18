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
};

export const SOOT_OXIDATION_GATE_WIDTH = 0.4;

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Ignition gate g(T) in [0, 1]. Cold fuel never burns. */
export function ignitionGate(heat: number, params: CombustionParams): number {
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

/** One reaction step for one cell. Pure; never mutates `cell`. */
export function reactCell(cell: CellScalars, params: CombustionParams, dt: number): CellScalars {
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
