import type { VolumeFloorFilmSource } from '../types';
import type { FloorStainDomain, FloorStainModel } from './floorStainModel.ts';
import { visitFloorFilmSourceCells } from './floorFilmSource.ts';

export const FLOOR_FILM_SURFACE_METHOD = 'authored-floor-film-gloss-to-residue-v1' as const;
export const FLOOR_FILM_SURFACE_PACKING = 'premultiplied-stock-heat-wet-coverage-unorm8-v1' as const;

/** Linear shader state, not sRGB. Premultiplication keeps bilinear samples at
 * the transparent edge from inventing a depleted or cold/wet state.
 * Reuses the existing presentation RGBA texture; no simulated field is changed. */
export function packFloorFilmSurfaceState(model: FloorStainModel, initial: Float32Array, rgba: Uint8Array): void {
  rgba.fill(0);
  for (let i = 0; i < model.fuel.length; i++) {
    if (initial[i] <= 0) continue;
    const offset = i * 4;
    const coverage = Math.min(1, initial[i]);
    rgba[offset] = Math.round(Math.max(0, Math.min(1, model.fuel[i] / initial[i])) * coverage * 255);
    rgba[offset + 1] = Math.round(Math.max(0, Math.min(1, (model.heat[i] - .25) / .55)) * coverage * 255);
    rgba[offset + 2] = Math.round(Math.max(0, Math.min(1, model.water[i] * 1.8)) * coverage * 255);
    rgba[offset + 3] = Math.round(coverage * 255);
  }
}

/** Initial footprint is derived from author intent, never a second simulated stock. */
export function packFloorFilmInitialFootprint(
  model: FloorStainModel, sources: readonly VolumeFloorFilmSource[], domain: FloorStainDomain,
  initial: Float32Array,
): void {
  initial.fill(0);
  for (const source of sources) visitFloorFilmSourceCells(model, source, domain, (index, radius) => {
    initial[index] = Math.max(initial[index], Math.fround(source.fuelAmount * Math.min(1, (1 - radius) / .08)));
  });
}
