import { DEFAULT_VOLUME_CONTROLS } from '../components/volumeControlConfig';
import { VOLUME_SCENE_BUNDLE_EXTENSION } from '../scene/sceneBundleMetadata';
import { createVolumeSceneDocument } from '../scene/sceneDocument';
import type { SceneHistoryState } from '../scene/sceneHistory';
import type {
  VolumeControls,
  VolumeEmitterSceneInfo,
  VolumeEmitterSettings,
  VolumeFieldMigrationMode,
  VolumeQuality,
  VolumeSceneDocument,
  VolumeSceneSessionSnapshot,
} from '../types';
import type { VolumeRealismModelId } from '../interactions/realism';
import { FLAME_LAB_VERSION } from '../version';
import { VOLUME_QUALITY_PROFILES } from '../volume/quality';
import { WOOD_COLOR_LOOK } from '../workbench/flameColorPresets';

export const EMPTY_VOLUME_EMITTER_SCENE: VolumeEmitterSceneInfo = {
  emitters: [],
  selectedEmitterId: null,
  maxEmitters: 8,
  sampleCapacity: 0,
  allocatedSamples: 0,
  requestedSamples: 0,
  activeEmitterCount: 0,
  timelineTime: 0,
  timelineClearTriggered: false,
  combinedBoundsSize: [0, 0, 0],
  combinedBoundsCenter: [0, 0, 0],
  warnings: [],
};

export const EMPTY_SCENE_HISTORY_STATE: SceneHistoryState = {
  canUndo: false,
  canRedo: false,
  undoCount: 0,
  redoCount: 0,
  nextUndoLabel: null,
  nextRedoLabel: null,
};

export function controlsForVolumeQuality(
  controls: VolumeControls,
  quality: VolumeQuality,
): VolumeControls {
  const profile = VOLUME_QUALITY_PROFILES[quality];
  return {
    ...controls,
    pressureIterations: profile.defaultPressureIterations,
    raySteps: profile.defaultRaySteps,
    renderScale: profile.defaultRenderScale,
    surfaceSampleCount: Math.min(
      profile.defaultSurfaceSamples,
      profile.maxSurfaceSamples,
    ),
    denoise: profile.defaultDenoise,
    temporalDenoise: profile.defaultTemporalDenoise,
    temporalDenoiseDamp: profile.defaultTemporalDenoise ? 0.84 : controls.temporalDenoiseDamp,
    denoiseStrength: profile.defaultDenoise
      ? Math.max(controls.denoiseStrength, 0.36)
      : controls.denoiseStrength,
    bloom: profile.defaultBloom,
    ...(quality === 'safe' ? { bloomStrength: .05, bloomThreshold: .6 } : {}),
    sharpen: profile.defaultSharpen,
    sharpenAmount: profile.defaultSharpenAmount,
  };
}

export function emitterTemplateFromVolumeControls(
  controls: VolumeControls,
): Partial<VolumeEmitterSettings> {
  return {
    smokeDensity: controls.smokeDensity,
    temperature: controls.temperature,
    surfaceEmissionRate: controls.surfaceEmissionRate,
    surfaceSampleCount: controls.surfaceSampleCount,
    motionBoost: controls.motionBoost,
    windStrength: controls.windStrength,
    autoRotate: controls.autoRotateEmitter,
  };
}

export function migrationIncludesVolumeFields(mode: VolumeFieldMigrationMode): boolean {
  return mode === 'stretch' || mode === 'conservative';
}

export function patchVolumeSnapshotForTarget(
  snapshot: VolumeSceneSessionSnapshot,
  quality: VolumeQuality,
  controls: VolumeControls,
  fieldMigrationMode: VolumeFieldMigrationMode,
): VolumeSceneSessionSnapshot {
  return {
    ...snapshot,
    document: {
      ...snapshot.document,
      appVersion: FLAME_LAB_VERSION,
      savedAt: new Date().toISOString(),
      quality,
      controls: { ...controls },
      fieldMigrationMode: snapshot.fields ? fieldMigrationMode : 'reset',
    },
  };
}

export function createVolumeWorkspaceDocument(input: {
  controls: VolumeControls;
  quality: VolumeQuality;
  requestedRealism: VolumeRealismModelId;
  fieldMigrationMode: VolumeFieldMigrationMode;
  emitterScene: VolumeEmitterSceneInfo;
}): VolumeSceneDocument {
  return createVolumeSceneDocument({
    appVersion: FLAME_LAB_VERSION,
    ...input,
  });
}

export function createVolumeHistoryRestoreDocument(
  document: VolumeSceneDocument,
  savedAt = new Date(),
): VolumeSceneDocument {
  return {
    ...document,
    appVersion: FLAME_LAB_VERSION,
    savedAt: savedAt.toISOString(),
    fieldMigrationMode: 'reset',
  };
}

export function withoutVolumeFieldSnapshot(
  snapshot: VolumeSceneSessionSnapshot,
): VolumeSceneSessionSnapshot {
  return {
    document: snapshot.document,
    assets: snapshot.assets,
    ...(snapshot.visualFloorStain ? { visualFloorStain: snapshot.visualFloorStain } : {}),
    ...(snapshot.cameraPose ? { cameraPose: snapshot.cameraPose } : {}),
    ...(snapshot.woodVfx ? { woodVfx: snapshot.woodVfx } : {}),
  };
}

export function createVolumeSceneExportFileName(
  includeFields: boolean,
  savedAt = new Date(),
): string {
  const stamp = savedAt.toISOString().replaceAll(/[:.]/g, '-');
  return `flame-lab-scene-${stamp}${includeFields ? '-avec-champs' : ''}${VOLUME_SCENE_BUNDLE_EXTENSION}`;
}

export const DEFAULT_VOLUME_SCENE_CAMERA = {
  position: [4.5, 3.4, 8.5], target: [0, 3, 0], fov: 40, freeFly: false,
} as const;

export function createDefaultVolumeSceneControls(
  quality: VolumeQuality,
): VolumeControls {
  const controls = controlsForVolumeQuality(DEFAULT_VOLUME_CONTROLS, quality);
  return {
    ...controls,
    ...WOOD_COLOR_LOOK,
    bloom: quality !== 'low',
    emissionEnabled: true,
    paused: false,
    debugView: 'beauty',
    collisionsEnabled: false,
    // Match the existing floor source's readable minimum dose.
    surfaceEmissionRate: Math.max(controls.surfaceEmissionRate, 1.35),
    smokeDensity: Math.max(controls.smokeDensity, 14),
    temperature: Math.max(controls.temperature, 10),
    fireIntensity: Math.max(controls.fireIntensity, 36),
    showDomainBounds: false,
    showEmitterMeshes: false,
    isolateVolumeBackground: true,
  };
}

export function volumeWorkspaceErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export const BALANCED_VOLUME_CONTROLS = controlsForVolumeQuality(
  DEFAULT_VOLUME_CONTROLS,
  'balanced',
);
