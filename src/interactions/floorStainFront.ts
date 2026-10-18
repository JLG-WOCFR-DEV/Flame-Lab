/** Time-driven presentation of the existing visual film, without chemistry. */
import {
  FLOOR_STAIN_SPREAD_FUEL_MIN, FLOOR_STAIN_HEAT_MAX, fadeFloorStain,
  type FloorStainDomain, type FloorStainModel,
} from './floorStainModel.ts';

export const FLOOR_STAIN_FRONT_METHOD = 'simulation-time-four-neighbor-visual-film-front-v1' as const;
export const FLOOR_STAIN_FRONT_SPEED = 0.35;
export const FLOOR_STAIN_FRONT_HOT = 0.55;
export const FLOOR_STAIN_FRONT_WET = 0.28;
export const FLOOR_STAIN_FRONT_STEP = 1 / 120;
export const FLOOR_STAIN_FRONT_MAX_SUBSTEPS = 6;

function relay(model: FloorStainModel, index: number): number {
  if (model.fuel[index] < FLOOR_STAIN_SPREAD_FUEL_MIN || model.water[index] > FLOOR_STAIN_FRONT_WET) return 0;
  return Math.min(1, Math.max(0, (model.heatScratch[index] - FLOOR_STAIN_FRONT_HOT) / 0.3));
}

function advanceFront(model: FloorStainModel, dt: number, rateX: number, rateZ: number): boolean {
  if (model.frontActive) model.heatScratch.set(model.heat);
  let changed = fadeFloorStain(model, dt);
  if (!model.frontActive) return changed;
  const size = model.resolution;
  let active = false;
  for (let z = 0; z < size; z += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = x + z * size;
      if (model.fuel[index] < FLOOR_STAIN_SPREAD_FUEL_MIN || model.water[index] > FLOOR_STAIN_FRONT_WET) continue;
      const old = model.heatScratch[index];
      const horizontal = Math.max(x > 0 ? relay(model, index - 1) : 0, x + 1 < size ? relay(model, index + 1) : 0);
      const vertical = Math.max(z > 0 ? relay(model, index - size) : 0, z + 1 < size ? relay(model, index + size) : 0);
      // Read only previous-step heat: a newly hot texel cannot relay further
      // during this substep. Metric weights avoid a speed tied to resolution.
      const transported = dt * (rateX * horizontal + rateZ * vertical);
      const sustained = old >= FLOOR_STAIN_FRONT_HOT ? Math.max(old, 0.9) : model.heat[index];
      const next = Math.min(FLOOR_STAIN_HEAT_MAX, sustained + transported);
      if (next !== model.heat[index]) {
        model.heat[index] = next;
        changed = true;
      }
      if (next > 1e-4) active = true;
    }
  }
  model.frontActive = active;
  if (changed) model.dirty = true;
  return changed;
}

/**
 * At most 6 × resolution² cells and four neighbour probes per cell; no
 * allocation, flood-fill or GPU readback. Runtime calls once per fixed step.
 * The fuel/heat arrays remain the snapshot state; scratch/activity are derived.
 * Rollback: use fadeFloorStain(model, deltaSeconds) at the caller.
 */
export function advanceFloorStain(
  model: FloorStainModel, deltaSeconds: number, domain: FloorStainDomain,
): boolean {
  const width = domain.maxX - domain.minX;
  const depth = domain.maxZ - domain.minZ;
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0
    || !Number.isFinite(width) || !Number.isFinite(depth) || width <= 1e-5 || depth <= 1e-5) return false;
  const dt = Math.min(deltaSeconds, FLOOR_STAIN_FRONT_STEP * FLOOR_STAIN_FRONT_MAX_SUBSTEPS);
  const substeps = Math.max(1, Math.ceil(dt / FLOOR_STAIN_FRONT_STEP - 1e-9));
  const rateX = FLOOR_STAIN_FRONT_SPEED * (model.resolution - 1) / width;
  const rateZ = FLOOR_STAIN_FRONT_SPEED * (model.resolution - 1) / depth;
  let changed = false;
  for (let step = 0; step < substeps; step += 1) {
    changed = advanceFront(model, dt / substeps, rateX, rateZ) || changed;
  }
  return changed;
}
