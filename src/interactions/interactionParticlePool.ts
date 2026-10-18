import type { InteractionStrokeV1, VolumeInteractionKind } from './interactionStroke';

export const INTERACTION_PARTICLE_POOL_METHOD = 'bounded-interaction-particle-pool-v1' as const;
export const MAX_INTERACTION_PARTICLES = 512;
export const MAX_INTERACTION_PARTICLES_PER_STROKE = 256;

export type InteractionParticleKind = 'spark' | 'ember' | 'water' | 'fuel' | 'burst';
export type InteractionParticleQualityRole = 'interactive' | 'validation' | 'fidelity';

export const INTERACTION_PARTICLE_KIND_CODE: Record<InteractionParticleKind, number> = {
  spark: 1,
  ember: 2,
  water: 3,
  fuel: 4,
  burst: 5,
};

const PARTICLE_COLORS: Record<InteractionParticleKind, readonly [number, number, number]> = {
  spark: [1, 0.74, 0.18],
  ember: [1, 0.24, 0.035],
  water: [0.08, 0.58, 1],
  fuel: [1, 0.5, 0.08],
  burst: [1, 0.74, 0.18],
};

export interface InteractionParticlePoolModel {
  readonly method: typeof INTERACTION_PARTICLE_POOL_METHOD;
  readonly capacity: number;
  count: number;
  ambientCount: number;
  readonly ambient: Uint8Array;
  readonly sizesPx: Float32Array;
  writeSerial: number;
  spawnedCount: number;
  recycledCount: number;
  readonly positions: Float32Array;
  readonly velocities: Float32Array;
  readonly colors: Float32Array;
  readonly baseColors: Float32Array;
  readonly ages: Float32Array;
  readonly lifetimes: Float32Array;
  readonly kinds: Uint8Array;
}

