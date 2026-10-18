/** Bounded, prescribed VFX. No fluid sampling, thermal reaction or wall clock. */
import { INTERACTION_PARTICLE_KIND_CODE, removeInteractionParticle, type InteractionParticlePoolModel } from './interactionParticlePool.ts';
export const AMBIENT_EMBER_MAX_RATE = 40;
export const AMBIENT_EMBER_POOL_FRACTION = .3;
export interface AmbientEmberSource {
  x: number; y: number; z: number; radiusX: number; radiusZ: number;
  activity: number; surfaceEmissionRate: number; strength: number;
}
export interface AmbientEmberRng { state: number; carry: number }
export interface AmbientEmberState extends AmbientEmberRng { source: AmbientEmberSource }
export function sanitizeEmbers(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}
const finite = (v: number, fallback = 0) => Number.isFinite(v) ? v : fallback;
export function createAmbientEmberState(id: string, slot: number): AmbientEmberState {
  let seed = (0x811c9dc5 ^ slot) >>> 0;
  for (let i = 0; i < id.length; i++) seed = Math.imul(seed ^ id.charCodeAt(i), 16777619) >>> 0;
  return { state: seed, carry: 0, source: { x: 0, y: 0, z: 0, radiusX: .1, radiusZ: .1, activity: 0, surfaceEmissionRate: 0, strength: 0 } };
}
function random(rng: AmbientEmberRng): number {
  rng.state = (Math.imul(rng.state, 1664525) + 1013904223) >>> 0;
  return rng.state / 0x100000000;
}

/** One fixed simulated step. Scheduled births consume RNG even when the pool is full. */
export function spawnAmbientEmbers(pool: InteractionParticlePoolModel, emitter: AmbientEmberSource, delta: number, rng: AmbientEmberRng): number {
  const dt = Math.min(.05, Math.max(0, finite(delta)));
  const rate = Math.min(AMBIENT_EMBER_MAX_RATE, 20 * Math.max(0, finite(emitter.surfaceEmissionRate))
    * sanitizeEmbers(emitter.activity) * sanitizeEmbers(emitter.strength));
  rng.carry += rate * dt;
  const births = Math.floor(rng.carry); rng.carry -= births;
  const cap = Math.floor(pool.capacity * AMBIENT_EMBER_POOL_FRACTION);
  let spawned = 0;
  for (let birth = 0; birth < births; birth++) {
    const angle = random(rng) * Math.PI * 2, radius = Math.sqrt(random(rng));
    const up = random(rng), driftX = random(rng) - .5, driftZ = random(rng) - .5;
    const life = .8 + random(rng) * 1.7, diameter = 2 + random(rng) * 4;
    if (pool.count >= pool.capacity || pool.ambientCount >= cap) continue;
    const index = pool.count++, offset = index * 3;
    pool.positions[offset] = finite(emitter.x) + Math.cos(angle) * radius * Math.min(1.5, Math.max(.02, finite(emitter.radiusX, .1)));
    pool.positions[offset + 1] = finite(emitter.y);
    pool.positions[offset + 2] = finite(emitter.z) + Math.sin(angle) * radius * Math.min(1.5, Math.max(.02, finite(emitter.radiusZ, .1)));
    pool.velocities[offset] = driftX * .45; pool.velocities[offset + 1] = .8 + up; pool.velocities[offset + 2] = driftZ * .45;
    pool.ages[index] = 0; pool.lifetimes[index] = life; pool.kinds[index] = INTERACTION_PARTICLE_KIND_CODE.ember;
    pool.ambient[index] = 1; pool.sizesPx[index] = diameter;
    pool.baseColors[offset] = pool.colors[offset] = 3.2;
    pool.baseColors[offset + 1] = pool.colors[offset + 1] = 2.7;
    pool.baseColors[offset + 2] = pool.colors[offset + 2] = 1.35;
    pool.ambientCount++; pool.spawnedCount++; pool.writeSerial++; spawned++;
  }
  return spawned;
}

/** Curl components use the other two axes; divergence is analytically zero. */
export function ambientCurlComponent(a: number, b: number, phase: number): number {
  return Math.cos(.8 * a + phase) + Math.sin(.8 * b + phase);
}
export function stepAmbientEmbers(pool: InteractionParticlePoolModel, delta: number): void {
  const dt = Math.min(.05, Math.max(0, finite(delta))); if (!dt || !pool.ambientCount) return;
  const drag = Math.exp(-dt * 1.1);
  let index = 0;
  while (index < pool.count) {
    if (!pool.ambient[index]) { index++; continue; }
    const offset = index * 3;
    pool.ages[index] += dt;
    if (pool.ages[index] >= pool.lifetimes[index]) { removeInteractionParticle(pool, index); continue; }
    const x = pool.positions[offset], y = pool.positions[offset + 1], z = pool.positions[offset + 2], phase = pool.ages[index] * .7;
    pool.velocities[offset] = pool.velocities[offset] * drag + ambientCurlComponent(y, z, phase) * .3 * dt;
    pool.velocities[offset + 1] = pool.velocities[offset + 1] * drag + (1.4 + ambientCurlComponent(z, x, phase) * .15) * dt;
    pool.velocities[offset + 2] = pool.velocities[offset + 2] * drag + ambientCurlComponent(x, y, phase) * .3 * dt;
    for (let axis = 0; axis < 3; axis++) pool.positions[offset + axis] += pool.velocities[offset + axis] * dt;
    const t = pool.ages[index] / pool.lifetimes[index], fade = Math.sqrt(1 - t);
    if (t < .45) {
      const blend = t / .45;
      pool.colors[offset] = (3.2 - 2 * blend) * fade;
      pool.colors[offset + 1] = (2.7 - 2.45 * blend) * fade;
      pool.colors[offset + 2] = (1.35 - 1.315 * blend) * fade;
    } else {
      const blend = (t - .45) / .55;
      pool.colors[offset] = (1.2 - 1.1 * blend) * fade;
      pool.colors[offset + 1] = (.25 - .248 * blend) * fade;
      pool.colors[offset + 2] = (.035 - .035 * blend) * fade;
    }
    index++;
  }
}

/** Convert a requested CSS-pixel diameter into a billboard's world diameter. */
export function ambientEmberWorldDiameter(pixels: number, viewDepth: number, viewportHeight: number, verticalFov: number, orthoSpan = 0): number {
  const span = orthoSpan > 0 ? orthoSpan : 2 * Math.max(.01, finite(viewDepth, 1)) * Math.tan(Math.min(170, Math.max(1, finite(verticalFov, 40))) * Math.PI / 360);
  return Math.min(6, Math.max(2, finite(pixels, 2))) * span / Math.max(1, finite(viewportHeight, 1));
}
