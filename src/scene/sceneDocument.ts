import { parseAuthoredFlowForces } from '../volume/authoredFlowForces.ts';
import { sanitizeFlameColorControls } from '../volume/flameColorModel.ts';
import { sanitizeFlickerAmount } from '../volume/flameFlicker.ts';
import { sanitizeEmbers } from '../interactions/ambientEmbers.ts';
import { sanitizeFlameDetail } from '../volume/flameDetailModel.ts';
import { sanitizeStudioScale } from '../volume/studioBackdrop.ts';
import { sanitizeToneMapper } from '../volume/volumeToneMapping.ts';
import { sanitizeVolumeEmissionGain } from '../volume/volumeEmissionGain.ts';
import { sanitizeStudioAmbient } from '../volume/studioSurfaceLighting.ts';
import { volumeDomainLimits } from '../volume/domain.ts';
import {
  VOLUME_QUALITY_VALUES,
  type VolumeControls,
  type VolumeEmitterLifecycleState,
  type VolumeEmitterSceneInfo,
  type VolumeFieldMigrationMode,
  type VolumeQuality,
  type VolumeSceneDocument,
  type VolumeSceneEmitterSnapshot,
  type VolumeSceneTransformSnapshot,
} from '../types.ts';
import {
  DEFAULT_VOLUME_REALISM,
  sanitizeVolumeRealismModelId,
  type VolumeRealismModelId,
} from '../interactions/realism.ts';
import {
  createSurfaceMaterialAuthorState,
  sanitizeSurfaceMaterialAuthorState,
} from '../interactions/materialPresets.ts';
import { sanitizeEmitterSettings } from '../volume/multiEmitter.ts';
import {MATERIAL_VFX_SOURCE_METHOD,restoreWoodVfx,snapshotWoodVfx} from '../interactions/woodVfxSource.ts';
import {
  MAX_VOLUME_RAY_STEPS,
  MIN_VOLUME_RAY_STEPS,
} from '../volume/renderQualityLimits.ts';

export const VOLUME_SCENE_KIND = 'flame-lab-volume-scene' as const;
export const VOLUME_SCENE_LEGACY_SCHEMA_VERSION = 1 as const;
export const VOLUME_SCENE_PREVIOUS_SCHEMA_VERSION = 2 as const;
export const VOLUME_SCENE_MATERIAL_SCHEMA_VERSION = 3 as const;
export const VOLUME_SCENE_FLOOR_GUIDES_SCHEMA_VERSION = 4 as const;
export const VOLUME_SCENE_FLOOR_FILM_SCHEMA_VERSION = 5 as const;
export const VOLUME_SCENE_WOOD_VFX_SCHEMA_VERSION = 6 as const;
export const VOLUME_SCENE_FLOW_FORCES_SCHEMA_VERSION = 7 as const;
export const VOLUME_SCENE_DIRECTIONAL_SCHEMA_VERSION = 8 as const;
export const VOLUME_SCENE_OPTICAL_SCHEMA_VERSION = 9 as const;
export const VOLUME_SCENE_CONSUMPTION_SCHEMA_VERSION = 10 as const;
export const VOLUME_SCENE_SCHEMA_VERSION = 11 as const;

/** Historical scenes must not become combustible merely because they were opened. */
const MIGRATED_SURFACE_MATERIAL = createSurfaceMaterialAuthorState('non-combustible-v1');

const QUALITY_VALUES = new Set<VolumeQuality>(VOLUME_QUALITY_VALUES);
const MIGRATION_VALUES = new Set<VolumeFieldMigrationMode>(['reset', 'stretch', 'conservative']);
const LIFECYCLE_VALUES = new Set<VolumeEmitterLifecycleState>([
  'off',
  'igniting',
  'burning',
  'extinguishing',
]);
const DEBUG_VALUES = new Set<VolumeControls['debugView']>([
  'beauty',
  'density',
  'temperature',
  'age',
  'velocity',
  'pressure',
  'divergence',
  'curl',
  'solid',
  'solid-surface',
  'solid-interior',
  'solid-distance',
  'solid-normal',
  'solid-aperture',
  'solid-volume',
]);
const SLICE_VALUES = new Set<VolumeControls['sliceAxis']>(['xy', 'xz', 'yz']);
const QUALITY_POLICY_VALUES = new Set<VolumeControls['qualityPolicy']>(['auto', 'fixed']);

