import type { VolumeControls, VolumeEmitterSceneInfo, VolumeFloorFilmSource, VolumeWoodVfxSource, VolumeQuality, VolumeSceneSessionSnapshot } from '../types.ts';
import { createEmitterSettingsFromControls, sanitizeEmitterSettings } from '../volume/multiEmitter.ts';
import { IMPORTED_EMITTER_TARGET_SIZE } from '../volume/volumeEngineConstants.ts';
import { VOLUME_FLOOR_Y } from '../volume/domain.ts';
import { createSurfaceMaterialAuthorState } from '../interactions/materialPresets.ts';
import { SCENE_LIBRARY_ASSETS } from './sceneLibraryAssets.ts';
import { sha256Hex } from '../scene/checksum.ts';
import { VOLUME_SCENE_SCHEMA_VERSION } from '../scene/sceneDocument.ts';
import { VOLUME_QUALITY_PROFILES } from '../volume/quality.ts';
import { NEW_RECIPE_COLOR_RESPONSE, WOOD_FIRE_SCENE_LOOK } from './flameColorPresets.ts';

export type SceneLibraryId = keyof typeof SCENE_LIBRARY_ASSETS;
export interface SceneLibraryEntry {
  id: SceneLibraryId;
  assetVersion?: 1 | 2;
  referenceScale?: number;
  label: string;
  description: string;
  sourceLabel: string;
  limitation: string;
  duration: number;
  floorFilmSource?: VolumeFloorFilmSource;
  woodVfxSource?: VolumeWoodVfxSource;
  look: Partial<VolumeControls>;
  camera: { position: readonly [number, number, number]; target: readonly [number, number, number]; fov: number };
}

export const SCENE_LIBRARY: readonly SceneLibraryEntry[] = [
  {
    id: 'nappe', label: 'Nappe de carburant', description: 'Une flaque froide, puis un feu de surface.', sourceLabel: 'Allumer la nappe', duration: 14,
    limitation: 'Stock de film fini sur le sol fixe, front et chaleur VFX. Aucun écoulement liquide ni modèle de combustion physique.',
    floorFilmSource: { method: 'finite-floor-film-source-v1', centerXZ: [0, 0], radiiXZ: [1.35, 1.35],
      fuelAmount: 1, ignitionOffset: [-0.7, 0], ignitionRadius: 0.24 },
    // Reviewed on paused fields: the 3800 colour look turned most of the
    // surface front cream. This peak is artistic, not a gas-temperature claim.
    look: { domainHeight: 6, blackbodyTemperatureK: 2600, smokeDensity: 5, temperature: 10, surfaceEmissionRate: 1.1, fireLifespan: 0.85, buoyancy: 2.7, turbulence: 3.5, smokeLifespan: 3 },
    camera: { position: [6, 2.8, 10], target: [0, 2.2, 0], fov: 40 },
  },
  {
    id: 'bois', label: 'Foyer de bois', description: 'Un allumage progressif, du bois noirci et des braises.', sourceLabel: 'Allumer le foyer', duration: 24,
    limitation: 'Séquence VFX prescrite par bûche : réserve finie, noircissement et braises. Pas de pyrolyse physique ni de changement de masse ou de géométrie.',
    woodVfxSource: { method: 'finite-wood-vfx-source-v1', burnSeconds: 14, staggerSeconds: 1.6, coolingSeconds: 4 },
    look: { domainHeight: 6, smokeDensity: 8, temperature: 12, surfaceEmissionRate: 1.8, fireLifespan: 0.7, buoyancy: 3.3, turbulence: 4, smokeLifespan: 3 },
    camera: { position: [3.1, 2.55, 5.5], target: [0, 2.3, 0], fov: 38 },
  },
  {
    id: 'piece', assetVersion: 2, referenceScale: 1.05, label: 'Pièce en feu', description: 'Un foyer dans une pièce en coupe, porte et fenêtre ouvertes.', sourceLabel: 'Allumer le mobilier', duration: 20,
    limitation: 'Plafond et façade masqués pour la coupe, présents dans les collisions statiques. Porte et fenêtre ouvertes. VFX sans ventilation physique ni prédiction d’incendie.',
    // Keep the prescribed source outside the coarse furniture boundary.
    // Reviewed for this fixed recipe; not a general collision/combustion fix.
    look: { domainHeight: 6, surfaceNormalOffset: 0.32, smokeDensity: 12, temperature: 12, surfaceEmissionRate: 1.8, fireLifespan: 1, buoyancy: 3, turbulence: 3.2, smokeLifespan: 4 },
    camera: { position: [7.4, 3.3, 11], target: [0, 2.8, -0.4], fov: 38 },
  },
];