export interface InteractionParticleSpawnOptions {
  qualityRole?: InteractionParticleQualityRole;
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function hash32(value: number): number {
  let hash = value >>> 0;
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

function random01(seed: number, pointIndex: number, particleIndex: number, channel: number): number {
  const mixed = (seed >>> 0)
    ^ Math.imul(pointIndex + 1, 0x9e3779b1)
    ^ Math.imul(particleIndex + 1, 0x85ebca6b)
    ^ Math.imul(channel + 1, 0xc2b2ae35);
  return hash32(mixed) / 0xffff_ffff;
}

function particleKindForInteraction(
  kind: VolumeInteractionKind,
  particleIndex: number,
): InteractionParticleKind {
  if (kind === 'ignition' || kind === 'flamethrower') {
    return particleIndex % 3 === 0 ? 'ember' : 'spark';
  }
  if (kind === 'water') return 'water';
  return 'fuel';
}

function particlesPerPoint(
  kind: VolumeInteractionKind,
  amountPerSecond: number,
  qualityRole: InteractionParticleQualityRole,
): number {
  const base = kind === 'water' ? 12 : kind === 'flamethrower' ? 16 : kind === 'ignition' ? 6 : 8;
  const roleScale = qualityRole === 'fidelity' ? 1.75 : qualityRole === 'validation' ? 1.35 : 1;
  const amountScale = Math.sqrt(clamp(finiteOr(amountPerSecond, 1), 0.05, 4));
  return Math.max(1, Math.min(20, Math.round(base * roleScale * amountScale)));
}

export function createInteractionParticlePoolModel(
  requestedCapacity = MAX_INTERACTION_PARTICLES,
): InteractionParticlePoolModel {
  const capacity = Math.max(1, Math.min(
    MAX_INTERACTION_PARTICLES,
    Math.floor(finiteOr(requestedCapacity, MAX_INTERACTION_PARTICLES)),
  ));
  return {
    method: INTERACTION_PARTICLE_POOL_METHOD,
    capacity,
    count: 0,
    ambientCount: 0,
    ambient: new Uint8Array(capacity),
    sizesPx: new Float32Array(capacity),
    writeSerial: 0,
    spawnedCount: 0,
    recycledCount: 0,
    positions: new Float32Array(capacity * 3),
    velocities: new Float32Array(capacity * 3),
    colors: new Float32Array(capacity * 3),
    baseColors: new Float32Array(capacity * 3),
    ages: new Float32Array(capacity),
    lifetimes: new Float32Array(capacity),
    kinds: new Uint8Array(capacity),
  };
}

function writeParticle(
  pool: InteractionParticlePoolModel,
  slot: number,
  stroke: InteractionStrokeV1,
  pointIndex: number,
  particleIndex: number,
): void {
  const point = stroke.points[pointIndex];
  const kind = stroke.flamethrowerEnvelope === 'smooth-flamethrower-v1' && stroke.kind === 'flamethrower'
    ? 'spark' : particleKindForInteraction(stroke.kind, particleIndex);
  const code = INTERACTION_PARTICLE_KIND_CODE[kind];
  const radius = clamp(finiteOr(stroke.radius, 0.45), 0.05, 3);
  const amount = clamp(finiteOr(stroke.amountPerSecond, 1), 0.05, 4);
  const angle = random01(stroke.seed, pointIndex, particleIndex, 0) * Math.PI * 2;
  const radial = radius * (0.035 + random01(stroke.seed, pointIndex, particleIndex, 1) * 0.13);
  const jitterX = Math.cos(angle) * radial;
  const jitterZ = Math.sin(angle) * radial;
  const positionOffset = slot * 3;
  const velocityOffset = positionOffset;
  const speedNoise = random01(stroke.seed, pointIndex, particleIndex, 2);
  const driftNoise = random01(stroke.seed, pointIndex, particleIndex, 3) - 0.5;

  pool.positions[positionOffset] = point.x + jitterX;
  pool.positions[positionOffset + 1] = point.y;
  pool.positions[positionOffset + 2] = point.z + jitterZ;

  if (kind === 'spark' || kind === 'ember') {
    const emberScale = kind === 'ember' ? 0.62 : 1;
    const jet = stroke.kind === 'flamethrower' && stroke.direction
      ? stroke.direction
      : { x: 0, y: 1, z: 0 };
    if (stroke.kind === 'flamethrower') {
      const stream = clamp(finiteOr(stroke.streamLength, radius * 6), 0.6, 14);
      const along = (stroke.flamethrowerEnvelope === 'smooth-flamethrower-v1' ? Math.min(.15, stream * .025) : stream)
        * (random01(stroke.seed, pointIndex, particleIndex, 4) ** 0.62);
      const spread = (0.03 + along / stream * 0.55) * radius;
      pool.positions[positionOffset] += jet.x * along + jitterX * spread * 8;
      pool.positions[positionOffset + 1] += jet.y * along + 0.02;
      pool.positions[positionOffset + 2] += jet.z * along + jitterZ * spread * 8;
      const jetSpeed = (16.5 + speedNoise * 7.5) * Math.sqrt(amount) * emberScale;
      pool.velocities[velocityOffset] = jet.x * jetSpeed + jitterX * 3.4 + driftNoise * 0.45;
      pool.velocities[velocityOffset + 1] = jet.y * jetSpeed + 0.12 * emberScale;
      pool.velocities[velocityOffset + 2] = jet.z * jetSpeed + jitterZ * 3.4 - driftNoise * 0.32;
      pool.lifetimes[slot] = kind === 'ember'
        ? 0.28 + speedNoise * 0.32 + along * 0.04
        : 0.16 + speedNoise * 0.18 + along * 0.03;
    } else {
      pool.velocities[velocityOffset] = (jitterX * 3.5 + driftNoise * 0.45) * emberScale;
      pool.velocities[velocityOffset + 1] = (1.05 + speedNoise * 1.8) * emberScale * Math.sqrt(amount);
      pool.velocities[velocityOffset + 2] = (jitterZ * 3.5 - driftNoise * 0.35) * emberScale;
      pool.lifetimes[slot] = kind === 'ember'
        ? 1.15 + speedNoise * 1.15
        : 0.55 + speedNoise * 0.65;
    }
  } else {
    const lift = radius * (kind === 'water' ? 1.1 : 0.7);
    pool.positions[positionOffset + 1] += lift * (0.55 + speedNoise * 1.15);
    const fallSpeed = kind === 'water' ? 0.55 + speedNoise * 0.75 : 0.45 + speedNoise * 0.7;
    pool.velocities[velocityOffset] = jitterX * 2.6 + driftNoise * 0.18;
    pool.velocities[velocityOffset + 1] = -fallSpeed;
    pool.velocities[velocityOffset + 2] = jitterZ * 2.6 - driftNoise * 0.14;
    pool.lifetimes[slot] = kind === 'water'
      ? 1.35 + speedNoise * 0.95
      : 1.1 + speedNoise * 0.85;
  }

  const color = PARTICLE_COLORS[kind];
  pool.baseColors[positionOffset] = color[0];
  pool.baseColors[positionOffset + 1] = color[1];
  pool.baseColors[positionOffset + 2] = color[2];
  pool.colors[positionOffset] = color[0];
  pool.colors[positionOffset + 1] = color[1];
  pool.colors[positionOffset + 2] = color[2];
  pool.ages[slot] = 0;
  pool.kinds[slot] = code;
  pool.ambient[slot] = 0;
  pool.sizesPx[slot] = 0;
}

/** Gesture-time only. The work is deterministically capped and older particles
 * are recycled when the fixed pool is full. */
export function spawnInteractionStrokeParticles(
  pool: InteractionParticlePoolModel,
  stroke: InteractionStrokeV1,
  options: InteractionParticleSpawnOptions = {},
): number {
  if (!stroke || stroke.schemaVersion !== 1 || stroke.points.length === 0) return 0;
  const qualityRole = options.qualityRole ?? 'interactive';
  const perPoint = particlesPerPoint(stroke.kind, stroke.amountPerSecond, qualityRole);
  const requested = stroke.points.length * perPoint;
  const stride = Math.max(1, Math.ceil(requested / MAX_INTERACTION_PARTICLES_PER_STROKE));
  let candidate = 0;
  let spawned = 0;
  for (let pointIndex = 0; pointIndex < stroke.points.length; pointIndex += 1) {
    for (let particleIndex = 0; particleIndex < perPoint; particleIndex += 1) {
      const selected = candidate % stride === 0;
      candidate += 1;
      if (!selected || spawned >= MAX_INTERACTION_PARTICLES_PER_STROKE) continue;
      let slot: number;
      if (pool.count < pool.capacity) {
        slot = pool.count;
        pool.count += 1;
      } else {
        slot = pool.writeSerial % pool.capacity;
        if (pool.ambientCount > 0) {
          // Gestures reclaim ambient slots before recycling another gesture.
          for (let index = 0; index < pool.count; index += 1) {
            if (pool.ambient[index]) { slot = index; break; }
          }
          pool.ambientCount -= pool.ambient[slot] ? 1 : 0;
        }
        pool.recycledCount += 1;
      }
      writeParticle(pool, slot, stroke, pointIndex, particleIndex);
      pool.writeSerial += 1;
      pool.spawnedCount += 1;
      spawned += 1;
    }
  }
  return spawned;
}

function copyParticle(pool: InteractionParticlePoolModel, target: number, source: number): void {
  const target3 = target * 3;
  const source3 = source * 3;
  for (let channel = 0; channel < 3; channel += 1) {
    pool.positions[target3 + channel] = pool.positions[source3 + channel];
    pool.velocities[target3 + channel] = pool.velocities[source3 + channel];
    pool.colors[target3 + channel] = pool.colors[source3 + channel];
    pool.baseColors[target3 + channel] = pool.baseColors[source3 + channel];
  }
  pool.ages[target] = pool.ages[source];
  pool.lifetimes[target] = pool.lifetimes[source];
  pool.kinds[target] = pool.kinds[source];
  pool.ambient[target] = pool.ambient[source];
  pool.sizesPx[target] = pool.sizesPx[source];
}

/** Swap-delete, also used by fixed-time ambient updates. */
export function removeInteractionParticle(pool: InteractionParticlePoolModel, index: number): void {
  if (index < 0 || index >= pool.count) return;
  if (pool.ambient[index]) pool.ambientCount -= 1;
  const last = pool.count - 1;
  if (index !== last) copyParticle(pool, index, last);
  pool.ambient[last] = 0;
  pool.count = last;
}

export function clearAmbientEmbers(pool: InteractionParticlePoolModel): void {
  let index = 0;
  while (index < pool.count) {
    if (pool.ambient[index]) removeInteractionParticle(pool, index);
    else index += 1;
  }
  pool.ambientCount = 0;
}

/** Internal CPU transaction restore; the geometry keeps its aliased arrays. */
export function restoreInteractionParticlePool(pool: InteractionParticlePoolModel, saved: InteractionParticlePoolModel): void {
  if (pool.capacity !== saved.capacity || pool.method !== saved.method) throw new Error('Pool de particules incompatible.');
  for (const key of ['positions', 'velocities', 'colors', 'baseColors', 'ages', 'lifetimes', 'kinds', 'ambient', 'sizesPx'] as const) {
    pool[key].set(saved[key]);
  }
  for (const key of ['count', 'ambientCount', 'writeSerial', 'spawnedCount', 'recycledCount'] as const) pool[key] = saved[key];
}

/** Frame-time update. It mutates only preallocated typed arrays and compacts
 * live particles in place so drawRange is always contiguous. */
export function stepInteractionParticlePool(
  pool: InteractionParticlePoolModel,
  deltaSeconds: number,
  floorY: number,
): number {
  if (pool.count === 0) return 0;
  const delta = clamp(finiteOr(deltaSeconds, 0), 0, 0.05);
  if (delta <= 0) return pool.count;
  const safeFloorY = finiteOr(floorY, -Infinity);
  let index = 0;
  while (index < pool.count) {
    if (pool.ambient[index] || pool.kinds[index]===INTERACTION_PARTICLE_KIND_CODE.burst) { index += 1; continue; }
    const offset = index * 3;
    const kind = pool.kinds[index];
    pool.ages[index] += delta;
    const gravity = kind === INTERACTION_PARTICLE_KIND_CODE.water
      ? -2.9
      : kind === INTERACTION_PARTICLE_KIND_CODE.fuel
        ? -2.7
        : kind === INTERACTION_PARTICLE_KIND_CODE.spark
          ? -0.42
          : 0.08;
    const drag = Math.exp(-delta * (
      kind === INTERACTION_PARTICLE_KIND_CODE.ember ? 1.25 : 0.65
    ));
    pool.velocities[offset] *= drag;
    pool.velocities[offset + 1] = pool.velocities[offset + 1] * drag + gravity * delta;
    pool.velocities[offset + 2] *= drag;
    pool.positions[offset] += pool.velocities[offset] * delta;
    pool.positions[offset + 1] += pool.velocities[offset + 1] * delta;
    pool.positions[offset + 2] += pool.velocities[offset + 2] * delta;

    const hitFloor = (
      kind === INTERACTION_PARTICLE_KIND_CODE.water
      || kind === INTERACTION_PARTICLE_KIND_CODE.fuel
    )
      && pool.positions[offset + 1] <= safeFloorY;
    const expired = pool.ages[index] >= pool.lifetimes[index];
    if (hitFloor || expired) {
      removeInteractionParticle(pool, index);
      continue;
    }

    const remaining = clamp(1 - pool.ages[index] / Math.max(0.001, pool.lifetimes[index]), 0, 1);
    const brightness = Math.sqrt(remaining);
    pool.colors[offset] = pool.baseColors[offset] * brightness;
    pool.colors[offset + 1] = pool.baseColors[offset + 1] * brightness;
    pool.colors[offset + 2] = pool.baseColors[offset + 2] * brightness;
    index += 1;
  }
  return pool.count;
}

export function resetInteractionParticlePool(pool: InteractionParticlePoolModel): void {
  pool.count = 0;
  pool.ambientCount = 0;
}
