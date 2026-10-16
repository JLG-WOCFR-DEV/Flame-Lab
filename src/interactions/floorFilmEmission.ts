/** One-way VFX source from the CPU film into the existing gas resolve. */
import type { FloorStainModel } from './floorStainModel.ts';
import { FLOOR_STAIN_SPREAD_FUEL_MIN } from './floorStainModel.ts';
import { FLOOR_STAIN_FRONT_HOT, FLOOR_STAIN_FRONT_WET } from './floorStainFront.ts';

export const FLOOR_FILM_GAS_SOURCE_METHOD = 'visual-floor-film-gas-source-v1' as const;
/** Artistic lift of the shallow VFX source; not an impermeable-wall condition. */
export const FLOOR_FILM_BOUNDARY_LIFT_METHOD = 'hot-film-bounded-floor-sponge-v1' as const;
export const FLOOR_FILM_BOUNDARY_MIN_RETENTION = 0.35;
// Artistic inflow rates: a hot cell leaves the shallow source layer quickly.
// The gas resolve still clamps temperature to its existing [0, 12] range.
export const FLOOR_FILM_GAS_DENSITY_RATE = 18;
export const FLOOR_FILM_GAS_TEMPERATURE_RATE = 180;
export const FLOOR_FILM_GAS_LAYER_MIN = 0.32;

/** Derived R8 mask; never a second stock, snapshot field, or GPU readback. */
export function packFloorFilmEmission(model: FloorStainModel, target: Uint8Array): boolean {
  if (target.length !== model.fuel.length) throw new Error('Invalid floor film emission mask size.');
  let active = false;
  for (let index = 0; index < target.length; index += 1) {
    const fuel = model.fuel[index];
    const heat = model.heat[index];
    const water = model.water[index];
    const eligible = Number.isFinite(fuel) && Number.isFinite(heat) && Number.isFinite(water)
      && fuel >= FLOOR_STAIN_SPREAD_FUEL_MIN && heat > FLOOR_STAIN_FRONT_HOT
      && water <= FLOOR_STAIN_FRONT_WET;
    const strength = eligible
      ? Math.min(1, fuel) * Math.min(1, (heat - FLOOR_STAIN_FRONT_HOT) / 0.3)
      : 0;
    const packed = Math.round(Math.max(0, strength) * 255);
    target[index] = packed;
    active ||= packed > 0;
  }
  return active;
}
