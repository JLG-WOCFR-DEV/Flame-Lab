import type { VolumeControls, VolumeQuality, VolumeSceneSessionSnapshot } from '../../src/types.ts';
import { createSourceRecipeSnapshot } from '../../src/workbench/sourceRecipes.ts';
import { createDirectionalSource } from '../../src/volume/directionalSource.ts';
import { sanitizeEmitterSettings } from '../../src/volume/multiEmitter.ts';
import { createSurfaceMaterialAuthorState } from '../../src/interactions/materialPresets.ts';
import { VOLUME_QUALITY_PROFILES } from '../../src/volume/quality.ts';

/** Cold QA staging only. Contact ignition and the blue envelope are not implemented here. */
export const CANDLE_MATCH_REFERENCE_METHOD = 'candle-match-reference-staging-v2' as const;
export const CANDLE_MATCH_REFERENCE_CAMERA = {
  position: [0, 3, 11] as const, target: [0, 3, 0] as const, fov: 34, freeFly: false,
};

export function createCandleMatchReferenceScene(
  base: VolumeControls, quality: VolumeQuality, appVersion: string,
): VolumeSceneSessionSnapshot {
  const snapshot = createSourceRecipeSnapshot('vortex', base, quality, appVersion);
  const profile = VOLUME_QUALITY_PROFILES[quality];
  const controls = snapshot.document.controls;
  Object.assign(controls, {
    paused: true, domainWidth: 6, domainHeight: 6, domainDepth: 8,
    domainCenterX: 0, domainCenterZ: 0, domainBottomOffset: 0,
    flowForces: [], turbulence: 0, vorticityConfinement: 0,
    windStrength: 0, motionBoost: 0, buoyancy: 1,
    smokeDensity: 0.8, temperature: 6, surfaceEmissionRate: 0.12,
    fireLifespan: 0.8, smokeLifespan: 1,
    fireIntensity: 18, blackbodyTemperatureK: 3200, glowSpread: 2,
    exposure: 1, showEmitterMeshes: true, keyLightIntensity: 25, pointLightIntensity: 1,
    autoRotateEmitter: false, cameraFollowEmitter: false,
    qualityPolicy: 'fixed', adaptiveSimulationQuality: false,
    pressureIterations: profile.defaultPressureIterations, raySteps: profile.defaultRaySteps,
    renderScale: profile.defaultRenderScale, denoise: profile.defaultDenoise,
    bloom: profile.defaultBloom, sharpen: false,
    collisionsEnabled: false, collisionMotionMode: 'static', collisionSourceMode: 'all',
    advectionScheme: 'semi-lagrangian', temporalDenoise: false,
  });
  const wick = snapshot.document.emitters[0];
  wick.id = 'reference-candle-wick-v1'; wick.name = 'Mèche — source VFX de référence';
  wick.transform = { position: [-1.15, 1.2, 0], quaternion: [0, 0, 0, 1], scale: [.08, .08, .08] };
  const source = createDirectionalSource();
  source.radius = .25; source.length = .08; source.speed = .4;
  wick.settings = sanitizeEmitterSettings({ ...wick.settings,
    smokeDensity: controls.smokeDensity, temperature: controls.temperature,
    surfaceEmissionRate: controls.surfaceEmissionRate, directionalSource: source,
    timelineEnabled: false, ignitionDuration: .05,
  });
  wick.material = createSurfaceMaterialAuthorState('non-combustible-v1');
  wick.lifecycle = 'burning'; wick.envelope = 1;
  const match = structuredClone(wick);
  match.id = 'reference-match-cold-v1'; match.slot = 1;
  match.name = 'Tige froide — allumage au contact à développer';
  match.source = 'box'; match.selectedPrimitiveIds = [];
  match.transform = { position: [1.3, 3.4, 0], quaternion: [0, 0, 0, 1], scale: [.55, .025, .025] };
  match.settings = sanitizeEmitterSettings({ ...match.settings, directionalSource: undefined,
    surfaceEmissionRate: 0, smokeDensity: 0, temperature: 0, timelineEnabled: false });
  match.material = createSurfaceMaterialAuthorState('wood-v1');
  match.lifecycle = 'off'; match.envelope = 0;
  snapshot.document.emitters.push(match);
  snapshot.document.selectedEmitterId = match.id;
  snapshot.document.simulationTime = 0;
  snapshot.document.savedAt = '2026-10-14T00:00:00.000Z';
  return snapshot;
}
