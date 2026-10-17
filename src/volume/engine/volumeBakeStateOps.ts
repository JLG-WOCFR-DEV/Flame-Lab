/** CPU companions of the same-engine bake checkpoint; no portable scene keys. */
import { restoreInteractionParticlePool } from '../../interactions/interactionParticlePool.ts';
import { ensureInteractionParticlePool } from './volumeInteractionOps';
import { refreshFlameOpticalState } from './volumeFlameOpticalOps';
import {syncSteamAppearance} from './volumeSteamAppearance.ts';
import type * as THREE from 'three/webgpu';
import type { EngineAny, VolumeEngineCoreHost } from './volumeEngineHost';
type Host = VolumeEngineCoreHost & Record<string, EngineAny>;
const CPU_KEYS = [
  'fuelReactionActive', 'flameFieldReady', 'curlNoiseDirty', 'domainPressureDirty',
  'timelineClearTriggered', 'timelineClearDispatchPending', 'hybridBudget',
  'interactionStrokeQueue', 'interactionSustainStroke', 'interactionSustainParticleAt', 'flamethrowerGesture',
  'matchInteraction',
  'waterSteam', 'transientFlowForces',
  'breathSerial',
  'burstProcessedTick',
  'challengeRun',
  'challengeSerial',
  'interactionVelocityPending', 'interactionCapsuleCount', 'interactionCapsuleDeferredPointCount',
  'interactionCapsuleUploadRevision', 'interactionCapsuleDispatchCount', 'interactionCapsuleAppliedPointCount',
  'ambientEmberStates', 'interactionParticleSpawnedCount', 'interactionParticleRecycledCount',
  'interactionParticleAllocationCount', 'interactionParticleReleaseCount',
  'lastEffectiveRaySteps', 'lastEffectiveRenderScale', 'adaptiveRayActive', 'lastRenderScaleAppliedAt',
  'lastFieldMigrationReport', 'lastEmittedSampleWork', 'lastActiveEmitterSlots', 'lastResolveDispatched',
] as const;
const UNIFORM_KEYS = ['uRenderFrameIndex', 'uDt', 'uTurbulence', 'uFloorFilmLift', 'uInteractionCapsuleCount'] as const;
const CACHE_KEYS = ['signature', 'lastStep', 'lastTime', 'dirty', 'updates', 'skips'] as const;
export function captureBakeRuntimeState(host: Host) {
  const cpu = Object.fromEntries(CPU_KEYS.map(k => [k, structuredClone(host[k])]));
  const uniforms = Object.fromEntries(UNIFORM_KEYS.filter(k => host[k]).map(k => [k, host[k].value]));
  const lights = [...host.emitters.values()].map(r => ({ id: r.id,
    intensity: r.pointLight.intensity, distance: (r.pointLight as THREE.PointLight).distance, color: r.pointLight.color.clone(),
    previousPosition: r.previousPosition.clone(), velocity: r.velocity.clone(), speed: r.speed }));
  const cache = host.sceneLightCache;
  return { cpu, uniforms, lights,
    pool: host.interactionParticlePool ? structuredClone(host.interactionParticlePool) : null,
    capsuleArray: host.interactionCapsuleAttribute?.array.slice() ?? null,
    fillLight: host.interactionFillLight ? { intensity: host.interactionFillLight.intensity,
      position: host.interactionFillLight.position.clone(), color: host.interactionFillLight.color.clone() } : null,
    floorPresentation: host.floorFilmPresentation ? {
      position: host.floorFilmPresentation.overlay.position.clone(),
      quaternion: host.floorFilmPresentation.overlay.quaternion.clone(),
      scale: host.floorFilmPresentation.overlay.scale.clone(),
    } : null,
    sceneLight: cache ? { cpu: Object.fromEntries(CACHE_KEYS.map(k => [k, cache[k]])),
      ready: cache.ready.value, anchors: cache.anchors.value.array.slice() } : null,
  };
}
export function restoreBakeRuntimeState(host: Host, saved: ReturnType<typeof captureBakeRuntimeState>): void {
  if (!saved.pool && host.interactionParticlePool) host.clearInteractionParticlePool();
  for (const [key, value] of Object.entries(saved.cpu)) host[key] = structuredClone(value);
  for (const [key, value] of Object.entries(saved.uniforms)) if (host[key]) host[key].value = value;
  if (saved.pool) {
    ensureInteractionParticlePool(host);
    restoreInteractionParticlePool(host.interactionParticlePool!, saved.pool);
  }
  if (saved.capsuleArray && host.interactionCapsuleAttribute) {
    host.interactionCapsuleAttribute.array.set(saved.capsuleArray);
    host.interactionCapsuleAttribute.needsUpdate = true;
  }
  if (saved.fillLight && host.interactionFillLight) {
    host.interactionFillLight.intensity = saved.fillLight.intensity;
    host.interactionFillLight.position.copy(saved.fillLight.position);
    host.interactionFillLight.color.copy(saved.fillLight.color);
  }
  // Attach the existing cache to newly recreated emitters before reinstating
  // its cadence/history. The GPU snapshot is restored after this operation.
  host.updateEmitterLighting(host.controlsSnapshot, 0);
  for (const state of saved.lights) {
    const r = host.emitters.get(state.id); if (!r) throw new Error('Émetteur du checkpoint de bake absent.');
    r.pointLight.intensity = state.intensity; (r.pointLight as THREE.PointLight).distance = state.distance;
    r.pointLight.color.copy(state.color); r.previousPosition.copy(state.previousPosition);
    r.velocity.copy(state.velocity); r.speed = state.speed;
  }
  if (saved.sceneLight && host.sceneLightCache) {
    Object.assign(host.sceneLightCache, saved.sceneLight.cpu);
    host.sceneLightCache.ready.value = saved.sceneLight.ready;
    host.sceneLightCache.anchors.value.array.set(saved.sceneLight.anchors);
    host.sceneLightCache.anchors.value.needsUpdate = true;
  }
  refreshFlameOpticalState(host);
  host.updateInteractionParticles(0);
  host.updateMatchPresentation?.();
  syncSteamAppearance(host,host.simulationTime);
  // Logical reconstruction can derive a different floor height from refreshed
  // emitter bounds. A same-engine bake must restore the actual presented pose.
  if (saved.floorPresentation) {
    const overlay = host.floorFilmPresentation?.overlay;
    if (!overlay) throw new Error('Présentation du film du checkpoint de bake absente.');
    overlay.position.copy(saved.floorPresentation.position);
    overlay.quaternion.copy(saved.floorPresentation.quaternion);
    overlay.scale.copy(saved.floorPresentation.scale);
    overlay.updateMatrixWorld(true);
  }
}