interface CreateDocumentOptions {
  appVersion: string;
  controls: VolumeControls;
  quality: VolumeQuality;
  requestedRealism?: VolumeRealismModelId;
  fieldMigrationMode: VolumeFieldMigrationMode;
  emitterScene: VolumeEmitterSceneInfo;
  savedAt?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function finiteTuple3(
  value: unknown,
  fallback: readonly [number, number, number],
): [number, number, number] {
  if (!Array.isArray(value) || value.length < 3) return [...fallback];
  return [
    finiteNumber(value[0], fallback[0]),
    finiteNumber(value[1], fallback[1]),
    finiteNumber(value[2], fallback[2]),
  ];
}

function normalizedQuaternion(
  value: unknown,
  fallback: readonly [number, number, number, number],
): [number, number, number, number] {
  if (!Array.isArray(value) || value.length < 4) return [...fallback];
  const quaternion = [
    finiteNumber(value[0], fallback[0]),
    finiteNumber(value[1], fallback[1]),
    finiteNumber(value[2], fallback[2]),
    finiteNumber(value[3], fallback[3]),
  ] as [number, number, number, number];
  const length = Math.hypot(...quaternion);
  if (!Number.isFinite(length) || length < 1e-8) return [...fallback];
  return quaternion.map((component) => component / length) as [number, number, number, number];
}

function sanitizeTransform(value: unknown): VolumeSceneTransformSnapshot {
  const record = isRecord(value) ? value : {};
  const scale = finiteTuple3(record.scale, [1, 1, 1]).map((component) => (
    clamp(component, 0.001, 1_000)
  )) as [number, number, number];
  return {
    position: finiteTuple3(record.position, [0, 0, 0]),
    quaternion: normalizedQuaternion(record.quaternion, [0, 0, 0, 1]),
    scale,
  };
}

function sanitizeColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    ? value.toLowerCase()
    : fallback;
}

/**
 * Sanitize an unknown Volume control bag against defaults. Exported for the
 * browser test API (`setVolumeControls`) so agent-driven patches go through
 * the exact same clamps and enum checks as scene import.
 */
export function sanitizeVolumeControls(value: unknown, defaults: VolumeControls): VolumeControls {
  return sanitizeControls(value, defaults);
}