const LEGACY_ROOM: SceneLibraryEntry = { ...SCENE_LIBRARY[2], assetVersion: 1,
  description: 'Un mobilier combustible dans une pièce ouverte.',
  limitation: 'Ancien décor ouvert sans plafond. Collisions et ventilation désactivées ; aucune prédiction d’incendie.' };

export function sceneLibraryEmitterId(id: SceneLibraryId, version = id === 'piece' ? 2 : 1): string {
  return `scene-${id}-v${version}`;
}
export function sceneLibraryEntry(id: SceneLibraryId): SceneLibraryEntry {
  const entry = SCENE_LIBRARY.find((item) => item.id === id);
  if (!entry) throw new Error('Scène guidée inconnue.');
  return entry;
}

export async function verifySceneLibraryAsset(id: SceneLibraryId, bytes: ArrayBuffer): Promise<File> {
  const metadata = SCENE_LIBRARY_ASSETS[id];
  if (bytes.byteLength !== metadata.bytes || await sha256Hex(bytes) !== metadata.sha256) {
    throw new Error('Le décor est incomplet ou son checksum est invalide.');
  }
  return new File([bytes], metadata.fileName, { type: 'model/gltf+json' });
}

/** Reprepare reuses a verified existing asset; it never overwrites its files. */
export async function reusableSceneLibraryAsset(
  id: SceneLibraryId, snapshot: VolumeSceneSessionSnapshot,
): Promise<VolumeSceneSessionSnapshot['assets'][number] | null> {
  const emitter = snapshot.document.emitters.find((item) => item.id === sceneLibraryEmitterId(id));
  const asset = snapshot.assets.find((item) => item.id === emitter?.assetId);
  if (!asset || asset.files.length !== 1 || asset.files[0].name !== SCENE_LIBRARY_ASSETS[id].fileName) return null;
  try {
    await verifySceneLibraryAsset(id, await asset.files[0].arrayBuffer());
    return asset;
  } catch { return null; }
}

/** Guide identity uses existing versioned emitter IDs; no new serialized fields. */
export function activeSceneLibraryEntry(scene: VolumeEmitterSceneInfo): SceneLibraryEntry | null {
  return [...SCENE_LIBRARY, LEGACY_ROOM].find((entry) => scene.emitters.some((emitter) => (
    emitter.id === sceneLibraryEmitterId(entry.id, entry.assetVersion)
    && emitter.model.source === 'imported'
    && emitter.model.fileNames.includes(entry.id === 'piece' && entry.assetVersion === 1
      ? 'piece-v1.gltf' : SCENE_LIBRARY_ASSETS[entry.id].fileName)
  ))) ?? null;
}

