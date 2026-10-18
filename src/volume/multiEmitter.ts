import { parseDirectionalSource } from './directionalSource.ts';
import {parseBurstEvents} from '../interactions/burstTimeline.ts';
import type {
  VolumeControls,
  VolumeEmitterLifecycleState,
  VolumeEmitterSettings,
  VolumeEmitterInstanceInfo,
} from '../types';
import { sanitizeFloorFilmSource } from '../interactions/floorFilmSource.ts';
import { sanitizeWoodVfxSource } from '../interactions/woodVfxSource.ts';

export const MAX_VOLUME_EMITTERS = 8;
export const MIN_EMITTER_SURFACE_SAMPLES = 128;

export function isEmitterSourceActive(emitter: Pick<VolumeEmitterInstanceInfo, 'settings' | 'envelope' | 'floorFilmSourceState' | 'woodVfxPhase'>): boolean {
  if (emitter.settings.floorFilmSource) return emitter.floorFilmSourceState === 'active';
  if (emitter.settings.woodVfxSource) return emitter.woodVfxPhase === 'burning' && emitter.envelope > 0.0001;
  return emitter.envelope > 0.0001;
}

export interface EmitterBudgetRequest {
  id: string;
  requested: number;
  enabled: boolean;
}

export interface EmitterLifecycleRuntime {
  state: VolumeEmitterLifecycleState;
  envelope: number;
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function createEmitterSettingsFromControls(
  controls: VolumeControls,
): VolumeEmitterSettings {
  return sanitizeEmitterSettings({
    smokeDensity: controls.smokeDensity,
    temperature: controls.temperature,
    surfaceEmissionRate: controls.surfaceEmissionRate,
    surfaceSampleCount: controls.surfaceSampleCount,
    motionBoost: controls.motionBoost,
    windStrength: controls.windStrength,
    autoRotate: controls.autoRotateEmitter,
    ignitionDuration: 0.65,
    extinctionDuration: 1.1,
    timelineEnabled: false,
    igniteAt: 0,
    extinguishAt: 6,
  });
}

export function sanitizeEmitterSettings(
  settings: VolumeEmitterSettings,
): VolumeEmitterSettings {
  const igniteAt = clamp(finiteOr(settings.igniteAt, 0), 0, 120);
  const extinguishAt = clamp(
    finiteOr(settings.extinguishAt, Math.max(igniteAt + 0.1, 6)),
    igniteAt + 0.05,
    180,
  );
  const directionalSource = parseDirectionalSource(settings.directionalSource);
  const burstEvents=parseBurstEvents(settings.burstEvents);
  const floorFilmSource = sanitizeFloorFilmSource(settings.floorFilmSource);
  const woodVfxSource = sanitizeWoodVfxSource(settings.woodVfxSource);
  if (settings.vfxSeedShape !== undefined && settings.vfxSeedShape !== 'upward-disc-v1') {
    throw new Error('Forme de source VFX inconnue.');
  }
  if (settings.vfxSeedShape && (directionalSource || floorFilmSource || woodVfxSource)) {
    throw new Error('La source de mèche VFX ne peut pas combiner une autre source prescrite.');
  }
  if (directionalSource && (floorFilmSource || woodVfxSource)) throw new Error('Une source directionnelle ne peut pas combiner film ou bois VFX.');
  if (floorFilmSource && woodVfxSource) throw new Error('Un émetteur ne peut pas combiner un film au sol et une source de bois VFX.');
  return {
    ...(burstEvents?{burstEvents}:{}),
    ...(directionalSource ? { directionalSource } : {}),
    ...(floorFilmSource ? { floorFilmSource } : {}),
    ...(woodVfxSource ? { woodVfxSource } : {}),
    ...(settings.vfxSeedShape ? { vfxSeedShape: settings.vfxSeedShape } : {}),
    smokeDensity: clamp(finiteOr(settings.smokeDensity, 0), 0, 20),
    temperature: clamp(finiteOr(settings.temperature, 0), 0, 12),
    surfaceEmissionRate: clamp(finiteOr(settings.surfaceEmissionRate, 0), 0, 2),
    surfaceSampleCount: Math.round(clamp(
      finiteOr(settings.surfaceSampleCount, MIN_EMITTER_SURFACE_SAMPLES),
      MIN_EMITTER_SURFACE_SAMPLES,
      131_072,
    )),
    motionBoost: clamp(finiteOr(settings.motionBoost, 0), 0, 0.5),
    windStrength: clamp(finiteOr(settings.windStrength, 0), 0, 50),
    autoRotate: Boolean(settings.autoRotate),
    ignitionDuration: clamp(finiteOr(settings.ignitionDuration, 0.65), 0.05, 20),
    extinctionDuration: clamp(finiteOr(settings.extinctionDuration, 1.1), 0.05, 30),
    timelineEnabled: Boolean(settings.timelineEnabled),
    igniteAt,
    extinguishAt,
  };
}

/**
 * Deterministic water-filling allocator. Requests that are disabled receive zero.
 * Enabled requests share the global capacity while never exceeding their request.
 */
export function allocateEmitterSampleBudget(
  requests: readonly EmitterBudgetRequest[],
  capacity: number,
): Map<string, number> {
  const result = new Map<string, number>();
  for (const request of requests) result.set(request.id, 0);

  const safeCapacity = Math.max(0, Math.floor(finiteOr(capacity, 0)));
  const active = requests.reduce<Array<{ id: string; requested: number; allocated: number }>>(
    (enabled, request) => {
      if (request.enabled && request.requested > 0) {
        enabled.push({
          id: request.id,
          requested: Math.max(0, Math.floor(request.requested)),
          allocated: 0,
        });
      }
      return enabled;
    },
    [],
  );
  if (safeCapacity === 0 || active.length === 0) return result;

  const totalRequested = active.reduce((sum, request) => sum + request.requested, 0);
  if (totalRequested <= safeCapacity) {
    for (const request of active) result.set(request.id, request.requested);
    return result;
  }

  let remaining = safeCapacity;
  const minimumShare = Math.min(
    MIN_EMITTER_SURFACE_SAMPLES,
    Math.floor(safeCapacity / active.length),
  );
  for (const request of active) {
    const allocation = Math.min(request.requested, minimumShare);
    request.allocated = allocation;
    remaining -= allocation;
  }

  while (remaining > 0) {
    const candidates = active.filter((request) => request.allocated < request.requested);
    if (candidates.length === 0) break;
    const residualTotal = candidates.reduce(
      (sum, request) => sum + (request.requested - request.allocated),
      0,
    );
    if (residualTotal <= 0) break;

    let distributed = 0;
    const ranked = candidates.map((request, index) => {
      const exact = remaining * (request.requested - request.allocated) / residualTotal;
      const integer = Math.min(
        request.requested - request.allocated,
        Math.floor(exact),
      );
      request.allocated += integer;
      distributed += integer;
      return { request, fraction: exact - Math.floor(exact), index };
    });
    remaining -= distributed;
    if (remaining <= 0) break;

    ranked.sort((left, right) => (
      right.fraction - left.fraction
      || left.request.id.localeCompare(right.request.id)
      || left.index - right.index
    ));
    let progressed = false;
    for (const item of ranked) {
      if (remaining <= 0) break;
      if (item.request.allocated >= item.request.requested) continue;
      item.request.allocated += 1;
      remaining -= 1;
      progressed = true;
    }
    if (!progressed) break;
  }

  for (const request of active) result.set(request.id, request.allocated);
  return result;
}

export function beginIgnition(
  runtime: EmitterLifecycleRuntime,
): EmitterLifecycleRuntime {
  if (runtime.envelope >= 1 && runtime.state === 'burning') return runtime;
  return { state: 'igniting', envelope: clamp(runtime.envelope, 0, 1) };
}

export function beginExtinction(
  runtime: EmitterLifecycleRuntime,
): EmitterLifecycleRuntime {
  if (runtime.envelope <= 0 && runtime.state === 'off') return runtime;
  return { state: 'extinguishing', envelope: clamp(runtime.envelope, 0, 1) };
}

export function advanceEmitterLifecycle(
  runtime: EmitterLifecycleRuntime,
  settings: VolumeEmitterSettings,
  deltaSeconds: number,
): EmitterLifecycleRuntime {
  const delta = Math.max(0, finiteOr(deltaSeconds, 0));
  if (runtime.state === 'igniting') {
    const envelope = clamp(
      runtime.envelope + delta / Math.max(settings.ignitionDuration, 0.05),
      0,
      1,
    );
    return envelope >= 1
      ? { state: 'burning', envelope: 1 }
      : { state: 'igniting', envelope };
  }
  if (runtime.state === 'extinguishing') {
    const envelope = clamp(
      runtime.envelope - delta / Math.max(settings.extinctionDuration, 0.05),
      0,
      1,
    );
    return envelope <= 0
      ? { state: 'off', envelope: 0 }
      : { state: 'extinguishing', envelope };
  }
  if (runtime.state === 'burning') return { state: 'burning', envelope: 1 };
  return { state: 'off', envelope: 0 };
}
