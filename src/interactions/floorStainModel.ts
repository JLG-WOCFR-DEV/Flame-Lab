/**
 * CPU raster of a visual water/fuel film on the domain floor.
 *
 * On Fluide and above, this texture stores water/fuel/heat amounts (R/G/B)
 * for the studio floor node material, mixed with 3D dye. Économe has no 3D
 * floor sampling, so the same raster packs a cheap albedo (slate + oil + wet
 * + burn). Allumer / lance spread heat along connected fuel texels.
 * VFX-only: no mass, no SPH, no physical extinction.
 */

export const FLOOR_STAIN_METHOD = 'visual-floor-stain-v1' as const;
export const FLOOR_STAIN_RESOLUTION = 256;
export const FLOOR_STAIN_ALBEDO_RESOLUTION = 128;
export const FLOOR_STAIN_FADE_PER_SECOND = 0.038;
export const FLOOR_STAIN_FUEL_FADE_PER_SECOND = 0.012;
export const FLOOR_STAIN_HEAT_FADE_PER_SECOND = 1.55;
export const FLOOR_STAIN_BURN_FUEL_PER_SECOND = 2.2;
export const FLOOR_STAIN_WATER_MAX = 1;
export const FLOOR_STAIN_FUEL_MAX = 1;
export const FLOOR_STAIN_HEAT_MAX = 1;
export const FLOOR_STAIN_SPREAD_FUEL_MIN = 0.08;
export const FLOOR_STAIN_SPREAD_CELL_BUDGET = 2_048;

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
  heat: Float32Array;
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
    heat: new Float32Array(size * size),
    rgba: new Uint8ClampedArray(size * size * 4),
    dirty: packing === 'albedo',
  };
  if (model.packing === 'albedo') syncFloorStainRgba(model);
  return model;
}

export function resetFloorStain(model: FloorStainModel): void {
  model.water.fill(0);
  model.fuel.fill(0);
  model.heat.fill(0);
  model.rgba.fill(0);
  model.dirty = true;
}