/** Logical scene only. Cold start, fixed simulated timeline, no GPU allocation/readback. */
export function createSceneLibrarySnapshot(
  entry: SceneLibraryEntry,
  base: VolumeControls,
  quality: VolumeQuality,
  asset: VolumeSceneSessionSnapshot['assets'][number],
  appVersion: string,
): VolumeSceneSessionSnapshot {
  const controls: VolumeControls = {
    ...base, ...entry.look, ...NEW_RECIPE_COLOR_RESPONSE, bloom: quality !== 'low', flowForces: [],
    paused: true, emissionEnabled: true, simulationSpeed: 1,
    domainWidth: 10, domainHeight: entry.look.domainHeight ?? 8, domainDepth: 10,
    domainCenterX: 0, domainCenterZ: 0, domainBottomOffset: 0,
    studioScale: 2,
    isolateVolumeBackground: true,
    windStrength: 0, motionBoost: 0, autoRotateEmitter: false,
    cameraFollowEmitter: false, showDomainBounds: false, showFloorGrid: false,
    showWorldAxes: false, showEmitterMeshes: true, showEmitterWireframe: false,
    debugView: 'beauty', diagnosticGrid: false, collisionsEnabled: entry.id === 'piece',
    collisionMotionMode: 'static', collisionSourceMode: 'all',
    ...(entry.id === 'piece' ? {
      collisionFillMode: 'closed', collisionShellThickness: 0,
      collisionClosingIterations: 0, collisionMinimumComponentVoxels: 0,
      collisionDistanceBand: 12, collisionSlip: 1, collisionPushOut: 1,
      collisionMinimumFluidFraction: 0.1,
      collisionFaceApertureMode: 'sdf', collisionFaceApertureSupersample: 1,
      collisionSmallCellStabilization: 'clamp',
    } as const : {}),
    timelineEnabled: true, timelineClearEnabled: false,
    fireColorMode: 'blackbody', blackbodyTemperatureK: entry.look.blackbodyTemperatureK ?? 3800, fireHue: 0, saturation: 1,
    embers: entry.id === 'bois' ? .6 : 0,
    fireIntensity: 24, exposure: 1.05, glowSpread: 4.2,
    denoise: quality !== 'low', denoiseMode: 'bilateral', denoiseStrength: 0.1,
    temporalDenoise: VOLUME_QUALITY_PROFILES[quality].defaultTemporalDenoise,
    temporalDenoiseDamp: 0.84, sharpen: false,
    teapotEmissive: 0, pointLightIntensity: 8, flickerAmount: 1, keyLightIntensity: 65,
    ...(entry.id === 'bois' ? { ...WOOD_FIRE_SCENE_LOOK, bloom: quality !== 'low' } : {}),
  };
  const settings = {
    ...createEmitterSettingsFromControls(controls),
    timelineEnabled: true, igniteAt: 0.6, extinguishAt: entry.duration,
    ignitionDuration: 1, extinctionDuration: 2,
    ...(entry.floorFilmSource ? { floorFilmSource: entry.floorFilmSource, surfaceSampleCount: 128 } : {}),
    ...(entry.woodVfxSource ? { woodVfxSource: entry.woodVfxSource, surfaceSampleCount: 256 } : {}),
    ...(entry.id === 'piece' ? { surfaceSampleCount: 2048 } : {}),
  };
  const importedTarget = Math.max(0.75, Math.min(IMPORTED_EMITTER_TARGET_SIZE,
    controls.domainWidth * 0.35, controls.domainHeight * 0.3, controls.domainDepth * 0.25));
  const scale = SCENE_LIBRARY_ASSETS[entry.id].largestDimension / importedTarget * (entry.referenceScale ?? 1);
  const id = sceneLibraryEmitterId(entry.id);
  return {
    document: {
      kind: 'flame-lab-volume-scene', schemaVersion: VOLUME_SCENE_SCHEMA_VERSION, appVersion, savedAt: new Date().toISOString(),
      quality, realism: { requested: 'visual-vfx-v1', modelVersion: 'visual-vfx-v1' },
      fieldMigrationMode: 'reset', controls, simulationTime: 0, timelineClearTriggered: false,
      selectedEmitterId: id,
      emitters: [{
        id, slot: 0, source: 'imported', assetId: asset.id, name: entry.label,
        selectedPrimitiveIds: [...SCENE_LIBRARY_ASSETS[entry.id].selectedPrimitiveIds],
        material: createSurfaceMaterialAuthorState(entry.id === 'nappe' ? 'non-combustible-v1' : 'wood-v1'),
        settings: sanitizeEmitterSettings(settings), lifecycle: 'off', envelope: 0,
        transform: { position: [0, VOLUME_FLOOR_Y, 0], quaternion: [0, 0, 0, 1], scale: [scale, scale, scale] },
        timelineIgniteTriggered: false, timelineExtinguishTriggered: false,
      }],
    },
    assets: [asset],
  };
}

export function sceneLibraryPhase(scene: VolumeEmitterSceneInfo, entry: SceneLibraryEntry): 'ready' | 'igniting' | 'burning' | 'decay' | 'embers' | 'finished' {
  const emitter = scene.emitters.find((item) => item.id === sceneLibraryEmitterId(entry.id, entry.assetVersion));
  // A pointer jet can ignite the finite floor stock without starting the
  // authored emitter timeline. Report the actual visual front in that case.
  if (emitter?.settings?.floorFilmSource && emitter.lifecycle === 'off') {
    if (emitter.floorFilmSourceState === 'active') return 'burning';
    if (emitter.floorFilmSourceState === 'spent') return 'finished';
  }
  if (!emitter || (emitter.lifecycle === 'off' && !emitter.timelineIgniteTriggered)) return 'ready';
  if (emitter.settings.woodVfxSource) {
    if (emitter.woodVfxPhase === 'embers') return 'embers';
    if (emitter.woodVfxPhase === 'burning') return emitter.lifecycle === 'igniting' ? 'igniting' : 'burning';
    return 'finished';
  }
  if (emitter.settings.floorFilmSource && emitter.lifecycle !== 'igniting') {
    return emitter.floorFilmSourceState === 'active' ? 'burning' : 'finished';
  }
  if (emitter.lifecycle === 'igniting') return 'igniting';
  if (emitter.lifecycle === 'burning') return 'burning';
  if (emitter.lifecycle === 'extinguishing') return 'decay';
  return 'finished';
}
