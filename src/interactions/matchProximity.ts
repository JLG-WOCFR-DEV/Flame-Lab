import type { SurfaceMaterialAuthorState } from './materialPresets.ts';
import { surfaceMaterialPreset } from './materialPresets.ts';
import type { VolumeEmitterLifecycleState } from '../types.ts';

export const MATCH_PROXIMITY_METHOD = 'visual-match-proximity-v1' as const;
export const MATCH_FLAME_SCALE = .4;
export const MATCH_WARMTH_DECAY = .35;
export const MAX_MATCH_TARGETS = 8;
export interface MatchInteractionState {
  method: typeof MATCH_PROXIMITY_METHOD;
  point: readonly [number, number, number] | null;
  radius: number;
  startedAt: number;
  warmth: Map<string, number>;
}
export interface MatchWarmthTarget {
  id: string;
  material: SurfaceMaterialAuthorState;
  lifecycle: VolumeEmitterLifecycleState;
  enabled: boolean;
  /** Distance to CPU world bounds. This is a VFX proximity estimate. */
  distance: number;
}
export function createMatchInteraction(): MatchInteractionState {
  return { method: MATCH_PROXIMITY_METHOD, point: null, radius: .45, startedAt: 0, warmth: new Map() };
}
export function matchIgnitionThreshold(material: SurfaceMaterialAuthorState): number | null {
  if (!material || (material.presetId !== 'wood-v1' && material.presetId !== 'fabric-v1')
    || !Number.isFinite(material.initialFuelLoad) || material.initialFuelLoad <= 0) return null;
  const value = material.overrides?.ignitionThreshold;
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : surfaceMaterialPreset(material.presetId).coefficients.ignitionThreshold;
}
/** Integrated proximity dose with a slow leak, in artistic contact-time units.
 * No gas/solid temperature, moisture or simulated heat field is observed. */
export function advanceMatchWarmth(
  state: MatchInteractionState, targets: readonly MatchWarmthTarget[], delta: number,
): string[] {
  if (!Number.isFinite(delta) || delta <= 0) return [];
  const dt = Math.min(1 / 30, delta), leak = Math.exp(-MATCH_WARMTH_DECAY * dt);
  const radius = Number.isFinite(state.radius) ? Math.min(3, Math.max(.05, state.radius)) : .45;
  const visited = new Set<string>(), ignited: string[] = [];
  for (let index = 0; index < Math.min(MAX_MATCH_TARGETS, targets.length); index++) {
    const target = targets[index];
    if (visited.has(target.id)) continue;
    visited.add(target.id);
    const threshold = matchIgnitionThreshold(target.material);
    if (threshold === null || !target.enabled || target.lifecycle === 'burning' || target.lifecycle === 'igniting') {
      state.warmth.delete(target.id);
      continue;
    }
    const previous = state.warmth.get(target.id) ?? 0;
    const proximity = state.point && Number.isFinite(target.distance)
      ? Math.max(0, 1 - Math.max(0, target.distance) / radius) : 0;
    const warmth = Math.max(0, Number.isFinite(previous) ? previous : 0) * leak
      + proximity * (1 - leak) / MATCH_WARMTH_DECAY;
    if (warmth > threshold && proximity > 0) {
      ignited.push(target.id);
      state.warmth.delete(target.id);
    } else if (warmth > 1e-6) state.warmth.set(target.id, warmth);
    else state.warmth.delete(target.id);
  }
  for (const id of state.warmth.keys()) if (!visited.has(id)) state.warmth.delete(id);
  return ignited;
}
export function distanceToMatchBounds(
  point: readonly [number, number, number],
  minimum: { x: number; y: number; z: number }, maximum: { x: number; y: number; z: number },
): number {
  return Math.hypot(Math.max(0, minimum.x-point[0], point[0]-maximum.x),
    Math.max(0, minimum.y-point[1], point[1]-maximum.y), Math.max(0, minimum.z-point[2], point[2]-maximum.z));
}