function sanitizeControls(value: unknown, defaults: VolumeControls): VolumeControls {
  const source = isRecord(value) ? value : {};
  const miniatureDomain = source.miniatureDomain === true;
  const domainLimits = volumeDomainLimits({ miniatureDomain });
  const number = <Key extends keyof VolumeControls>(
    key: Key,
    minimum: number,
    maximum: number,
  ): number => clamp(finiteNumber(source[key as string], defaults[key] as number), minimum, maximum);
  const bool = <Key extends keyof VolumeControls>(key: Key): boolean => (
    typeof source[key as string] === 'boolean'
      ? source[key as string] as boolean
      : defaults[key] as boolean
  );

  return {
    flowForces: parseAuthoredFlowForces(source.flowForces ?? defaults.flowForces ?? []),
    ...sanitizeFlameColorControls(source),
    embers: sanitizeEmbers(source.embers),
    studioScale: sanitizeStudioScale(source.studioScale),
    isolateVolumeBackground: source.isolateVolumeBackground === true,
    flameDetail: sanitizeFlameDetail(source.flameDetail),
    flickerAmount: sanitizeFlickerAmount(source.flickerAmount),
    toneMapper: sanitizeToneMapper(source.toneMapper),
    miniatureDomain,
    volumeEmissionGain: sanitizeVolumeEmissionGain(source.volumeEmissionGain),
    studioAmbient: sanitizeStudioAmbient(source.studioAmbient),
    emissionEnabled: bool('emissionEnabled'),
    paused: bool('paused'),
    qualityPolicy: QUALITY_POLICY_VALUES.has(source.qualityPolicy as VolumeControls['qualityPolicy'])
      ? source.qualityPolicy as VolumeControls['qualityPolicy']
      : defaults.qualityPolicy,
    adaptiveSimulationQuality: bool('adaptiveSimulationQuality'),
    simulationQuality: number('simulationQuality', 0.25, 1),
    cameraFollowEmitter: bool('cameraFollowEmitter'),
    cameraFollowAnchor: source.cameraFollowAnchor === 'tip' ? 'tip' : 'base',
    volumeShadows: source.volumeShadows === 'off' || source.volumeShadows === 'on'
      ? source.volumeShadows
      : 'auto',
    simulationSpeed: number('simulationSpeed', 0, 4),
    smokeDensity: number('smokeDensity', 0, 20),
    temperature: number('temperature', 0, 12),
    motionBoost: number('motionBoost', 0, 0.5),
    windStrength: number('windStrength', 0, 50),
    buoyancy: number('buoyancy', 0, 20),
    smokeWeight: number('smokeWeight', 0, 4),
    turbulence: number('turbulence', 0, 10),
    turbulenceDecay: number('turbulenceDecay', 0, 2),
    turbulenceFrequency: number('turbulenceFrequency', 0.1, 32),
    vorticityConfinement: number('vorticityConfinement', 0, 1),
    velocityDamping: number('velocityDamping', 0, 4),
    smokeLifespan: number('smokeLifespan', 0.1, 300),
    fireLifespan: number('fireLifespan', 0.05, 60),
    pressureIterations: Math.round(number('pressureIterations', 2, 32)),
    raySteps: Math.round(number(
      'raySteps',
      MIN_VOLUME_RAY_STEPS,
      MAX_VOLUME_RAY_STEPS,
    )),
    renderScale: number('renderScale', 0.1, 1),
    denoise: bool('denoise'),
    emissionReconstruction: source.emissionReconstruction === true,
    denoiseStrength: number('denoiseStrength', 0, 1),
    denoiseMode: source.denoiseMode === 'gaussian' || source.denoiseMode === 'bilateral'
      ? source.denoiseMode
      : defaults.denoiseMode,
    // Old documents must stay on the historical graph, even when the live
    // editing profile now proposes a temporal mean for newly created scenes.
    temporalDenoise: typeof source.temporalDenoise === 'boolean' ? source.temporalDenoise : false,
    temporalDenoiseDamp: number('temporalDenoiseDamp', 0.5, 0.95),
    sharpen: bool('sharpen'),
    sharpenAmount: number('sharpenAmount', 0, 1),
    toneLut: number('toneLut', 0, 1),
    bloom: bool('bloom'),
    bloomStrength: number('bloomStrength', 0, 8),
    bloomRadius: number('bloomRadius', 0, 1),
    bloomThreshold: number('bloomThreshold', 0, 2),
    fireIntensity: number('fireIntensity', 0, 200),
    glowSpread: number('glowSpread', 1, 5),
    shadowAbsorption: number('shadowAbsorption', 0, 20),
    shadowAmbient: number('shadowAmbient', 0, 1),
    asymmetry: number('asymmetry', -0.99, 0.99),
    powderStrength: number('powderStrength', 0, 1),
    multiScattering: number('multiScattering', 0, 1),
    saturation: number('saturation', 0, 4),
    fireHue: number('fireHue', -360, 360),
    fireColorMode: source.fireColorMode === 'blackbody' || source.fireColorMode === 'ramp'
      ? source.fireColorMode
      : defaults.fireColorMode,
    compositeMode: source.compositeMode === 'transmittance' || source.compositeMode === 'legacy'
      ? source.compositeMode
      : defaults.compositeMode,
    advectionScheme: source.advectionScheme === 'maccormack' || source.advectionScheme === 'semi-lagrangian'
      ? source.advectionScheme
      : defaults.advectionScheme,
    blackbodyTemperatureK: number('blackbodyTemperatureK', 1_200, 4_500),
    fireStartColor: sanitizeColor(source.fireStartColor, defaults.fireStartColor),
    fireMidColor: sanitizeColor(source.fireMidColor, defaults.fireMidColor),
    fireEndColor: sanitizeColor(source.fireEndColor, defaults.fireEndColor),
    exposure: number('exposure', 0.05, 8),
    teapotEmissive: number('teapotEmissive', 0, 4),
    pointLightIntensity: number('pointLightIntensity', 0, 100),
    keyLightIntensity: number('keyLightIntensity', 0, 10_000),
    debugView: DEBUG_VALUES.has(source.debugView as VolumeControls['debugView'])
      ? source.debugView as VolumeControls['debugView']
      : defaults.debugView,
    sliceAxis: SLICE_VALUES.has(source.sliceAxis as VolumeControls['sliceAxis'])
      ? source.sliceAxis as VolumeControls['sliceAxis']
      : defaults.sliceAxis,
    slicePosition: number('slicePosition', 0, 1),
    diagnosticGain: number('diagnosticGain', 0.01, 100),
    diagnosticGrid: bool('diagnosticGrid'),
    surfaceSampleCount: Math.round(number('surfaceSampleCount', 128, 131_072)),
    surfaceEmissionRate: number('surfaceEmissionRate', 0, 2),
    surfaceJitter: number('surfaceJitter', 0, 1),
    surfaceNormalOffset: number('surfaceNormalOffset', -1, 1),
    autoRotateEmitter: bool('autoRotateEmitter'),
    collisionsEnabled: bool('collisionsEnabled'),
    collisionSourceMode: source.collisionSourceMode === 'combustible'
      || source.collisionSourceMode === 'selected-emitter'
      ? source.collisionSourceMode
      : 'all',
    collisionFillMode: source.collisionFillMode === 'shell' ? 'shell' : 'closed',
    collisionShellThickness: Math.round(number('collisionShellThickness', 0, 4)),
    collisionClosingIterations: Math.round(number('collisionClosingIterations', 0, 2)),
    collisionMinimumComponentVoxels: Math.round(
      number('collisionMinimumComponentVoxels', 0, 4_096),
    ),
    collisionDistanceBand: Math.round(number('collisionDistanceBand', 2, 32)),
    collisionFaceApertureMode: source.collisionFaceApertureMode === 'geometric-supersampled'
      ? 'geometric-supersampled'
      : source.collisionFaceApertureMode === 'geometric-contour'
        ? 'geometric-contour'
        : source.collisionFaceApertureMode === 'geometric-cutcell'
          ? 'geometric-cutcell'
        : 'sdf',
    collisionFaceApertureSupersample: source.collisionFaceApertureMode === 'geometric-supersampled'
      ? 2
      : source.collisionFaceApertureMode === 'geometric-contour'
        ? 8
        : 1,
    collisionSlip: number('collisionSlip', 0, 1),
    collisionPushOut: number('collisionPushOut', 0, 2),
    collisionMinimumFluidFraction: number('collisionMinimumFluidFraction', 0.02, 0.5),
    collisionSmallCellStabilization: source.collisionSmallCellStabilization === 'redistribute-rhs'
      ? 'redistribute-rhs'
      : source.collisionSmallCellStabilization === 'redistribute-rhs-ownership'
        ? 'redistribute-rhs-ownership'
        : 'clamp',
    collisionSmallCellRedistributionStrength: number('collisionSmallCellRedistributionStrength', 0, 1),
    collisionSmallCellMinimumOpenFace: number('collisionSmallCellMinimumOpenFace', 0, 1),
    collisionMotionMode: source.collisionMotionMode === 'selected-rigid'
      ? 'selected-rigid'
      : 'static',
    collisionWallCoupling: number('collisionWallCoupling', 0, 1),
    collisionMaximumLinearSpeed: number('collisionMaximumLinearSpeed', 0.1, 100),
    collisionMaximumAngularSpeed: number('collisionMaximumAngularSpeed', 0.1, 100),
    domainWidth: number('domainWidth', domainLimits.width.min, 32),
    domainHeight: number('domainHeight', domainLimits.height.min, 32),
    domainDepth: number('domainDepth', domainLimits.depth.min, 48),
    domainCenterX: number('domainCenterX', -64, 64),
    domainCenterZ: number('domainCenterZ', -64, 64),
    domainBottomOffset: number('domainBottomOffset', -16, 32),
    showFloorGrid: bool('showFloorGrid'),
    showDomainBounds: bool('showDomainBounds'),
    showWorldAxes: bool('showWorldAxes'),
    showEmitterMeshes: bool('showEmitterMeshes'),
    showEmitterWireframe: bool('showEmitterWireframe'),
    timelineEnabled: bool('timelineEnabled'),
    timelineClearEnabled: bool('timelineClearEnabled'),
    timelineClearAt: number('timelineClearAt', 0.05, 3600),
  };
}

