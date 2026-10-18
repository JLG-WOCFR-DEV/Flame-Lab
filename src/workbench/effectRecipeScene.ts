/** First-party scale references. Existing files/assets are never rewritten. */
import type { VolumeControls, VolumeQuality, VolumeSceneSessionSnapshot } from '../types.ts';
import type { EffectLibraryEntry } from './effectLibrary.ts';
import { EFFECT_RECIPE_FRAMING } from './effectRecipeFraming.ts';
import { SCENE_LIBRARY_ASSETS } from './sceneLibraryAssets.ts';
import { TORCH_REFERENCE_ASSET } from './torchReferenceAsset.ts';
import { CANDLE_REFERENCE_ASSET } from './candleReferenceAsset.ts';
import { createSceneLibrarySnapshot, sceneLibraryEntry } from './sceneLibrary.ts';
import { createEmitterSettingsFromControls, sanitizeEmitterSettings } from '../volume/multiEmitter.ts';
import { createSurfaceMaterialAuthorState } from '../interactions/materialPresets.ts';
import { VOLUME_SCENE_SCHEMA_VERSION, sanitizeVolumeControls } from '../scene/sceneDocument.ts';
import { sha256Hex } from '../scene/checksum.ts';
import { VOLUME_FLOOR_Y, sanitizeVolumeDomain } from '../volume/domain.ts';
import { IMPORTED_EMITTER_TARGET_SIZE } from '../volume/volumeEngineConstants.ts';
import { createDirectionalSource } from '../volume/directionalSource.ts';
import { VOLUME_QUALITY_PROFILES } from '../volume/quality.ts';

export function effectRecipeAsset(id: string) {
  const reference = EFFECT_RECIPE_FRAMING[id]?.reference;
  return reference === 'wood' ? SCENE_LIBRARY_ASSETS.bois : reference === 'torch' ? TORCH_REFERENCE_ASSET
    : reference === 'candle' ? CANDLE_REFERENCE_ASSET : null;
}

export async function verifyEffectRecipeAsset(id: string, bytes: ArrayBuffer): Promise<File> {
  const metadata = effectRecipeAsset(id);
  if (!metadata || bytes.byteLength !== metadata.bytes || await sha256Hex(bytes) !== metadata.sha256) {
    throw new Error('Le repère de la recette est incomplet ou son checksum est invalide.');
  }
  return new File([bytes], metadata.fileName, { type: 'model/gltf+json' });
}

export function createEffectRecipeScene(
  entry: EffectLibraryEntry, controls: VolumeControls, quality: VolumeQuality,
  asset: VolumeSceneSessionSnapshot['assets'][number] | null, appVersion: string,
): VolumeSceneSessionSnapshot {
  const metadata = effectRecipeAsset(entry.id);
  const id = `effect-${entry.id}-v1`;
  const active = sanitizeVolumeControls({ ...controls, paused: false, emissionEnabled: true,
    bloom: quality === 'low' ? false : controls.bloom,
    denoise: quality === 'low' ? false : controls.denoise,
    temporalDenoise: EFFECT_RECIPE_FRAMING[entry.id]?.controls.temporalDenoise
      ?? entry.patch?.temporalDenoise ?? VOLUME_QUALITY_PROFILES[quality].defaultTemporalDenoise,
    showEmitterMeshes: true, showDomainBounds: false, showFloorGrid: false, showWorldAxes: false,
    timelineEnabled: false, timelineClearEnabled: false, collisionsEnabled: false,
    collisionMotionMode: 'static', cameraFollowEmitter: false, flowForces: [],
    domainCenterX: 0, domainCenterZ: 0, domainBottomOffset: 0, autoRotateEmitter: false, motionBoost: 0 }, controls);
  if (!metadata) {
    // Restore a complete recipe rather than calling the generic Add button,
    // whose deliberately hot defaults would overwrite a cold smoke source.
    return { assets: [], document: {
      kind: 'flame-lab-volume-scene', schemaVersion: VOLUME_SCENE_SCHEMA_VERSION, appVersion, savedAt: new Date().toISOString(),
      quality, realism: { requested: 'visual-vfx-v1', modelVersion: 'visual-vfx-v1' },
      fieldMigrationMode: 'reset', controls: active, simulationTime: 0, timelineClearTriggered: false,
      selectedEmitterId: id, emitters: [{ id, slot: 0, source: 'ground-flame', assetId: null, name: entry.label,
        selectedPrimitiveIds: ['0-Ground-flame-combustible-surface/group-0/material-0'],
        material: createSurfaceMaterialAuthorState('non-combustible-v1'),
        settings: sanitizeEmitterSettings({ ...createEmitterSettingsFromControls(active), autoRotate: false }),
        lifecycle: 'burning', envelope: 1, timelineIgniteTriggered: false, timelineExtinguishTriggered: false,
        transform: { position: [0, VOLUME_FLOOR_Y, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1] },
      }],
    } };
  }
  if (!asset) throw new Error('Le repère intégré de cette recette est absent.');
  const domain = sanitizeVolumeDomain(active);
  const importedTarget = EFFECT_RECIPE_FRAMING[entry.id]?.referenceSize ?? Math.max(.75, Math.min(IMPORTED_EMITTER_TARGET_SIZE,
    domain.width * .35, domain.height * .3, domain.depth * .25));
  const scale = metadata.largestDimension / importedTarget;
  if (EFFECT_RECIPE_FRAMING[entry.id].reference === 'wood') {
    const snapshot = createSceneLibrarySnapshot(sceneLibraryEntry('bois'), active, quality, asset, appVersion);
    const emitter = snapshot.document.emitters[0];
    return { ...snapshot, document: { ...snapshot.document, controls: active, selectedEmitterId: id,
      emitters: [{ ...emitter, id, name: entry.label, lifecycle: 'burning', envelope: 1,
        transform: { ...emitter.transform, scale: [scale, scale, scale] },
        settings: sanitizeEmitterSettings({ ...emitter.settings, ...createEmitterSettingsFromControls(active),
          timelineEnabled: false, surfaceSampleCount: 256 }) }] } };
  }
  // The loader normalizes imported geometry. Compensate once to retain the
  // authored metre-sized handle; only the small top disk emits.
  return { assets: [asset], document: {
    kind: 'flame-lab-volume-scene', schemaVersion: VOLUME_SCENE_SCHEMA_VERSION, appVersion, savedAt: new Date().toISOString(),
    quality, realism: { requested: 'visual-vfx-v1', modelVersion: 'visual-vfx-v1' },
    fieldMigrationMode: 'reset', controls: active, simulationTime: 0, timelineClearTriggered: false,
    selectedEmitterId: id, emitters: [{ id, slot: 0, source: 'imported', assetId: asset.id, name: entry.label,
      selectedPrimitiveIds: [...metadata.selectedPrimitiveIds], material: createSurfaceMaterialAuthorState('non-combustible-v1'),
      settings: sanitizeEmitterSettings({ ...createEmitterSettingsFromControls(active), surfaceSampleCount: 512,
        ...(entry.id === 'bougie' ? { directionalSource: { ...createDirectionalSource(),
          originLocal: [0, importedTarget, 0], radius: .1, length: .05, speed: 0 } }
          : { vfxSeedShape: 'upward-disc-v1' as const }) }),
      lifecycle: 'burning', envelope: 1, timelineIgniteTriggered: false, timelineExtinguishTriggered: false,
      transform: { position: [0, VOLUME_FLOOR_Y, 0], quaternion: [0, 0, 0, 1], scale: [scale, scale, scale] },
    }],
  } };
}