export function syncFloorStainRgba(model: FloorStainModel): boolean {
  if (!model.dirty) return false;
  const { water, fuel, heat, rgba, packing } = model;
  for (let index = 0; index < water.length; index += 1) {
    const wet = clamp(water[index] ?? 0, 0, FLOOR_STAIN_WATER_MAX);
    const offset = index * 4;
    if (packing === 'albedo') {
      const oil = clamp(fuel[index] ?? 0, 0, FLOOR_STAIN_FUEL_MAX);
      const flame = clamp(heat[index] ?? 0, 0, FLOOR_STAIN_HEAT_MAX);
      const slateR = 18;
      const slateG = 21;
      const slateB = 24;
      const oilR = 18 + oil * 160;
      const oilG = 10 + oil * 72;
      const oilB = 4 + oil * 14;
      let stainedR = slateR + (oilR - slateR) * Math.min(1, oil * 1.35);
      let stainedG = slateG + (oilG - slateG) * Math.min(1, oil * 1.35);
      let stainedB = slateB + (oilB - slateB) * Math.min(1, oil * 1.35);
      const wetMix = Math.min(1, wet * 1.8);
      stainedR += (61 - stainedR) * wetMix;
      stainedG += (112 - stainedG) * wetMix;
      stainedB += (133 - stainedB) * wetMix;
      const burn = flame * (1 - wetMix);
      rgba[offset] = Math.round(stainedR + (255 - stainedR) * burn);
      rgba[offset + 1] = Math.round(stainedG + (118 - stainedG) * burn);
      rgba[offset + 2] = Math.round(stainedB + (32 - stainedB) * burn);
      rgba[offset + 3] = 255;
    } else {
      const oil = clamp(fuel[index] ?? 0, 0, FLOOR_STAIN_FUEL_MAX);
      const flame = clamp(heat[index] ?? 0, 0, FLOOR_STAIN_HEAT_MAX);
      rgba[offset] = Math.round(wet * 255);
      rgba[offset + 1] = Math.round(oil * 255);
      rgba[offset + 2] = Math.round(flame * 255);
      rgba[offset + 3] = 255;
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
  const { water, fuel, heat } = model;
  let changed = fadeChannel(water, Math.exp(-dt * FLOOR_STAIN_FADE_PER_SECOND));
  const idleFuelDecay = Math.exp(-dt * FLOOR_STAIN_FUEL_FADE_PER_SECOND);
  const heatDecay = Math.exp(-dt * FLOOR_STAIN_HEAT_FADE_PER_SECOND);
  for (let index = 0; index < fuel.length; index += 1) {
    const flame = heat[index] ?? 0;
    const wet = water[index] ?? 0;
    let nextFuel = fuel[index] ?? 0;
    let nextHeat = flame;
    if (nextFuel > 1e-4) {
      const burn = flame > 1e-4 ? Math.exp(-dt * FLOOR_STAIN_BURN_FUEL_PER_SECOND * flame) : 1;
      nextFuel = nextFuel * idleFuelDecay * burn;
      if (nextFuel < 1e-4) nextFuel = 0;
    } else {
      nextFuel = 0;
    }
    if (nextHeat > 1e-4) {
      nextHeat *= heatDecay * Math.exp(-dt * wet * 10);
      if (nextHeat < 1e-4) nextHeat = 0;
    } else {
      nextHeat = 0;
    }
    if (nextFuel !== fuel[index] || nextHeat !== heat[index]) {
      fuel[index] = nextFuel;
      heat[index] = nextHeat;
      changed = true;
    }
  }
  if (changed) model.dirty = true;
  return changed;
}

interface StampWindow {
  cx: number;
  cz: number;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  invTwoSigmaU: number;
  invTwoSigmaV: number;
}

function stampWindow(
  resolution: number,
  worldX: number,
  worldZ: number,
  radius: number,
  domain: FloorStainDomain,
): StampWindow | null {
  const width = finiteOr(domain.maxX, 0) - finiteOr(domain.minX, 0);
  const depth = finiteOr(domain.maxZ, 0) - finiteOr(domain.minZ, 0);
  if (!(width > 1e-5) || !(depth > 1e-5)) return null;
  const worldRadius = clamp(finiteOr(radius, 0.45), 0.05, 3);
  const u = (finiteOr(worldX, 0) - domain.minX) / width;
  const v = (finiteOr(worldZ, 0) - domain.minZ) / depth;
  const cx = u * (resolution - 1);
  const cz = v * (resolution - 1);
  const radiusU = (worldRadius / width) * (resolution - 1);
  const radiusV = (worldRadius / depth) * (resolution - 1);
  const radiusTexel = Math.max(radiusU, radiusV, 1);
  return {
    cx,
    cz,
    x0: Math.max(0, Math.floor(cx - radiusTexel * 2.2)),
    x1: Math.min(resolution - 1, Math.ceil(cx + radiusTexel * 2.2)),
    z0: Math.max(0, Math.floor(cz - radiusTexel * 2.2)),
    z1: Math.min(resolution - 1, Math.ceil(cz + radiusTexel * 2.2)),
    invTwoSigmaU: 1 / Math.max(1e-6, 2 * radiusU * radiusU),
    invTwoSigmaV: 1 / Math.max(1e-6, 2 * radiusV * radiusV),
  };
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
  const dose = clamp(finiteOr(amount, 0), 0, 4);
  if (dose <= 0) return 0;
  const region = stampWindow(resolution, worldX, worldZ, radius, domain);
  if (!region) return 0;
  let touched = 0;
  for (let z = region.z0; z <= region.z1; z += 1) {
    const dz = z - region.cz;
    for (let x: number = region.x0; x <= region.x1; x += 1) {
      const dx = x - region.cx;
      const weight = Math.exp(-(dx * dx * region.invTwoSigmaU + dz * dz * region.invTwoSigmaV));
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
  const quenched = quenchFloorHeat(model, worldX, worldZ, radius, amount * 1.4, domain);
  if (touched > 0 || quenched > 0) model.dirty = true;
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

export function quenchFloorHeat(
  model: FloorStainModel,
  worldX: number,
  worldZ: number,
  radius: number,
  amount: number,
  domain: FloorStainDomain,
): number {
  const dose = clamp(finiteOr(amount, 0), 0, 4);
  if (dose <= 0) return 0;
  const region = stampWindow(model.resolution, worldX, worldZ, radius, domain);
  if (!region) return 0;
  let touched = 0;
  for (let z = region.z0; z <= region.z1; z += 1) {
    const dz = z - region.cz;
    for (let x: number = region.x0; x <= region.x1; x += 1) {
      const dx = x - region.cx;
      const weight = Math.exp(-(dx * dx * region.invTwoSigmaU + dz * dz * region.invTwoSigmaV));
      if (weight < 0.02) continue;
      const index = x + z * model.resolution;
      const previous = model.heat[index] ?? 0;
      if (previous <= 0) continue;
      const next = previous * Math.exp(-dose * weight * 4.2);
      model.heat[index] = next < 1e-4 ? 0 : next;
      touched += 1;
    }
  }
  if (touched > 0) model.dirty = true;
  return touched;
}

const NEIGHBOR_DX = [1, -1, 0, 0];
const NEIGHBOR_DZ = [0, 0, 1, -1];

function addFloorHeat(model: FloorStainModel, index: number, added: number): number {
  const heatAdded = clamp(added, 0, FLOOR_STAIN_HEAT_MAX);
  if (heatAdded <= 0) return 0;
  const previous = model.heat[index] ?? 0;
  const next = clamp(previous + heatAdded, 0, FLOOR_STAIN_HEAT_MAX);
  const applied = next - previous;
  if (applied <= 0) return 0;
  model.heat[index] = next;
  const fuel = model.fuel[index] ?? 0;
  if (fuel > 0) {
    const burned = Math.min(fuel, applied * 0.38);
    model.fuel[index] = fuel - burned < 1e-4 ? 0 : fuel - burned;
  }
  return applied;
}

export function igniteFloorFuel(
  model: FloorStainModel,
  worldX: number,
  worldZ: number,
  radius: number,
  amount: number,
  domain: FloorStainDomain,
): number {
  const dose = clamp(finiteOr(amount, 0), 0, 4);
  if (dose <= 0) return 0;
  const region = stampWindow(model.resolution, worldX, worldZ, radius, domain);
  if (!region) return 0;
  const resolution = model.resolution;
  const queue = new Int32Array(FLOOR_STAIN_SPREAD_CELL_BUDGET);
  let head = 0;
  let tail = 0;
  let ignited = 0;

  const enqueue = (index: number): void => {
    if (tail >= FLOOR_STAIN_SPREAD_CELL_BUDGET) return;
    queue[tail] = index;
    tail += 1;
  };

  for (let z = region.z0; z <= region.z1; z += 1) {
    const dz = z - region.cz;
    for (let x: number = region.x0; x <= region.x1; x += 1) {
      const dx = x - region.cx;
      const weight = Math.exp(-(dx * dx * region.invTwoSigmaU + dz * dz * region.invTwoSigmaV));
      if (weight < 0.02) continue;
      const index = x + z * resolution;
      const wet = model.water[index] ?? 0;
      if (wet > 0.55) continue;
      const applied = addFloorHeat(model, index, dose * weight * (0.35 + (model.fuel[index] ?? 0)));
      if (applied <= 0) continue;
      ignited += 1;
      if ((model.fuel[index] ?? 0) >= FLOOR_STAIN_SPREAD_FUEL_MIN) enqueue(index);
    }
  }

  while (head < tail && ignited < FLOOR_STAIN_SPREAD_CELL_BUDGET) {
    const index = queue[head] ?? 0;
    head += 1;
    const x = index % resolution;
    const z = (index / resolution) | 0;
    const sourceHeat = model.heat[index] ?? 0;
    if (sourceHeat < 0.12) continue;
    for (let neighbor = 0; neighbor < 4; neighbor += 1) {
      const nx = x + (NEIGHBOR_DX[neighbor] ?? 0);
      const nz = z + (NEIGHBOR_DZ[neighbor] ?? 0);
      if (nx < 0 || nz < 0 || nx >= resolution || nz >= resolution) continue;
      const nextIndex = nx + nz * resolution;
      if ((model.water[nextIndex] ?? 0) > 0.28) continue;
      const neighborFuel = model.fuel[nextIndex] ?? 0;
      if (neighborFuel < FLOOR_STAIN_SPREAD_FUEL_MIN) continue;
      if ((model.heat[nextIndex] ?? 0) >= 0.55) continue;
      const applied = addFloorHeat(model, nextIndex, sourceHeat * 0.42 * neighborFuel);
      if (applied <= 0) continue;
      ignited += 1;
      enqueue(nextIndex);
    }
  }

  if (ignited > 0) model.dirty = true;
  return ignited;
}

export interface FloorStainSnapshot {
  method: typeof FLOOR_STAIN_METHOD;
  resolution: number;
  water: Float32Array;
  fuel: Float32Array;
  heat: Float32Array;
}

function channelHasFilm(channel: Float32Array): boolean {
  for (let index = 0; index < channel.length; index += 1) {
    if ((channel[index] ?? 0) > 1e-4) return true;
  }
  return false;
}

function sampleBilinear(
  channel: Float32Array,
  resolution: number,
  u: number,
  v: number,
): number {
  const x = clamp(u, 0, 1) * (resolution - 1);
  const z = clamp(v, 0, 1) * (resolution - 1);
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const x1 = Math.min(resolution - 1, x0 + 1);
  const z1 = Math.min(resolution - 1, z0 + 1);
  const tx = x - x0;
  const tz = z - z0;
  const i00 = channel[x0 + z0 * resolution] ?? 0;
  const i10 = channel[x1 + z0 * resolution] ?? 0;
  const i01 = channel[x0 + z1 * resolution] ?? 0;
  const i11 = channel[x1 + z1 * resolution] ?? 0;
  return i00 * (1 - tx) * (1 - tz)
    + i10 * tx * (1 - tz)
    + i01 * (1 - tx) * tz
    + i11 * tx * tz;
}

export function isFloorStainSnapshot(value: unknown): value is FloorStainSnapshot {
  if (!value || typeof value !== 'object') return false;
  const snapshot = value as FloorStainSnapshot;
  if (snapshot.method !== FLOOR_STAIN_METHOD) return false;
  const size = snapshot.resolution;
  if (!Number.isInteger(size) || size < 32 || size > 512) return false;
  const cells = size * size;
  return snapshot.water instanceof Float32Array && snapshot.water.length === cells
    && snapshot.fuel instanceof Float32Array && snapshot.fuel.length === cells
    && snapshot.heat instanceof Float32Array && snapshot.heat.length === cells;
}

export function snapshotFloorStain(model: FloorStainModel): FloorStainSnapshot | null {
  if (!channelHasFilm(model.water) && !channelHasFilm(model.fuel) && !channelHasFilm(model.heat)) {
    return null;
  }
  return {
    method: FLOOR_STAIN_METHOD,
    resolution: model.resolution,
    water: model.water.slice(),
    fuel: model.fuel.slice(),
    heat: model.heat.slice(),
  };
}

export function restoreFloorStain(
  model: FloorStainModel,
  snapshot: FloorStainSnapshot | null | undefined,
): boolean {
  if (!isFloorStainSnapshot(snapshot)) {
    resetFloorStain(model);
    return false;
  }
  const sourceSize = snapshot.resolution;
  const targetSize = model.resolution;
  if (sourceSize === targetSize) {
    model.water.set(snapshot.water);
    model.fuel.set(snapshot.fuel);
    model.heat.set(snapshot.heat);
  } else {
    const denom = Math.max(1, targetSize - 1);
    for (let z = 0; z < targetSize; z += 1) {
      const v = z / denom;
      for (let x = 0; x < targetSize; x += 1) {
        const u = x / denom;
        const index = x + z * targetSize;
        model.water[index] = clamp(
          sampleBilinear(snapshot.water, sourceSize, u, v),
          0,
          FLOOR_STAIN_WATER_MAX,
        );
        model.fuel[index] = clamp(
          sampleBilinear(snapshot.fuel, sourceSize, u, v),
          0,
          FLOOR_STAIN_FUEL_MAX,
        );
        model.heat[index] = clamp(
          sampleBilinear(snapshot.heat, sourceSize, u, v),
          0,
          FLOOR_STAIN_HEAT_MAX,
        );
      }
    }
  }
  model.dirty = true;
  return true;
}