function sanitizeEmitter(
  value: unknown,
  fallbackId: string,
  occupiedIds: Set<string>,
  occupiedSlots: Set<number>,
  sourceSchemaVersion: typeof VOLUME_SCENE_LEGACY_SCHEMA_VERSION
    | typeof VOLUME_SCENE_PREVIOUS_SCHEMA_VERSION
    | typeof VOLUME_SCENE_MATERIAL_SCHEMA_VERSION
    | typeof VOLUME_SCENE_FLOOR_GUIDES_SCHEMA_VERSION
    | typeof VOLUME_SCENE_FLOOR_FILM_SCHEMA_VERSION
    | typeof VOLUME_SCENE_FLOW_FORCES_SCHEMA_VERSION
    | typeof VOLUME_SCENE_WOOD_VFX_SCHEMA_VERSION
    | typeof VOLUME_SCENE_DIRECTIONAL_SCHEMA_VERSION
    | typeof VOLUME_SCENE_OPTICAL_SCHEMA_VERSION
    | typeof VOLUME_SCENE_CONSUMPTION_SCHEMA_VERSION
    | typeof VOLUME_SCENE_SCHEMA_VERSION,
): VolumeSceneEmitterSnapshot | null {
  if (!isRecord(value)) return null;
  const rawSource = typeof value.source === 'string' ? value.source : '';
  const source = rawSource === 'imported'
    || rawSource === 'teapot'
    || rawSource === 'ground-flame'
    || rawSource === 'sphere'
    || rawSource === 'box'
    || rawSource === 'cylinder'
    || rawSource === 'cone'
    || rawSource === 'torus'
    ? rawSource
    : 'teapot';
  const assetId = source === 'imported' && typeof value.assetId === 'string'
    && /^[a-zA-Z0-9._-]{1,120}$/.test(value.assetId)
    ? value.assetId
    : null;
  // Reject an unrestorable imported record before reserving its id or slot.
  // Otherwise a malformed record could consume capacity and perturb the stable
  // slot layout of the valid emitters that follow it.
  if (source === 'imported' && assetId === null) return null;
  const rawId = typeof value.id === 'string' && /^[a-zA-Z0-9._-]{1,80}$/.test(value.id)
    ? value.id
    : fallbackId;
  let id = rawId;
  let suffix = 2;
  while (occupiedIds.has(id)) {
    id = `${rawId}-${suffix}`;
    suffix += 1;
  }
  occupiedIds.add(id);

  const requestedSlot = Math.round(clamp(finiteNumber(value.slot, occupiedSlots.size), 0, 7));
  let slot = requestedSlot;
  while (occupiedSlots.has(slot) && slot < 8) slot += 1;
  if (slot >= 8) slot = [...Array(8).keys()].find((candidate) => !occupiedSlots.has(candidate)) ?? 7;
  occupiedSlots.add(slot);

  const rawSettings = isRecord(value.settings) ? value.settings : {};
  const settings = sanitizeEmitterSettings({
    ...(sourceSchemaVersion>=11&&rawSettings.burstEvents!==undefined
      ?{burstEvents:rawSettings.burstEvents as VolumeSceneEmitterSnapshot['settings']['burstEvents']}:{}),
    // Reserved future keys in V1–V4 cannot silently replace their source.
    ...(sourceSchemaVersion >= 5 && rawSettings.floorFilmSource !== undefined
      ? { floorFilmSource: rawSettings.floorFilmSource as VolumeSceneEmitterSnapshot['settings']['floorFilmSource'] } : {}),
    ...(sourceSchemaVersion >= 6 && rawSettings.woodVfxSource !== undefined
      && !(sourceSchemaVersion<10 && isRecord(rawSettings.woodVfxSource) && rawSettings.woodVfxSource.method===MATERIAL_VFX_SOURCE_METHOD)
      ? { woodVfxSource: rawSettings.woodVfxSource as VolumeSceneEmitterSnapshot['settings']['woodVfxSource'] } : {}),
    ...(sourceSchemaVersion >= 8 && rawSettings.directionalSource !== undefined
      ? { directionalSource: rawSettings.directionalSource as VolumeSceneEmitterSnapshot['settings']['directionalSource'] } : {}),
    ...(sourceSchemaVersion >= 9 && rawSettings.vfxSeedShape !== undefined
      ? { vfxSeedShape: rawSettings.vfxSeedShape as VolumeSceneEmitterSnapshot['settings']['vfxSeedShape'] } : {}),
    smokeDensity: finiteNumber(rawSettings.smokeDensity, 0),
    temperature: finiteNumber(rawSettings.temperature, 0),
    surfaceEmissionRate: finiteNumber(rawSettings.surfaceEmissionRate, 0),
    surfaceSampleCount: finiteNumber(rawSettings.surfaceSampleCount, 128),
    motionBoost: finiteNumber(rawSettings.motionBoost, 0),
    windStrength: finiteNumber(rawSettings.windStrength, 0),
    autoRotate: Boolean(rawSettings.autoRotate),
    ignitionDuration: finiteNumber(rawSettings.ignitionDuration, 0.65),
    extinctionDuration: finiteNumber(rawSettings.extinctionDuration, 1.1),
    timelineEnabled: Boolean(rawSettings.timelineEnabled),
    igniteAt: finiteNumber(rawSettings.igniteAt, 0),
    extinguishAt: finiteNumber(rawSettings.extinguishAt, 6),
  });
  const lifecycle = LIFECYCLE_VALUES.has(value.lifecycle as VolumeEmitterLifecycleState)
    ? value.lifecycle as VolumeEmitterLifecycleState
    : settings.timelineEnabled ? 'off' : 'burning';
  const primitiveIds = Array.isArray(value.selectedPrimitiveIds)
    ? [...new Set(value.selectedPrimitiveIds.filter((item): item is string => (
      typeof item === 'string' && item.length <= 512
    )))]
    : [];
  const material = sourceSchemaVersion >= VOLUME_SCENE_MATERIAL_SCHEMA_VERSION
    ? sanitizeSurfaceMaterialAuthorState(value.material, MIGRATED_SURFACE_MATERIAL)
    : createSurfaceMaterialAuthorState('non-combustible-v1');
  let materialVfxState;
  if(sourceSchemaVersion>=10 && value.materialVfxState!==undefined) {
    const checkpoint=value.materialVfxState;
    const selectedIds=new Set(primitiveIds);
    if(settings.woodVfxSource?.method!==MATERIAL_VFX_SOURCE_METHOD || !isRecord(checkpoint)
      || !Array.isArray(checkpoint.primitiveIds) || checkpoint.primitiveIds.length!==primitiveIds.length
      || checkpoint.primitiveIds.some(id=>typeof id!=='string'||!selectedIds.has(id)))throw new Error('Checkpoint de consommation visuelle incompatible.');
    const state=restoreWoodVfx(checkpoint,settings.woodVfxSource,checkpoint.primitiveIds as string[],material);
    if(!state)throw new Error('Checkpoint de consommation visuelle invalide.');
    materialVfxState=snapshotWoodVfx(state);
  }

  return {
    id,
    slot,
    source,
    assetId,
    name: typeof value.name === 'string' && value.name.trim()
      ? value.name.slice(0, 240)
      : source === 'ground-flame'
        ? 'Flamme au sol'
        : source === 'teapot'
          ? 'Théière Three.js'
          : source === 'sphere'
            ? 'Sphère'
            : source === 'box'
              ? 'Cube'
              : source === 'cylinder'
                ? 'Cylindre'
                : source === 'cone'
                  ? 'Cône'
                  : source === 'torus'
                    ? 'Tore'
                    : 'Émetteur importé',
    selectedPrimitiveIds: primitiveIds,
    material,
    ...(materialVfxState?{materialVfxState}:{}),
    settings,
    lifecycle,
    envelope: clamp(finiteNumber(value.envelope, lifecycle === 'off' ? 0 : 1), 0, 1),
    transform: sanitizeTransform(value.transform),
    timelineIgniteTriggered: Boolean(value.timelineIgniteTriggered),
    timelineExtinguishTriggered: Boolean(value.timelineExtinguishTriggered),
  };
}

