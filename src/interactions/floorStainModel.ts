/**
 * CPU raster of a visual water/fuel film on the domain floor.
 *
 * On Fluide and above, fuel appearance is sampled from the 3D dye field and
 * this texture only stores water amount for the studio floor node material.
 * Économe has no 3D floor sampling, so the same raster packs a cheap albedo
 * (slate + oil + wet). VFX-only: no mass, no SPH, no physical extinction.
 */

export const FLOOR_STAIN_METHOD = 'visual-floor-stain-v1' as const;
export const FLOOR_STAIN_RESOLUTION = 256;
export const FLOOR_STAIN_ALBEDO_RESOLUTION = 128;
export const FLOOR_STAIN_FADE_PER_SECOND = 0.038;
export const FLOOR_STAIN_FUEL_FADE_PER_SECOND = 0.012;
export const FLOOR_STAIN_WATER_MAX = 1;
export const FLOOR_STAIN_FUEL_MAX = 1;

export type FloorStainPacking = 'amount' | 'albedo';

export interface FloorStainDomain {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface FloorStainModel {
  method: typeof FLOOR_STAIN_METHOD;
  packing: FloorStainPacking;
  resolution: number;
  water: Float32Array;
  fuel: Float32Array;
  rgba: Uint8ClampedArray;
  dirty: boolean;
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function floorStainPlateScale(
  packing: FloorStainPacking,
  volumeWorldSize: { x: number; z: number },
): { width: number; depth: number } {
  if (packing === 'albedo') {
    return {
      width: Math.max(finiteOr(volumeWorldSize.x, 0.01), 0.01),
      depth: Math.max(finiteOr(volumeWorldSize.z, 0.01), 0.01),
    };
  }
  return {
    width: Math.max(finiteOr(volumeWorldSize.x, 0) * 1.42, 13),
    depth: Math.max(finiteOr(volumeWorldSize.z, 0) * 1.32, 15),
  };
}

export function createFloorStainModel(
  resolution = FLOOR_STAIN_RESOLUTION,
  packing: FloorStainPacking = 'amount',
): FloorStainModel {
  const size = Math.max(32, Math.min(512, Math.round(finiteOr(resolution, FLOOR_STAIN_RESOLUTION))));
  const model: FloorStainModel = {
    method: FLOOR_STAIN_METHOD,
    packing: packing === 'albedo' ? 'albedo' : 'amount',
    resolution: size,
    water: new Float32Array(size * size),
    fuel: new Float32Array(size * size),
    rgba: new Uint8ClampedArray(size * size * 4),
    dirty: packing === 'albedo',
  };
  if (model.packing === 'albedo') syncFloorStainRgba(model);
  return model;
}

export function resetFloorStain(model: FloorStainModel): void {
  model.water.fill(0);
  model.fuel.fill(0);
  model.rgba.fill(0);
  model.dirty = true;
}

export function syncFloorStainRgba(model: FloorStainModel): boolean {
  if (!model.dirty) return false;
  const { water, fuel, rgba, packing } = model;
  for (let index = 0; index < water.length; index += 1) {
    const wet = clamp(water[index] ?? 0, 0, FLOOR_STAIN_WATER_MAX);
    const offset = index * 4;
    if (packing === 'albedo') {
      const oil = clamp(fuel[index] ?? 0, 0, FLOOR_STAIN_FUEL_MAX);
      const slateR = 18;
      const slateG = 21;
      const slateB = 24;
      const oilR = 18 + oil * 160;
      const oilG = 10 + oil * 72;
      const oilB = 4 + oil * 14;
      const stainedR = slateR + (oilR - slateR) * Math.min(1, oil * 1.35);
      const stainedG = slateG + (oilG - slateG) * Math.min(1, oil * 1.35);
      const stainedB = slateB + (oilB - slateB) * Math.min(1, oil * 1.35);
      const wetMix = Math.min(1, wet * 1.8);
      rgba[offset] = Math.round(stainedR + (61 - stainedR) * wetMix);
      rgba[offset + 1] = Math.round(stainedG + (112 - stainedG) * wetMix);
      rgba[offset + 2] = Math.round(stainedB + (133 - stainedB) * wetMix);
      rgba[offset + 3] = 255;
    } else {
      const packed = Math.round(wet * 255);
      rgba[offset] = packed;
      rgba[offset + 1] = Math.round(packed * 0.72);
      rgba[offset + 2] = Math.round(packed * 0.88);
      rgba[offset + 3] = packed;
    }
  }
  model.dirty = false;
  return true;
}

function fadeChannel(
  channel: Float32Array,
  decay: number,
): boolean {
  let changed = false;
  for (let index = 0; index < channel.length; index += 1) {
    const previous = channel[index] ?? 0;
    if (previous <= 1e-4) {
      if (previous !== 0) {
        channel[index] = 0;
        changed = true;
      }
      continue;
    }
    const next = previous * decay;
    channel[index] = next < 1e-4 ? 0 : next;
    changed = true;
  }
  return changed;
}

export function fadeFloorStain(model: FloorStainModel, deltaSeconds: number): boolean {
  const dt = clamp(finiteOr(deltaSeconds, 0), 0, 0.05);
  if (dt <= 0) return false;
  const waterChanged = fadeChannel(
    model.water,
    Math.exp(-dt * FLOOR_STAIN_FADE_PER_SECOND),
  );
  const fuelChanged = fadeChannel(
    model.fuel,
    Math.exp(-dt * FLOOR_STAIN_FUEL_FADE_PER_SECOND),
  );
  const changed = waterChanged || fuelChanged;
  if (changed) model.dirty = true;
  return changed;
}

function stampChannel(
  channel: Float32Array,
  resolution: number,
  maximum: number,
  worldX: number,
  worldZ: number,
  radius: number,
  amount: number,
  domain: FloorStainDomain,
): number {
  const width = finiteOr(domain.maxX, 0) - finiteOr(domain.minX, 0);
  const depth = finiteOr(domain.maxZ, 0) - finiteOr(domain.minZ, 0);
  if (!(width > 1e-5) || !(depth > 1e-5)) return 0;
  const dose = clamp(finiteOr(amount, 0), 0, 4);
  const worldRadius = clamp(finiteOr(radius, 0.45), 0.05, 3);
  if (dose <= 0) return 0;
  const u = (finiteOr(worldX, 0) - domain.minX) / width;
  const v = (finiteOr(worldZ, 0) - domain.minZ) / depth;
  const cx = u * (resolution - 1);
  const cz = v * (resolution - 1);
  const radiusU = (worldRadius / width) * (resolution - 1);
  const radiusV = (worldRadius / depth) * (resolution - 1);
  const radiusTexel = Math.max(radiusU, radiusV, 1);
  const x0 = Math.max(0, Math.floor(cx - radiusTexel * 2.2));
  const x1 = Math.min(resolution - 1, Math.ceil(cx + radiusTexel * 2.2));
  const z0 = Math.max(0, Math.floor(cz - radiusTexel * 2.2));
  const z1 = Math.min(resolution - 1, Math.ceil(cz + radiusTexel * 2.2));
  const invTwoSigmaU = 1 / Math.max(1e-6, 2 * radiusU * radiusU);
  const invTwoSigmaV = 1 / Math.max(1e-6, 2 * radiusV * radiusV);
  let touched = 0;
  for (let z = z0; z <= z1; z += 1) {
    const dz = z - cz;
    for (let x = x0; x <= x1; x += 1) {
      const dx = x - cx;
      const weight = Math.exp(-(dx * dx * invTwoSigmaU + dz * dz * invTwoSigmaV));
      if (weight < 0.02) continue;
      const index = x + z * resolution;
      const next = clamp((channel[index] ?? 0) + dose * weight, 0, maximum);
      if (next === channel[index]) continue;
      channel[index] = next;
      touched += 1;
    }
  }
  return touched;
}

export function depositFloorWater(
  model: FloorStainModel,
  worldX: number,
  worldZ: number,
  radius: number,
  amount: number,
  domain: FloorStainDomain,
): number {
  const touched = stampChannel(
    model.water,
    model.resolution,
    FLOOR_STAIN_WATER_MAX,
    worldX,
    worldZ,
    radius,
    amount,
    domain,
  );
  if (touched > 0) model.dirty = true;
  return touched;
}

export function depositFloorFuel(
  model: FloorStainModel,
  worldX: number,
  worldZ: number,
  radius: number,
  amount: number,
  domain: FloorStainDomain,
): number {
  const touched = stampChannel(
    model.fuel,
    model.resolution,
    FLOOR_STAIN_FUEL_MAX,
    worldX,
    worldZ,
    radius,
    amount,
    domain,
  );
  if (touched > 0) model.dirty = true;
  return touched;
}
