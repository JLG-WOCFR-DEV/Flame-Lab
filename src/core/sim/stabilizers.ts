/**
 * Optional simulation stabilizers (C48), as pure CPU formulas.
 *
 * Mirrors of the TSL kernels in FlameSolver.ts and of crates/flame-core
 * (sim.wgsl, cpu/solver.rs). Visual effects only: neither the viscosity nor
 * the sponges validate a physical behaviour. Neutral defaults (see
 * DEFAULT_FLOW) leave the solver unchanged.
 *
 *   confinement gate  g = band(heat) · (1 − cut · source) · floor(height)
 *   viscosity weight  min(ν·dt/h², 0.15),  ν = viscosity · (1 + viscosityHeat · heat)
 *   sponge factor     exp(−rate · ramp · dt),  ramp = 1 − smoothstep(0, width, distance)
 */

/** Explicit diffusion stays stable below 1/6 in 3D; capped with a margin. */
export const VISCOSITY_DIFFUSION_CAP = 0.15;
/** The top sponge is twice as deep as the side sponge (cells). */
export const SPONGE_TOP_SCALE = 2;

export interface StabilizerParams {
  confinementHeatMin: number;
  confinementHeatMax: number;
  confinementSourceCut: number;
  confinementFloor: number;
  viscosity: number;
  viscosityHeat: number;
  spongeSide: number;
  spongeTop: number;
  spongeCells: number;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

/** True when the confinement gate differs from 1 somewhere. */
export function confinementGateActive(p: StabilizerParams): boolean {
  return p.confinementHeatMax > p.confinementHeatMin || p.confinementSourceCut > 0 || p.confinementFloor > 0;
}

/** Confinement multiplier: heat band, cut near fuel sources, ramp above the floor (m). */
export function confinementGate(heat: number, sourceWeight: number, height: number, p: StabilizerParams): number {
  const band = p.confinementHeatMax > p.confinementHeatMin ? smoothstep(p.confinementHeatMin, p.confinementHeatMax, heat) : 1;
  const source = 1 - p.confinementSourceCut * Math.min(Math.max(sourceWeight, 0), 1);
  const floor = p.confinementFloor > 0 ? smoothstep(0, p.confinementFloor, height) : 1;
  return band * source * floor;
}

/** Weight of the 7-point velocity Laplacian (cells), capped for stability. */
export function viscosityWeight(heat: number, p: StabilizerParams, dt: number, h: number): number {
  const nu = p.viscosity * (1 + p.viscosityHeat * Math.max(heat, 0));
  return Math.min(nu * dt / (h * h), VISCOSITY_DIFFUSION_CAP);
}

/** 1 at the boundary face, 0 beyond `width` cells; 0 everywhere when width ≤ 0. */
export function spongeRamp(distanceCells: number, width: number): number {
  return width > 0 ? 1 - smoothstep(0, width, distanceCells) : 0;
}

/** Per-second relaxation: independent of the time step. */
export function spongeFactor(rate: number, ramp: number, dt: number): number {
  return Math.exp(-rate * ramp * dt);
}

/** Distance (cells) from cell `c` to the nearest side face (x or z). */
export function sideDistance(c: readonly [number, number, number], dims: readonly [number, number, number]): number {
  return Math.min(c[0] + 0.5, dims[0] - c[0] - 0.5, c[2] + 0.5, dims[2] - c[2] - 0.5);
}

/** Distance (cells) from cell `c` to the top face. */
export function topDistance(c: readonly [number, number, number], dims: readonly [number, number, number]): number {
  return dims[1] - c[1] - 0.5;
}