export function createVolumeSceneDocument({
  appVersion,
  controls,
  quality,
  requestedRealism = DEFAULT_VOLUME_REALISM,
  fieldMigrationMode,
  emitterScene,
  savedAt = new Date().toISOString(),
}: CreateDocumentOptions): VolumeSceneDocument {
  return {
    kind: VOLUME_SCENE_KIND,
    schemaVersion: VOLUME_SCENE_SCHEMA_VERSION,
    appVersion,
    savedAt,
    quality,
    realism: {
      requested: requestedRealism,
      modelVersion: requestedRealism,
    },
    fieldMigrationMode,
    controls: { ...controls, flowForces: parseAuthoredFlowForces(controls.flowForces ?? []) },
    simulationTime: Math.max(0, emitterScene.timelineTime),
    timelineClearTriggered: emitterScene.timelineClearTriggered,
    selectedEmitterId: emitterScene.selectedEmitterId,
    emitters: emitterScene.emitters.map((emitter) => ({
      id: emitter.id,
      slot: emitter.slot,
      source: emitter.model.source,
      assetId: emitter.assetId,
      name: emitter.model.name,
      selectedPrimitiveIds: [...emitter.model.selectedPrimitiveIds],
      material: sanitizeSurfaceMaterialAuthorState(emitter.material),
      settings: sanitizeEmitterSettings(emitter.settings),
      lifecycle: emitter.lifecycle,
      envelope: emitter.envelope,
      transform: {
        position: [...emitter.transform.position],
        quaternion: [...emitter.transform.quaternion],
        scale: [...emitter.transform.scale],
      },
      timelineIgniteTriggered: emitter.timelineIgniteTriggered,
      timelineExtinguishTriggered: emitter.timelineExtinguishTriggered,
    })),
  };
}

