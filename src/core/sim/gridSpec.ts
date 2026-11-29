/**
 * Flame Core v2 grid tiers. Cells are cubic (one spacing `h` on every axis):
 * the solver, the multigrid hierarchy and the renderer all rely on it.
 * Base tier dimensions are multiples of 16 so at least four multigrid levels
 * exist and compute dispatch counts stay multiples of the 64-wide workgroup.
 */

export type GridTier = 'S' | 'M' | 'L' | 'XL';

export interface GridSpec {
  readonly tier: GridTier;
  /** Cell counts along x, y (up), z. */
  readonly dims: readonly [number, number, number];
  /** Cubic cell edge in world units (metres). */
  readonly cellSize: number;
  /** World extent of the simulated box. */
  readonly worldSize: readonly [number, number, number];
  readonly cellCount: number;
}

/** Uniform world scale. Cell counts and the selected grid tier stay independent. */
export type DomainSteps = readonly [number, number, number];
export const DEFAULT_DOMAIN_STEPS: DomainSteps = [0, 0, 0];
export const DOMAIN_STEP_OPTIONS = [-0.5, -0.25, 0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export const DOMAIN_BLOCK_CELLS = 16;

export function validateDomainSteps(value: unknown): DomainSteps {
  if (!Array.isArray(value) || value.length !== 3 ||
      ![0, 1, 2].every(axis => DOMAIN_STEP_OPTIONS.some(step => step === value[axis]))) {
    throw new RangeError('Dimensions du domaine inconnues.');
  }
  return [value[0], value[1], value[2]];
}

export const DOMAIN_SCALES = [1, 1.15, 1.3, 1.5, 2] as const;
export function validateDomainScale(value: unknown): number {
  if (!DOMAIN_SCALES.some(scale => scale === value)) throw new RangeError('Taille du domaine inconnue.');
  return value as number;
}

/** Horizontal cell count of a tier for the reference aspect 1 : 2 : 1. */
export const GRID_TIER_BASE: Readonly<Record<GridTier, number>> = { S: 48, M: 64, L: 96, XL: 128 };

/** Reference box aspect (x : y : z). */
export const DEFAULT_ASPECT: readonly [number, number, number] = [1, 2, 1];

/** Horizontal × vertical × depth cell counts for the reference aspect. */
export const GRID_TIER_DIMS: Readonly<Record<GridTier, readonly [number, number, number]>> = {
  S: [48, 96, 48],
  M: [64, 128, 64],
  L: [96, 192, 96],
  XL: [128, 256, 128],
};

export const GRID_TIERS: readonly GridTier[] = ['S', 'M', 'L', 'XL'];

const roundToSixteen = (n: number) => Math.max(16, Math.round(n / 16) * 16);

/**
 * Build a grid whose box height is `worldHeight` metres. The tier is a cell
 * budget (base × 2·base × base); `aspect` only shapes the box (x : y : z).
 * Dimensions are scaled so their product matches the budget, then rounded to
 * multiples of 16: cubic cells, at least four multigrid levels, and a wide
 * recipe (e.g. the flamethrower) costs about the same as a default one.
 * The default aspect 1 : 2 : 1 gives exactly GRID_TIER_DIMS.
 */
export function createGridSpec(
  tier: GridTier,
  worldHeight: number,
  aspect: readonly [number, number, number] = DEFAULT_ASPECT,
  steps: DomainSteps = DEFAULT_DOMAIN_STEPS,
): GridSpec {
  if (!Number.isFinite(worldHeight) || worldHeight <= 0) {
    throw new RangeError(`Hauteur de domaine invalide : ${worldHeight}`);
  }
  if (!aspect.every((a) => Number.isFinite(a) && a > 0)) {
    throw new RangeError(`Aspect de domaine invalide : ${aspect.join(':')}`);
  }
  const base = GRID_TIER_BASE[tier];
  const budget = 2 * base ** 3;
  const scale = Math.cbrt(budget / (aspect[0] * aspect[1] * aspect[2]));
  const dims: [number, number, number] = [
    roundToSixteen(scale * aspect[0]),
    roundToSixteen(scale * aspect[1]),
    roundToSixteen(scale * aspect[2]),
  ];
  const cellSize = worldHeight / dims[1];
  for (const axis of [0, 1, 2] as const) dims[axis] += steps[axis] * DOMAIN_BLOCK_CELLS;
  return {
    tier,
    dims,
    cellSize,
    worldSize: [dims[0] * cellSize, dims[1] * cellSize, dims[2] * cellSize],
    cellCount: dims[0] * dims[1] * dims[2],
  };
}

/** Lower tier, or the same tier when already at the bottom. */
export function lowerGridTier(tier: GridTier): GridTier {
  const index = GRID_TIERS.indexOf(tier);
  return GRID_TIERS[Math.max(0, index - 1)];
}

/** GPU bytes held by the solver textures for a tier (see FlameSolver). */
export function estimateSolverBytes(dims: readonly [number, number, number]): number {
  const cells = dims[0] * dims[1] * dims[2];
  // 2 velocity + 3 scalar + 1 curl RGBA16F (8 B), 1 divergence R32F, one R8 solid.
  const fine = cells * (6 * 8 + 4 + 1);
  // Multigrid: pressure A/B + rhs + solid R32F per level, geometric series ≤ 8/7.
  const multigrid = cells * 4 * 4 * (8 / 7);
  // Half-resolution light volume, RGBA16F.
  const light = Math.ceil(dims[0] / 2) * Math.ceil(dims[1] / 2) * Math.ceil(dims[2] / 2) * 8;
  return fine + multigrid + light;
}
