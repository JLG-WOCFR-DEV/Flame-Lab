import type { VolumeFloorFilmSource } from '../types.ts';
import {
  igniteFloorFuel, type FloorStainDomain, type FloorStainModel,
  FLOOR_STAIN_SPREAD_FUEL_MIN,
} from './floorStainModel.ts';

export const FLOOR_FILM_SOURCE_METHOD = 'finite-floor-film-source-v1' as const;

/** Author intent in world X/Z. This source is a fixed floor ellipse, not a mesh warp. */
export function sanitizeFloorFilmSource(value: unknown): VolumeFloorFilmSource | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('Source de film au sol invalide.');
  const source = value as Record<string, unknown>;
  const tuple = (key: string, min: number, max: number): [number, number] => {
    const pair = source[key];
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every((n) => (
      typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max
    ))) throw new Error(`Source de film au sol : ${key} invalide.`);
    return [...pair] as [number, number];
  };
  if (source.method !== FLOOR_FILM_SOURCE_METHOD) throw new Error('Version de source de film au sol non prise en charge.');
  const centerXZ = tuple('centerXZ', -1_000, 1_000);
  const radiiXZ = tuple('radiiXZ', 0.05, 15);
  const ignitionOffset = tuple('ignitionOffset', -0.9, 0.9);
  if (Math.hypot(...ignitionOffset) > 0.9) throw new Error('Point d’allumage hors du film au sol.');
  if (typeof source.fuelAmount !== 'number' || !Number.isFinite(source.fuelAmount)
    || source.fuelAmount <= 0 || source.fuelAmount > 1) throw new Error('Stock du film au sol invalide.');
  if (typeof source.ignitionRadius !== 'number' || !Number.isFinite(source.ignitionRadius)
    || source.ignitionRadius < 0.05 || source.ignitionRadius > 3) throw new Error('Rayon d’allumage du film invalide.');
  return { method: FLOOR_FILM_SOURCE_METHOD, centerXZ, radiiXZ, ignitionOffset,
    fuelAmount: source.fuelAmount, ignitionRadius: source.ignitionRadius };
}

export function visitFloorFilmSourceCells(
  model: FloorStainModel, source: VolumeFloorFilmSource, domain: FloorStainDomain,
  visit: (index: number, radius: number) => void,
): void {
  const width = domain.maxX - domain.minX;
  const depth = domain.maxZ - domain.minZ;
  if (!(width > 0) || !(depth > 0) || !Number.isFinite(width + depth)) return;
  const n = model.resolution;
  const [cx, cz] = source.centerXZ;
  const [rx, rz] = source.radiiXZ;
  const x0 = Math.max(0, Math.ceil((cx - rx - domain.minX) / width * (n - 1)));
  const x1 = Math.min(n - 1, Math.floor((cx + rx - domain.minX) / width * (n - 1)));
  const z0 = Math.max(0, Math.ceil((cz - rz - domain.minZ) / depth * (n - 1)));
  const z1 = Math.min(n - 1, Math.floor((cz + rz - domain.minZ) / depth * (n - 1)));
  for (let z = z0; z <= z1; z += 1) {
    const dz = (domain.minZ + z / (n - 1) * depth - cz) / rz;
    for (let x = x0; x <= x1; x += 1) {
      const dx = (domain.minX + x / (n - 1) * width - cx) / rx;
      const radius = Math.hypot(dx, dz);
      if (radius <= 1) visit(x + z * n, radius);
    }
  }
}

/** Explicit preparation only. Max blending makes overlapping authored ellipses idempotent. */
export function seedFloorFilmSource(model: FloorStainModel, source: VolumeFloorFilmSource, domain: FloorStainDomain): number {
  let changed = 0;
  visitFloorFilmSourceCells(model, source, domain, (index, radius) => {
    const amount = Math.fround(source.fuelAmount * Math.min(1, (1 - radius) / 0.08));
    if (amount > model.fuel[index]) { model.fuel[index] = amount; changed += 1; }
  });
  if (changed) model.dirty = true;
  return changed;
}

export function igniteFloorFilmSource(model: FloorStainModel, source: VolumeFloorFilmSource, domain: FloorStainDomain): number {
  return igniteFloorFuel(model,
    source.centerXZ[0] + source.ignitionOffset[0] * source.radiiXZ[0],
    source.centerXZ[1] + source.ignitionOffset[1] * source.radiiXZ[1],
    source.ignitionRadius, 4, domain);
}

/** Removing prescribed VFX heat leaves the remaining stock and water intact. */
export function stopFloorFilmSource(model: FloorStainModel, source: VolumeFloorFilmSource, domain: FloorStainDomain): void {
  visitFloorFilmSourceCells(model, source, domain, (index) => { model.heat[index] = 0; });
  model.dirty = true;
}

/** Shared CPU stock inside the footprint, relative to its authored initial dose, capped at 100%. */
export function floorFilmSourceObservation(model: FloorStainModel, source: VolumeFloorFilmSource, domain: FloorStainDomain) {
  let stock = false;
  let active = false;
  let remaining = 0, initial = 0;
  visitFloorFilmSourceCells(model, source, domain, (index, radius) => {
    const prepared = Math.fround(source.fuelAmount * Math.min(1, (1 - radius) / .08));
    initial += prepared;
    remaining += Math.max(0, Math.min(prepared, model.fuel[index]));
    if (model.fuel[index] >= FLOOR_STAIN_SPREAD_FUEL_MIN) {
      stock = true;
      if (model.heat[index] > 0.55 && model.water[index] <= 0.28) active = true;
    }
  });
  return { state: active ? 'active' as const : stock ? 'cold' as const : 'spent' as const,
    stockFraction: initial > 0 ? remaining / initial : 0 };
}

/** CPU-only UI observation, on the existing metrics cadence; never a gas readback. */
export function floorFilmSourceState(model: FloorStainModel, source: VolumeFloorFilmSource, domain: FloorStainDomain): 'cold' | 'active' | 'spent' {
  return floorFilmSourceObservation(model, source, domain).state;
}