export function sanitizeVolumeSceneDocument(
  value: unknown,
  defaultControls: VolumeControls,
): VolumeSceneDocument {
  if (!isRecord(value)) throw new Error('Le fichier de scène doit contenir un objet JSON.');
  if (value.kind !== VOLUME_SCENE_KIND) {
    throw new Error(`Type de document non pris en charge : ${String(value.kind ?? 'absent')}.`);
  }
  if (
    value.schemaVersion !== VOLUME_SCENE_LEGACY_SCHEMA_VERSION
    && value.schemaVersion !== VOLUME_SCENE_PREVIOUS_SCHEMA_VERSION
    && value.schemaVersion !== VOLUME_SCENE_MATERIAL_SCHEMA_VERSION
    && value.schemaVersion !== VOLUME_SCENE_FLOOR_GUIDES_SCHEMA_VERSION
    && value.schemaVersion !== VOLUME_SCENE_FLOOR_FILM_SCHEMA_VERSION
    && value.schemaVersion !== VOLUME_SCENE_WOOD_VFX_SCHEMA_VERSION
    && value.schemaVersion !== VOLUME_SCENE_FLOW_FORCES_SCHEMA_VERSION
    && value.schemaVersion !== VOLUME_SCENE_DIRECTIONAL_SCHEMA_VERSION
    && value.schemaVersion !== VOLUME_SCENE_OPTICAL_SCHEMA_VERSION
    && value.schemaVersion !== VOLUME_SCENE_CONSUMPTION_SCHEMA_VERSION
    && value.schemaVersion !== VOLUME_SCENE_SCHEMA_VERSION
  ) {
    throw new Error(
      `Version de scène ${String(value.schemaVersion ?? 'absente')} non prise en charge ; versions acceptées 1 à ${VOLUME_SCENE_SCHEMA_VERSION}.`,
    );
  }
  const realismRecord = value.schemaVersion !== VOLUME_SCENE_LEGACY_SCHEMA_VERSION && isRecord(value.realism)
    ? value.realism
    : {};
  const requestedRealism = sanitizeVolumeRealismModelId(
    realismRecord.requested,
    DEFAULT_VOLUME_REALISM,
  );
  const quality = QUALITY_VALUES.has(value.quality as VolumeQuality)
    ? value.quality as VolumeQuality
    : 'balanced';
  const fieldMigrationMode = MIGRATION_VALUES.has(value.fieldMigrationMode as VolumeFieldMigrationMode)
    ? value.fieldMigrationMode as VolumeFieldMigrationMode
    : 'reset';
  const sourceSchemaVersion = value.schemaVersion as
    | typeof VOLUME_SCENE_LEGACY_SCHEMA_VERSION
    | typeof VOLUME_SCENE_PREVIOUS_SCHEMA_VERSION
    | typeof VOLUME_SCENE_MATERIAL_SCHEMA_VERSION
    | typeof VOLUME_SCENE_FLOOR_GUIDES_SCHEMA_VERSION
    | typeof VOLUME_SCENE_FLOOR_FILM_SCHEMA_VERSION
    | typeof VOLUME_SCENE_FLOW_FORCES_SCHEMA_VERSION
    | typeof VOLUME_SCENE_WOOD_VFX_SCHEMA_VERSION
    | typeof VOLUME_SCENE_DIRECTIONAL_SCHEMA_VERSION
    | typeof VOLUME_SCENE_OPTICAL_SCHEMA_VERSION
    | typeof VOLUME_SCENE_CONSUMPTION_SCHEMA_VERSION
    | typeof VOLUME_SCENE_SCHEMA_VERSION;
  const occupiedIds = new Set<string>();
  const occupiedSlots = new Set<number>();
  const rawEmitters = Array.isArray(value.emitters) ? value.emitters.slice(0, 8) : [];
  const emitters = rawEmitters
    .map((emitter, index) => sanitizeEmitter(
      emitter,
      `emitter-${String(index + 1).padStart(3, '0')}`,
      occupiedIds,
      occupiedSlots,
      sourceSchemaVersion,
    ))
    .filter((emitter): emitter is VolumeSceneEmitterSnapshot => emitter !== null);
  const selectedEmitterId = typeof value.selectedEmitterId === 'string'
    && emitters.some((emitter) => emitter.id === value.selectedEmitterId)
    ? value.selectedEmitterId
    : emitters[0]?.id ?? null;

  const rawControls = isRecord(value.controls) ? value.controls : {};
  const controls = sanitizeControls({ ...rawControls,
    miniatureDomain: sourceSchemaVersion >= 9 && rawControls.miniatureDomain === true,
    volumeEmissionGain: sourceSchemaVersion >= 9 ? rawControls.volumeEmissionGain : 1,
    studioAmbient: sourceSchemaVersion >= 9 ? rawControls.studioAmbient : 1,
    emissionReconstruction: sourceSchemaVersion >= 9 && rawControls.emissionReconstruction === true,
    flowForces: sourceSchemaVersion >= 7 ? rawControls.flowForces ?? [] : [] }, defaultControls);
  // A reserved future key in an old document must not change its appearance.
  if (sourceSchemaVersion < 4) controls.showFloorGrid = controls.showDomainBounds;

  return {
    kind: VOLUME_SCENE_KIND,
    schemaVersion: VOLUME_SCENE_SCHEMA_VERSION,
    appVersion: typeof value.appVersion === 'string' ? value.appVersion.slice(0, 80) : 'unknown',
    savedAt: typeof value.savedAt === 'string' && Number.isFinite(Date.parse(value.savedAt))
      ? new Date(value.savedAt).toISOString()
      : new Date().toISOString(),
    quality,
    realism: {
      requested: requestedRealism,
      modelVersion: requestedRealism,
    },
    fieldMigrationMode,
    controls,
    simulationTime: clamp(finiteNumber(value.simulationTime, 0), 0, 86_400),
    timelineClearTriggered: Boolean(value.timelineClearTriggered),
    selectedEmitterId,
    emitters,
  };
}

export function parseVolumeSceneDocument(
  text: string,
  defaultControls: VolumeControls,
): VolumeSceneDocument {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `JSON de scène invalide : ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return sanitizeVolumeSceneDocument(value, defaultControls);
}

export function collectVolumeSceneAssetIds(document: VolumeSceneDocument): string[] {
  const assetIds = new Set<string>();
  for (const emitter of document.emitters) {
    if (emitter.source === 'imported' && emitter.assetId) assetIds.add(emitter.assetId);
  }
  return [...assetIds];
}
