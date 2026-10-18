// @ts-nocheck
import { createDirectionalSourceUniforms, syncDirectionalSources, applyDirectionalSourceVelocity, applyDirectionalSourceEmission } from './engine/volumeDirectionalSourceOps';
import { legacySurfaceSeedFalloffNode, upwardDiscSeedFalloffNode } from './surfaceSeedShape';
/**
 * VolumeFireEngine
 *
 * Derived from the MIT-licensed Three.js example
 * `examples/webgpu_volume_fire.html` at tag r185, Git blob
 * a5000018b4959053493463d3da197a41a141271e.
 *
 * Changes in Flame Lab: React-owned controls, one externally-created
 * GPUDevice, explicit async-safe lifecycle, quality profiles, emission
 * start/stop, GLTF/GLB surface emitters, area-weighted sampling, fixed-point
 * atomic accumulation, responsive resize, visibility suspension and runtime metrics.
 */

import { assertSharedVolumeContext, observeVolumeDeviceLoss, type SharedVolumeContext } from './sharedVolumeContext';
import * as pngSequenceArchive from './pngSequenceArchive';
import { BakeGpuCheckpoint, BAKE_CHECKPOINT_TEXTURE_KEYS } from './bakeCheckpoint';
import { createBakeSourceProvenance } from './bakeSourceProvenance';
import { captureBakeRuntimeState, restoreBakeRuntimeState } from './engine/volumeBakeStateOps';
import { throwIfBakeCancelled as throwIfBakeDownloadCancelled } from './bakeCancellation';
import { setSceneLightOptions, updateSceneLightCache, invalidateSceneLightCache, disposeSceneLightCache, sceneLightCacheStatus } from './engine/volumeSceneLightOps';
import { invalidateEmissionReconstruction, disposeEmissionReconstruction, emissionReconstructionStatus } from './engine/volumeEmissionReconstructionOps';
import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  atomicAdd,
  atomicLoad,
  atomicStore,
  cameraPosition,
  cross,
  float,
  floor,
  fract,
  hue,
  instanceIndex,
  int,
  interleavedGradientNoise,
  instancedArray,
  ivec3,
  length,
  max,
  min,
  mix,
  mx_noise_float,
  pass,
  positionWorld,
  saturation,
  screenCoordinate,
  screenUV,
  smoothstep,
  storage,
  storageTexture,
  struct,
  texture,
  texture3D,
  textureStore,
  uniform,
  uint,
  uvec3,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { DragControls } from 'three/addons/controls/DragControls.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TeapotGeometry } from 'three/addons/geometries/TeapotGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { snoise, snoiseVec3 } from 'three/addons/tsl/math/curlNoise.js';
import { createVolumeSceneDocument, sanitizeVolumeSceneDocument } from '../scene/sceneDocument';
import { sceneRestoreReceipt } from '../scene/sceneImport';
import { MAX_INTERACTION_CAPSULES } from '../interactions/interactionCapsuleBuffer';
import { flamethrowerFillLight } from '../interactions/interactionStroke';
import {
  FUEL_BURN_RATE,
  FUEL_DISSIPATION_PER_SECOND,
  FUEL_HEAT_RELEASE,
  FUEL_IGNITION_TEMPERATURE,
  FUEL_MAX,
  FUEL_REACTION_MINIMUM,
  FUEL_SOOT_YIELD,
  FUEL_SPREAD_MINIMUM,
  FUEL_SPREAD_TEMPERATURE,
} from '../interactions/fuelReactionModel';
import { createFlameUniforms, createFlamePasses, createFlameExpansionPasses, setTransientFlameOptions } from './engine/volumeFlameOps';
import { createFlowForceUniforms, setAuthoredFlowForces, applyAuthoredFlowForceNode } from './engine/volumeFlowForceOps';
import {createSteamAppearanceUniforms,syncSteamAppearance} from './engine/volumeSteamAppearance';
import { createFlameBoundsDyePass } from './engine/volumeFlameBoundsFusionOps';
import { invalidateFlameOpticalField, setTransientFlameRenderOptions } from './engine/volumeFlameOpticalOps';
import { FLAME_LAB_VERSION } from '../version';
import { downloadBlob } from '../utils/downloadBlob';
import { loadLocalGltfFiles } from './LocalGltfAssetLoader';
import { createBuiltinCollisionFixture } from './BuiltinCollisionFixtures';
import { measureRuntimeScope } from '../diagnostics/runtimeProfiler';
import { measureVolumeInitialization, measureVolumeInitializationSync } from '../diagnostics/volumeInitializationTiming';
import {
  noteFrameIntervalGap,
  recordRenderedFrameInterval,
  resumeFrameIntervalRecording,
} from '../diagnostics/frameIntervalSession';
import { createGpuResourceTelemetryTracker } from '../diagnostics/gpuResourceTelemetry';
import {
  GPU_COMPUTE_GROUP_IDS,
  GPU_PASS_PROFILE_DEFAULT_SAMPLE_COUNT,
  aggregateGpuPassProfileSamples,
  buildGpuPassProfileReport,
  clampGpuPassSampleCount,
  getThreeTimestampBackend,
  readCapturedComputeGroups,
  tagTimestampedComputeGroup,
} from '../diagnostics/gpuPassProfiler';
import {
  BLUE_NOISE_TILE_SIZE,
  createBlueNoiseTexture,
} from './blueNoise';
import {
  createDefaultHybridBudget,
  quantizeHybridRenderScale,
  selectHybridGpuTimingSignal,
  shouldApplyHybridRenderScale,
  updateHybridBudget,
} from './hybridBudget';
import { emptySpaceThresholdsForHybrid } from './emptySpaceSkip';
import { toneLutContrast, toneLutLift } from './toneLut';
import { applyStudioSurfaceFill, sanitizeStudioAmbient } from './studioSurfaceLighting';
import {
  hybridSubstepCapForProfile,
  VOLUME_SCALAR_STORAGE_FORMAT,
} from './quality';
import {
  coarseDensityDimensions,
  coarseEmptyRejectThreshold,
} from './coarseDensityOccupancy';
import {
  clampSurfaceSampleCount,
  disposeObjectTree,
  evenPressureIterations,
  isOneRingSmallCellMode,
  isOwnershipSmallCellMode,
  percentile,
  pushMetricSample,
  safeDispose,
  smallCellRedistributionMethodForMode,
  tryInvertMatrix4,
} from './volumeEngineHelpers';
import {
  attachVolumeEmitterSceneOps,
  volumeEmitterSceneOps,
} from './engine/volumeEmitterSceneOps';
import {
  attachVolumeCollisionFieldOps,
  volumeCollisionFieldOps,
} from './engine/volumeCollisionFieldOps';
import {
  attachVolumeDiagnosticOps,
  volumeDiagnosticOps,
} from './engine/volumeDiagnosticOps';
import {
  attachVolumeRenderOps,
  volumeRenderOps,
} from './engine/volumeRenderOps';
import {
  attachVolumeSimulationStepOps,
  volumeSimulationStepOps,
} from './engine/volumeSimulationStepOps';
import {
  attachVolumeInteractionOps,
  volumeInteractionOps,
} from './engine/volumeInteractionOps';
import { attachVolumeAmbientEmberOps, volumeAmbientEmberOps } from './engine/volumeAmbientEmberOps';
import { attachVolumeMatchOps, volumeMatchOps } from './engine/volumeMatchOps';
import {attachVolumeBreathOps,volumeBreathOps} from './engine/volumeBreathOps';
import {attachVolumeBurstOps,volumeBurstOps} from './engine/volumeBurstOps';
import {attachVolumeChallengeOps,volumeChallengeOps} from './engine/volumeChallengeOps';
import {burstFlash} from '../interactions/burstTimeline';
import { applyStudioBackdropScale, sanitizeStudioScale } from './studioBackdrop';
import type { VolumeEngineCoreHost } from './engine/volumeEngineHost';
import { sanitizeVolumeDomain, VOLUME_FLOOR_Y } from './domain';
import {
  FLOOR_FILM_BURN_ALBEDO,
  FLOOR_STAIN_ALBEDO_RESOLUTION,
  createFloorStainModel,
  floorStainPlateScale,
  resetFloorStain,
  restoreFloorStain,
  snapshotFloorStain,
  syncFloorStainRgba,
} from '../interactions/floorStainModel';
import {
  FLOOR_FILM_GAS_DENSITY_RATE, FLOOR_FILM_GAS_TEMPERATURE_RATE, FLOOR_FILM_GAS_LAYER_MIN,
  FLOOR_FILM_BOUNDARY_MIN_RETENTION,
} from '../interactions/floorFilmEmission.ts';
// deterministicBake is loaded via dynamic import in bakeDeterministicFlipbook
// (explicit user export only); keep it out of the static viewport chunk.
import { sanitizeHighQualityCaptureOptions } from './highQualityCapture';
import {
  composeStillImage,
  stillImageFileSuffix,
  stillImagePlateColor,
} from './stillImageExport';
import {
  MAX_VOLUME_EMITTERS,
  advanceEmitterLifecycle,
  allocateEmitterSampleBudget,
  beginExtinction,
  beginIgnition,
  createEmitterSettingsFromControls,
  sanitizeEmitterSettings,
} from './multiEmitter';
import {
  buildAreaWeightedSurfaceSamples,
  buildSelectedSurfaceTriangleSoupAsync,
  createEmitterModelInfo,
  inspectSurfaceEmitter,
} from './SurfaceEmitterSampler';
import { SolidVoxelizerClient } from './SolidVoxelizerClient';
import { captureWoodVfxSources, restoreWoodVfxSources, resetWoodVfxSources } from './woodVfxSourceOps';
import {MATERIAL_VFX_SOURCE_METHOD,snapshotWoodVfx} from '../interactions/woodVfxSource';
import { SmallCellStudyClient } from './SmallCellStudyClient';
import { GeometricFaceFractionClient } from './GeometricFaceFractionClient';
// geometricFaceFractions is loaded via dynamic import in volumeDiagnosticOps
// (user-triggered oracle only); keep it out of the static viewport chunk.
import { CollisionDiagnosticsClient } from '../diagnostics/CollisionDiagnosticsClient';
import { RigidMotionDiagnosticsClient } from '../diagnostics/RigidMotionDiagnosticsClient';
import {
  createEmptySolidField,
  createEmptySolidGeometryField,
  MAX_SOLID_TRIANGLES,
} from './solidVoxelizer';
import { createEmptySharedFaceApertureField } from './sharedFaceApertures';
import {
  buildSmallCellNeighborhoodPlan,
  type VolumeSmallCellStudyReport,
} from './smallCellStateRedistribution';
import {
  buildRuntimeApertureGeometry,
  packRuntimeGeometryToSharedFaceRgba8,
} from './runtimeApertureSampling';
import type { VolumeSmallCellGpuRhsDiagnosticReport } from './smallCellGpuRhsDiagnostics';
import type { SmallCellOwnershipCsrDiagnosticReport } from './smallCellOwnershipRhsDiagnostics';
import {
  exportInvertedOwnershipGatherCsr,
  type SmallCellInvertedOwnershipGatherCsr,
} from './smallCellOwnershipRhsGather';
import type { VolumePressureConvergenceDiagnosticReport } from './pressureConvergenceDiagnostics';
// fieldMigration is loaded via dynamic import in the snapshot/restore paths
// (user-triggered readbacks only); keep it out of the static viewport chunk.
import type { VolumeRigidMotionBoundaryDiagnosticReport } from './rigidMotionBoundaryDiagnostics';
import {
  RIGID_COLLISION_APERTURE_METHOD,
  RIGID_COLLISION_MOTION_METHOD,
  clampRigidMotionVelocities,
  createRigidCollisionMotionFrame,
  createRigidCollisionPose,
} from './rigidCollisionMotion';
import {
  createRigidMotionSamplePhases,
  evaluateRigidMotionTrajectory,
  sanitizeRigidMotionTrajectoryOptions,
} from './rigidMotionTrajectory';
import {
  createRigidMotionCampaignSample,
  rigidMotionCampaignHasUsableMotion,
  sanitizeRigidMotionCampaignOptions,
} from './rigidMotionValidationCampaign';

import {
  EMISSION_FIXED_POINT,
  GPU_TIMESTAMP_RESOLVE_INTERVAL_MS,
  IMPORTED_EMITTER_TARGET_SIZE,
  MAX_EMISSION_MOVEMENT_FACTOR,
  MAX_EMISSION_SURFACE_AREA,
  MAX_SIMULATION_STEPS,
  OWNERSHIP_CSR_MEMBERSHIP_HARD_CAP,
  OWNERSHIP_CSR_MEMBERSHIP_MULTIPLIER,
  SIMULATION_STEP,
  SURFACE_SAMPLE_SEED,
  VOLUMETRIC_LAYER,
  catchUpAccumulatorSeconds,
  catchUpSubstepLimit,
} from './volumeEngineConstants';
import {
  DEFAULT_VOLUME_CAMERA,
  VolumeCameraNavigator,
  computeVolumeHomeCamera,
  emitterFollowTarget,
  emitterFollowLift,
  followOrbitDeadZone,
  followOrbitResponsiveness,
  followOrbitTarget,
} from './volumeCamera';
import {
  resolveVolumeShadowsEnabled,
} from './volumeShadows';
import { prefersReducedMotion } from './prefersReducedMotion';
import { sanitizeVolumeEmissionGain } from './volumeEmissionGain';
import { flamethrowerStrength } from '../interactions/flamethrowerGesture';
import { renderWithFlamethrowerShake } from './flamethrowerCameraShake';
import { FLAME_BLUE_COLOR, FLAME_SOOT_ABSORPTION, sanitizeFlameColorControls } from './flameColorModel';
import { flickerGain, sanitizeFlickerAmount } from './flameFlicker';
import { sanitizeFlameDetail } from './flameDetailModel';
import { sanitizeToneMapper } from './volumeToneMapping';
import { FLAME_POINT_LIGHT_LEGACY_COLOUR, FLAME_POINT_LIGHT_FLICKER_LOW, FLAME_POINT_LIGHT_FLICKER_HIGH } from './flamePointLight';
import { sha256Hex } from '../scene/checksum';
import { captureLookComparisonBlobPair as runLookComparisonCapture } from './lookComparisonCapture';
import { FrozenRendererFrames } from './frozenRendererFrames';

const flickerLowColour = new THREE.Color(FLAME_POINT_LIGHT_FLICKER_LOW);
const flickerHighColour = new THREE.Color(FLAME_POINT_LIGHT_FLICKER_HIGH);
const flickerLegacyColour = new THREE.Color(FLAME_POINT_LIGHT_LEGACY_COLOUR);

class VolumeFireEngineImpl {
  constructor({
    canvas,
    device,
    quality,
    profile,
    capabilities,
    initialControls,
    initialBackgroundColor,
    onStatus,
    onEmitterInfo,
    onEmitterTransformStart,
    sharedContext = null as SharedVolumeContext | null,
  }) {
    if (sharedContext) assertSharedVolumeContext(sharedContext, device, canvas);
    this.sharedContext = sharedContext;
    this.ownsRenderer = !sharedContext;
    this.canvas = canvas;
    this.device = device;
    this.quality = quality ?? 'balanced';
    this.profile = profile;
    this.capabilities = capabilities;
    this.controlsSnapshot = { ...initialControls };
    this.viewportBackgroundColor = /^#[0-9a-f]{6}$/i.test(initialBackgroundColor ?? '')
      ? initialBackgroundColor
      : '#151d25';
    this.onStatus = onStatus;
    this.onEmitterInfo = onEmitterInfo;
    this.onEmitterTransformStart = onEmitterTransformStart;

    const [gridX, gridY, gridZ] = profile.grid;
    this.gridX = gridX;
    this.gridY = gridY;
    this.gridZ = gridZ;
    this.cellCount = gridX * gridY * gridZ;
    const [collisionGridX, collisionGridY, collisionGridZ] = profile.collisionGrid;
    this.collisionGridX = collisionGridX;
    this.collisionGridY = collisionGridY;
    this.collisionGridZ = collisionGridZ;
    this.collisionVoxelCount = collisionGridX * collisionGridY * collisionGridZ;
    this.texel = new THREE.Vector3(1 / gridX, 1 / gridY, 1 / gridZ);
    this.collisionTexel = new THREE.Vector3(
      1 / collisionGridX,
      1 / collisionGridY,
      1 / collisionGridZ,
    );
    const initialDomain = sanitizeVolumeDomain(initialControls);
    this.volumeWorldSize = new THREE.Vector3(
      initialDomain.width,
      initialDomain.height,
      initialDomain.depth,
    );
    this.volumeCenter = new THREE.Vector3(
      initialDomain.centerX,
      initialDomain.centerY,
      initialDomain.centerZ,
    );
    this.volumeDiagonal = initialDomain.diagonal;
    this.domainBottomY = initialDomain.bottomY;
    this.domainStateKey = '';
    this.domainMetricKey = '';
    this.cameraHomePoseApplied = false;
    this.domainPressureDirty = false;
    this.domainBounds = new THREE.Box3();
    this.domainMinimum = new THREE.Vector3();
    this.domainMaximum = new THREE.Vector3();
    this.domainCorrection = new THREE.Vector3();
    this.cellWorldSize = new THREE.Vector3();
    this.inverseCellSize = new THREE.Vector3();
    this.inverseCellSizeSquared = new THREE.Vector3();
    this.pressureDenominator = 1;
    this.updateDomainBounds();

    this.disposed = false;
    this.running = false;
    this.suspended = document.hidden;
    this.textures = [];
    this.geometries = [];
    this.materials = [];
    this.simulationTime = 0;
    this.accumulator = 0;
    this.previousFrameTime = undefined;
    this.lastPausedRenderTime = -Infinity;
    this.lastRenderedControls = null;
    this.frameCounter = 0;
    this.fpsWindowStart = performance.now();
    this.lastSubsteps = 0;
    this.lastDispatches = 0;
    this.lastFrameCpuMs = 0;
    this.lastSimulationCpuMs = 0;
    this.lastRenderCpuMs = 0;
    this.frameCpuSamples = [];
    this.frameIntervalSamples = [];
    this.simulationCpuSamples = [];
    this.renderCpuSamples = [];
    this.gpuComputeSamples = [];
    this.gpuRenderSamples = [];
    this.lastGpuComputeMs = 0;
    this.lastGpuRenderMs = 0;
    this.lastEmittedSampleWork = 0;
    this.lastActiveEmitterSlots = 0;
    this.lastResolveDispatched = false;
    // Reused per-substep dispatch batches: encodeSimulationStep runs up to
    // MAX_SIMULATION_STEPS times per frame and used to rebuild every batch
    // array, the logical-group descriptors and a flatMap copy each substep.
    // tagTimestampedComputeGroup defines non-configurable properties, so each
    // array is tagged exactly once here and afterwards only mutated in place.
    this.simulationBatches = {
      maintenance: tagTimestampedComputeGroup([], GPU_COMPUTE_GROUP_IDS.maintenance),
      advection: tagTimestampedComputeGroup([], GPU_COMPUTE_GROUP_IDS.advection),
      pressure: tagTimestampedComputeGroup([], GPU_COMPUTE_GROUP_IDS.pressure),
      projection: tagTimestampedComputeGroup([], GPU_COMPUTE_GROUP_IDS.projection),
      emission: tagTimestampedComputeGroup([], GPU_COMPUTE_GROUP_IDS.emission),
      occupancy: tagTimestampedComputeGroup([], GPU_COMPUTE_GROUP_IDS.occupancy),
      flat: tagTimestampedComputeGroup([], GPU_COMPUTE_GROUP_IDS.simulation),
    };
    this.simulationLogicalGroups = [
      {
        id: 'maintenance',
        label: 'Maintenance',
        timestampId: GPU_COMPUTE_GROUP_IDS.maintenance,
        nodes: this.simulationBatches.maintenance,
      },
      {
        id: 'advection',
        label: 'Advection + divergence',
        timestampId: GPU_COMPUTE_GROUP_IDS.advection,
        nodes: this.simulationBatches.advection,
      },
      {
        id: 'pressure',
        label: 'Pression',
        timestampId: GPU_COMPUTE_GROUP_IDS.pressure,
        nodes: this.simulationBatches.pressure,
      },
      {
        id: 'projection',
        label: 'Projection + scalaires',
        timestampId: GPU_COMPUTE_GROUP_IDS.projection,
        nodes: this.simulationBatches.projection,
      },
      {
        id: 'emission',
        label: 'Émission',
        timestampId: GPU_COMPUTE_GROUP_IDS.emission,
        nodes: this.simulationBatches.emission,
      },
      {
        id: 'occupancy',
        label: 'Coarse density occupancy',
        timestampId: GPU_COMPUTE_GROUP_IDS.occupancy,
        nodes: this.simulationBatches.occupancy,
      },
    ];
    this.hybridBudget = createDefaultHybridBudget({
      raySteps: this.controlsSnapshot?.raySteps ?? 22,
      pressureIterations: this.controlsSnapshot?.pressureIterations ?? 2,
      renderScale: this.controlsSnapshot?.renderScale ?? 0.58,
      maxSubstepsCap: hybridSubstepCapForProfile(this.profile, MAX_SIMULATION_STEPS),
    });
    this.lastEffectiveRaySteps = this.hybridBudget.effectiveRaySteps;
    this.adaptiveRayActive = false;
    this.lastControlsApplyKey = '';
    this.lastControlsReference = null;
    this.lastEffectiveRenderScale = this.hybridBudget.effectiveRenderScale;
    this.lastRequestedRenderScale = this.controlsSnapshot?.renderScale ?? null;
    this.lastRenderScaleAppliedAt = -Infinity;
    this.blueNoiseTexture = null;
    this.emitterSceneRevision = 0;
    this.metricsEmitterSceneCache = null;
    this.metricsEmitterSceneCacheRevision = -1;
    this.lastEmitterInfoPublishKey = '';
    this.lastMeshLookKey = '';
    this.gpuTimingStatus = capabilities.timestampQuery ? 'warming' : 'unavailable';
    this.gpuTimingPending = false;
    this.gpuTimingPendingGeneration = -1;
    this.gpuTimingGeneration = 0;
    this.gpuTimingResolvePromise = null;
    this.gpuResources = createGpuResourceTelemetryTracker();
    this.pendingGpuPassCapture = null;
    this.activeGpuPassCapture = null;
    this.gpuPassCapturePromise = null;
    this.cameraNavigator = null;
    this.cameraFollowScratch = new THREE.Vector3();
    this.nextGpuTimingResolveAt = performance.now() + GPU_TIMESTAMP_RESOLVE_INTERVAL_MS;
    this.droppedSimulationSeconds = 0;
    this.overloadFrames = 0;
    this.canvasWidth = 0;
    this.canvasHeight = 0;
    this.latestMetrics = null;
    this.lastPostState = '';
    this.lastEmissionEnabledKey = initialControls.emissionEnabled ? 1 : 0;
    this.curlNoiseFrequency = initialControls.turbulenceFrequency;
    this.curlNoiseDirty = false;
    this.surfaceSampleCapacity = profile.maxSurfaceSamples;
    this.totalSurfaceSampleCount = 0;
    this.totalRequestedSurfaceSamples = 0;
    this.emitters = new Map();
    this.emitterOrder = [];
    this.selectedEmitterId = null;
    // Pointer picking is interaction-driven only. Reuse all caller-owned
    // collections so hovering a tool never grows an unbounded queue.
    this.interactionRaycaster = new THREE.Raycaster();
    this.interactionPointerNdc = new THREE.Vector2();
    this.interactionPickTargets = [];
    this.interactionPickIntersections = [];
    this.interactionPickSeen = new Set();
    this.interactionPickOwnerByObject = new Map();
    this.interactionPickNormal = new THREE.Vector3();
    this.interactionPickDirection = new THREE.Vector3();
    this.interactionPickUp = new THREE.Vector3(0, 1, 0);
    this.interactionPickBox = new THREE.Box3();
    this.interactionPickPlane = new THREE.Plane();
    this.interactionPickPoint = new THREE.Vector3();
    this.interactionPickBoxPoint = new THREE.Vector3();
    // V0 interaction transport is explicitly opt-in and allocates nothing
    // until an accepted gesture is queued.
    // Availability is independent of lazy capsule/pipeline allocation. A
    // prepared finite source must work before the first pointer tool gesture.
    this.interactiveMaterialsEnabled = import.meta.env.VITE_INTERACTIVE_MATERIALS !== '0';
    this.fuelReactionActive = false;
    this.combustFuelPass = null;
    this.commitAdvectedDyePass = null;
    this.interactionStrokeQueue = [];
    this.interactionSustainStroke = null;
    this.waterSteam = null;
    this.breathSerial = 0;
    this.breathPreparation = null;
    this.burstProcessedTick=-1;
    this.challengeRun=null;
    this.challengeSerial=0;
    this.burstPreparation=null;
    this.burstPreparedPool=null;
    this.matchInteraction = null;
    this.matchPresentation = null;
    this.matchPreparation = null;
    this.flamethrowerGesture = null;
    this.interactionFillLight = null;
    this.interactionSustainParticleAt = 0;
    this.interactionCapsuleAttribute = null;
    this.interactionCapsuleStorage = null;
    this.interactionResolvePass = null;
    this.interactionVelocityInjectPass = null;
    this.interactionVelocityCommitPass = null;
    this.interactionVelocityPending = false;
    this.uInteractionCapsuleCount = null;
    this.createInteractionResolvePass = null;
    this.createInteractionVelocityPasses = null;
    this.interactionCapsuleCount = 0;
    this.interactionCapsuleDeferredPointCount = 0;
    this.interactionCapsuleUploadRevision = 0;
    this.interactionCapsuleAllocationCount = 0;
    this.interactionCapsuleReleaseCount = 0;
    this.interactionCapsuleDispatchCount = 0;
    this.interactionCapsuleAppliedPointCount = 0;
    this.ambientEmberStates = new Map();
    this.interactionParticlePool = null;
    this.interactionParticleGeometry = null;
    this.interactionParticleMaterial = null;
    this.interactionParticleTexture = null;
    this.interactionParticleMesh = null;
    this.interactionParticleMatrix = null;
    this.interactionParticlePosition = null;
    this.interactionParticleScale = null;
    this.interactionParticleSpawnedCount = 0;
    this.interactionParticleRecycledCount = 0;
    this.interactionParticleAllocationCount = 0;
    this.interactionParticleReleaseCount = 0;
    this.interactionWarmupStatus = 'idle';
    this.interactionWarmupCount = 0;
    this.floorStain = null;
    this.floorStainTexture = null;
    this.floorFilmPresentation = null;
    this.woodVfxPresentation = null;
    this.floorFilmEmissionData = null;
    this.floorFilmEmissionTexture = null;
    this.floorFilmResolvePass = null;
    this.floorFilmInteractionResolvePass = null;
    this.createFloorFilmResolvePass = null;
    this.interactionWarmupGeneration = 0;
    this.interactionWarmupPromise = null;
    this.nextEmitterSerial = 1;
    this.nextAssetSerial = 1;
    this.emitterLoadGeneration = 0;
    this.emitterSceneWarnings = [];
    this.combinedEmitterBounds = new THREE.Box3();
    this.combinedEmitterSize = new THREE.Vector3();
    this.combinedEmitterCenter = new THREE.Vector3();
    this.timelineClearTriggered = false;
    this.timelineClearDispatchPending = false;
    this.draggedEmitterId = null;
    this.snapshotCaptureInProgress = false;
    this.sceneRestoreDepth = 0;
    this.deterministicFrameCaptureInProgress = false;
    this.lookComparisonCaptureInProgress = false;
    this.lookComparisonEngineLock = false;
    this.lookComparisonFrameDriver = null;
    this.lookComparisonInvalidated = null;
    this.lookComparisonPendingResize = null;
    this.lookComparisonGeneration = 1;
    this.lookComparisonFaulted = false;
    this.gpuDeviceLost = false;
    this.hybridPolicyOverride = null;
    this.unregisterDeviceLossObserver = observeVolumeDeviceLoss(this.device, this);
    this.configurationExportInProgress = false;
    this.bakeCaptureInProgress = false;
    this.activeBakeCheckpoint = null;
    this.lastBakeCheckpointReceipt = null;
    this.activeAlphaCoverageCapture = null;
    this.snapshotPromise = null;
    this.lastFieldMigrationReport = null;
    const collisionCacheBudgetMiB = Math.min(
      128,
      Math.max(32, Math.ceil((profile.estimatedCollisionFieldMiB ?? 8) * 8)),
    );
    this.solidVoxelizer = new SolidVoxelizerClient({
      cacheByteBudget: collisionCacheBudgetMiB * 1024 * 1024,
    });
    this.geometricFaceFractions = new GeometricFaceFractionClient();
    this.smallCellStudy = new SmallCellStudyClient();
    this.collisionDiagnostics = new CollisionDiagnosticsClient();
    this.rigidMotionDiagnostics = new RigidMotionDiagnosticsClient();
    this.collisionValidationPromise = null;
    this.lastCollisionValidationReport = null;
    this.rigidMotionDiagnosticPromise = null;
    this.lastRigidMotionDiagnosticReport = null;
    this.rigidMotionDiagnosticGeneration = 0;
    this.rigidMotionCampaignPromise = null;
    this.rigidMotionCampaignGeneration = 0;
    this.scriptedRigidMotion = null;
    this.geometricApertureReferencePromise = null;
    this.lastGeometricApertureReferenceReport = null;
    this.smallCellStudyPromise = null;
    this.lastSmallCellStudyReport = null;
    this.smallCellGpuRhsDiagnosticPromise = null;
    this.lastSmallCellGpuRhsDiagnosticReport = null;
    this.lastOwnershipCsrDiagnosticReport = null;
    this.smallCellGpuRhsDiagnosticGeneration = 0;
    this.pressureConvergenceDiagnosticPromise = null;
    this.lastPressureConvergenceDiagnosticReport = null;
    this.pressureConvergenceDiagnosticGeneration = 0;
    this.lastCollisionTriangleSoup = null;
    this.browserBaselineSamplingPromise = null;
    this.collisionCacheBudgetMiB = collisionCacheBudgetMiB;
    this.collisionStatus = initialControls.collisionsEnabled ? 'dirty' : 'disabled';
    this.collisionBuildGeneration = 0;
    this.collisionRevision = 0;
    this.collisionBuildTimer = null;
    this.collisionBuildPromise = null;
    this.collisionMetrics = {
      triangleCount: 0,
      candidateTests: 0,
      surfaceVoxelCount: 0,
      interiorVoxelCount: 0,
      solidVoxelCount: 0,
      exteriorVoxelCount: this.collisionVoxelCount,
      boundaryVoxelCount: 0,
      boundaryContactVoxelCount: 0,
      fillApplied: false,
      likelyOpenMesh: false,
      leakRisk: 'none',
      closingIterations: 0,
      closingChangedVoxelCount: 0,
      sourceSolidComponentCount: 0,
      solidComponentCount: 0,
      surfaceComponentCount: 0,
      interiorComponentCount: 0,
      largestSolidComponentVoxelCount: 0,
      removedComponentCount: 0,
      removedVoxelCount: 0,
      isolatedSurfaceVoxelCount: 0,
      minimumComponentVoxels: 0,
      distanceMethod: 'euclidean-separable-edt',
      minimumCellSize: Math.min(
        this.volumeWorldSize.x / this.collisionGridX,
        this.volumeWorldSize.y / this.collisionGridY,
        this.volumeWorldSize.z / this.collisionGridZ,
      ),
      distanceBandWorld: 0,
      interfaceHalfDiagonal: 0,
      normalVoxelCount: 0,
      faceApertureRequestedMode: 'sdf',
      faceApertureMode: 'sdf',
      faceApertureMethod: 'sdf-shared-positive-faces-rgba8',
      faceApertureFallbackApplied: false,
      faceApertureFallbackReason: null,
      faceApertureSupersample: 1,
      faceApertureCandidateTests: 0,
      faceApertureVoxelCount: this.collisionVoxelCount,
      faceApertureSymmetryMismatchCount: 0,
      geometricCellVolumeMethod: 'sdf-interface-linear-v1',
      geometricCellVolumeReliable: false,
      geometricCellVolumeTriangleCellTests: 0,
      geometricCellVolumePartialCellCount: 0,
      geometricCellVolumeInconsistentCellCount: 0,
      geometricCellVolumeClampedCellCount: 0,
      geometricCellVolumeMeanAxisSpread: 0,
      geometricCellVolumeMaximumAxisSpread: 0,
      geometricCellVolumeRelativeError: null,
      geometricCellVolumeOrientationFlipped: false,
      geometricFaceFractionMethod: 'sdf-face-center-v1',
      geometricFacePolygonBooleanMethod: 'none',
      geometricFaceBooleanSegmentPairTests: 0,
      geometricFaceCoplanarOverlapFaceCount: 0,
      geometricFaceCoplanarUnionAreaSaved: 0,
      geometricFaceContourCoplanarOverlapArea: 0,
      geometricFaceLegacyDifferenceFaceCount: 0,
      geometricFaceLegacyMaximumDifference: 0,
      geometricPackedConsistencyMethod: 'none',
      geometricPackedConsistencyReliable: false,
      geometricPackedFaceMaximumError: 0,
      geometricPackedFluidMaximumError: 0,
      geometricPackedPressureOracleExecuted: false,
      geometricPackedPressureOracleCellCount: 0,
      geometricPackedPressureOracleMaximumCells: 0,
      geometricPackedPressureResidualL2: 0,
      geometricPackedPressureResidualLInf: 0,
      geometricPackedNegativeBoundaryMismatchCount: 0,
      coarseFluidVolumeFractionMean: 1,
      faceSampleCount: 0,
      fullyOpenFaceCount: 0,
      partiallyOpenFaceCount: 0,
      fullyClosedFaceCount: 0,
      meanFaceOpenFraction: 1,
      minimumNonZeroFaceOpenFraction: 1,
      maximumPartialFaceOpenFraction: 0,
      smallFluidCellCount: 0,
      apertureMinimumFluidFraction: 0.1,
      warnings: [],
    };
    this.collisionBuildMilliseconds = 0;
    this.collisionExtractionMilliseconds = 0;
    this.collisionHashMilliseconds = 0;
    this.collisionCacheRestoreMilliseconds = 0;
    this.collisionVoxelizationMilliseconds = 0;
    this.collisionUploadMilliseconds = 0;
    this.collisionCacheHit = false;
    this.collisionCacheKey = '';
    this.collisionCacheStats = this.solidVoxelizer.getCacheStats();
    this.collisionSourceEmitterCount = 0;
    this.collisionSourcePrimitiveCount = 0;
    this.collisionDirtyReason = 'initialisation';
    this.collisionControlKey = '';
    this.collisionBuildKey = '';
    this.collisionExtractionAbortController = null;
    this.collisionMotionReference = null;
    this.collisionMotionPreviousPose = null;
    this.collisionMotionActive = false;
    this.collisionMotionMethod = 'static-solid-field-v1';
    this.collisionMotionFallbackReason = null;
    this.collisionMotionReferenceRevision = 0;
    this.collisionMotionLinearVelocity = new THREE.Vector3();
    this.collisionMotionAngularVelocity = new THREE.Vector3();
    this.collisionMotionLinearSpeed = 0;
    this.collisionMotionAngularSpeed = 0;
    this.collisionMotionLinearVelocityClamped = false;
    this.collisionMotionAngularVelocityClamped = false;
    this.collisionMotionCurrentMatrix = new THREE.Matrix4();
    this.collisionMotionCurrentInverse = new THREE.Matrix4();
    this.collisionMotionCurrentToReference = new THREE.Matrix4();
    this.collisionMotionReferenceToCurrent = new THREE.Matrix4();
    this.collisionMotionTemporaryPosition = new THREE.Vector3();
    this.collisionMotionTemporaryQuaternion = new THREE.Quaternion();
    this.collisionMotionTemporaryScale = new THREE.Vector3();
    this.collisionMotionTemporaryCenter = new THREE.Vector3();
    this.emitterTemporaryPosition = new THREE.Vector3();
    this.emitterTemporaryVelocity = new THREE.Vector3();
    this.emitterTemporaryBounds = new THREE.Box3();

    this.handleVisibility = () => {
      this.suspended = document.hidden;
      this.previousFrameTime = undefined;
      this.accumulator = 0;
      if (this.suspended) noteFrameIntervalGap('hidden');
      else resumeFrameIntervalRecording();
      if (this.latestMetrics && this.onMetrics) {
        this.latestMetrics = { ...this.latestMetrics, suspended: this.suspended };
        this.onMetrics(this.latestMetrics);
      }
    };
  }

  async initialize() {
    this.assertAlive();
    this.onStatus?.('Création du renderer WebGPU volumétrique…');

    this.renderer = this.sharedContext?.renderer ?? new THREE.WebGPURenderer({
      canvas: this.canvas,
      device: this.device,
      antialias: false,
      alpha: false,
      depth: true,
      stencil: false,
      trackTimestamp: this.capabilities.timestampQuery,
    });
    if (this.ownsRenderer) {
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = sanitizeToneMapper(this.controlsSnapshot.toneMapper) === 'agx'
      ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.controlsSnapshot.exposure;
    const shadowsEnabled = resolveVolumeShadowsEnabled(
      this.controlsSnapshot.volumeShadows,
      this.profile.shadowsEnabled,
    );
    this.renderer.shadowMap.enabled = shadowsEnabled;
    this.renderer.shadowMap.transmitted = shadowsEnabled;
    this.renderer.setClearColor(this.viewportBackgroundColor, 1);
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, this.profile.maxPixelRatio),
    );
    await measureVolumeInitialization(this.quality, 'renderer', () => this.renderer.init());
    }
    this.assertAlive();

    const rendererDevice = this.renderer.backend?.device;
    if (rendererDevice !== this.device) {
      throw new Error('Volume3D : Three.js et le backend actif n’utilisent pas le même GPUDevice.');
    }

    this.scene = new THREE.Scene();
    this.scene.name = 'Flame Lab owned effect root';
    this.scene.visible = this.ownsRenderer;
    this.renderScene = this.sharedContext?.scene ?? this.scene;
    if (this.sharedContext) this.sharedContext.scene.add(this.scene);
    this.scene.background = new THREE.Color(this.viewportBackgroundColor);
    const homeCamera = computeVolumeHomeCamera();
    this.camera = this.sharedContext?.camera ?? new THREE.PerspectiveCamera(
      homeCamera.fov,
      1,
      homeCamera.near,
      homeCamera.far,
    );
    // Ground-flame framing: side-on, low look-at at the plume foot (not the tip).
    if (this.ownsRenderer) this.camera.position.set(
      homeCamera.position[0],
      homeCamera.position[1],
      homeCamera.position[2],
    );

    if (this.sharedContext) {
      // No OrbitControls instance or DOM event owner on a borrowed camera.
      this.orbitControls = {
        target: this.sharedContext.cameraTarget ?? this.camera.getWorldDirection(new THREE.Vector3()).add(this.camera.position),
        enabled: false, update: () => false, dispose: () => {},
      };
    } else {
    this.orbitControls = new OrbitControls(this.camera, this.canvas);
    this.orbitControls.target.set(
      homeCamera.target[0],
      homeCamera.target[1],
      homeCamera.target[2],
    );
    this.orbitControls.maxDistance = DEFAULT_VOLUME_CAMERA.maxDistance;
    this.orbitControls.minDistance = DEFAULT_VOLUME_CAMERA.minDistance;
    // Forbid orbiting under the ground plane (breaks volume raymarch framing).
    this.orbitControls.maxPolarAngle = Math.PI * 0.492;
    this.orbitControls.minPolarAngle = 0.08;
    this.syncOrbitDampingToMotionPreference();
    this.orbitControls.update();
    this.cameraNavigator = new VolumeCameraNavigator();
    window.addEventListener('keydown', this.cameraNavigator.handleKeyDown);
    window.addEventListener('keyup', this.cameraNavigator.handleKeyUp);
    window.addEventListener('blur', this.cameraNavigator.blur);
    }

    measureVolumeInitializationSync(this.quality, 'compute-graph', () => {
      this.createUniforms();
      this.createSimulationResources();
      this.createEmitterGpuResources();
      this.createComputePasses();
    });

    this.onStatus?.('Initialisation des volumes et du curl-noise 3D…');
    await measureVolumeInitialization(this.quality, 'compute-warmup', async () => {
      await this.renderer.computeAsync(this.clearFlamePass);
      await this.renderer.computeAsync(this.clearPrimaryPass);
      this.assertAlive();
      await this.renderer.computeAsync(this.clearPressurePass);
      this.assertAlive();
      await this.renderer.computeAsync(this.clearEmissionPass);
      this.assertAlive();
      await this.renderer.computeAsync(this.computeCurlNoisePass);
      this.assertAlive();
    });

    measureVolumeInitializationSync(this.quality, 'render-graph', () => {
      this.createSceneObjects();
      this.createVolumeMaterial();
      this.createRenderPipeline();
    });
    if (this.ownsRenderer) {
    this.createInteractions();
    this.createResizeObserver();

    document.addEventListener('visibilitychange', this.handleVisibility);
    }
    this.applyControls(this.controlsSnapshot, true);
    const warmupMs = await this.prewarmRenderPipeline();
    this.onStatus?.(
      `Volume3D prêt · rendu préchauffé ${warmupMs.toFixed(0)} ms · migration de profil explicite`,
    );
  }

  async prewarmRenderPipeline() {
    this.assertAlive();
    this.onStatus?.('Préchauffage des pipelines de rendu Volume3D…');
    const startedAt = performance.now();
    await measureVolumeInitialization(this.quality, 'render-compile', () => this.renderer.compileAsync(this.renderScene ?? this.scene, this.camera));
    this.assertAlive();
    this.uRenderFrameIndex.value = (this.uRenderFrameIndex.value + 1) % 65_536;
    await measureVolumeInitialization(this.quality, 'render-submit', async () => {
      this.renderPipeline.render();
      await this.device.queue.onSubmittedWorkDone();
    });
    this.assertAlive();
    return performance.now() - startedAt;
  }

  setViewportBackgroundColor(color) {
    const next = /^#[0-9a-f]{6}$/i.test(color ?? '') ? color : '#151d25';
    this.viewportBackgroundColor = next;
    if (this.ownsRenderer) this.renderer?.setClearColor(next, 1);
    if (this.scene) {
      if (this.scene.background?.isColor) {
        this.scene.background.set(next);
      } else {
        this.scene.background = new THREE.Color(next);
      }
    }
  }

  /** Experimental routing only; no serialized change, readback or texture allocation. */
  setFlamePostEmissionFusion(enabled = false) {
    this.assertAlive();
    this.flamePostEmissionFusionEnabled = enabled === true;
    return this.flamePostEmissionFusionEnabled;
  }

  /** Experimental R4a routing; never serialized or enabled by default. */
  setFlameBoundsFusion(enabled = false) {
    this.assertAlive();
    this.flameBoundsFusionEnabled = enabled === true;
    return this.flameBoundsFusionEnabled;
  }

  /** Experimental, transient GPU lamps. Default renderer remains the rollback. */
  async setFlameSceneLightOptions(options = {}) {
    this.assertAlive();
    if (this.snapshotCaptureInProgress) throw new Error('Un export est déjà en cours.');
    return setSceneLightOptions(this, options);
  }

  getFlameSceneLightStatus() { return sceneLightCacheStatus(this); }
  getEmissionReconstructionStatus() { return emissionReconstructionStatus(this); }

  setFlameOptions(options) {
    this.assertAlive();
    const previousEnabled = this.flameOptions.enabled;
    const next = setTransientFlameOptions(this, options);
    if (next.enabled !== previousEnabled) {
      invalidateFlameOpticalField(this);
      // An explicit toggle starts a fresh transient lifetime epoch.
      if (this.clearFlamePass) this.renderer.compute(this.clearFlamePass);
    }
    return next;
  }

  setFlameRenderOptions(options) {
    this.assertAlive();
    this.lastPausedRenderTime = -Infinity;
    return setTransientFlameRenderOptions(this, options);
  }

  getFlameRenderState() {
    this.assertAlive();
    return { options: { ...this.flameRenderOptions }, fieldAvailable: this.flameFieldReady === true,
      active: this.uFlameOpticalActive.value === 1 };
  }

  setFlameDebugView(view: 'flame' | 'vorticity' | null = null) {
    this.assertAlive();
    if (view !== null && view !== 'flame' && view !== 'vorticity') throw new Error('Vue flamme inconnue.');
    this.flameDebugView = view;
    this.rebuildPostProcessing(true);
  }

  setFlameDiagnosticRanges({ flame = 1, vorticity = 20 } = {}) {
    this.assertAlive();
    this.uFlameViewRange.value = Number.isFinite(flame) ? Math.max(0.0001, flame) : 1;
    this.uVorticityViewRange.value = Number.isFinite(vorticity) ? Math.max(0.0001, vorticity) : 20;
  }

  createUniforms() {
    createFlameUniforms(this);
    createFlowForceUniforms(this);
    createSteamAppearanceUniforms(this);
    createDirectionalSourceUniforms(this);
    const controls = this.controlsSnapshot;
    this.uVolumeWorldSize = uniform(this.volumeWorldSize.clone());
    this.uVolumeCenter = uniform(this.volumeCenter.clone());
    this.uVolumeDiagonal = uniform(this.volumeDiagonal);
    this.uInverseCellSize = uniform(this.inverseCellSize.clone());
    this.uInverseCellSizeSquared = uniform(this.inverseCellSizeSquared.clone());
    this.uPressureDenominator = uniform(this.pressureDenominator);
    this.uDt = uniform(SIMULATION_STEP);
    this.uFloorFilmLift = uniform(0);
    this.uTime = uniform(0);
    this.uRenderFrameIndex = uniform(0);
    this.uTemporalJitter = uniform(0);
    this.uBuoyancy = uniform(controls.buoyancy);
    this.uWeight = uniform(controls.smokeWeight);
    this.uTurbulence = uniform(controls.turbulence);
    this.uTurbulenceDecay = uniform(controls.turbulenceDecay);
    this.uTurbFrequency = uniform(controls.turbulenceFrequency);
    this.uVorticityConfinement = uniform(
      THREE.MathUtils.clamp(controls.vorticityConfinement ?? 0, 0, 1),
    );
    this.uVelDamping = uniform(controls.velocityDamping);
    this.uCooling = uniform(1 / Math.max(0.1, controls.fireLifespan));
    this.uDissipation = uniform(
      controls.smokeLifespan >= 100 ? 0 : 1 / Math.max(0.1, controls.smokeLifespan),
    );
    this.uSurfaceJitter = uniform(controls.surfaceJitter);
    this.uSurfaceNormalOffset = uniform(controls.surfaceNormalOffset);
    this.uCollisionsEnabled = uniform(controls.collisionsEnabled ? 1 : 0);
    this.uCollisionSlip = uniform(THREE.MathUtils.clamp(controls.collisionSlip, 0, 1));
    const minimumCollisionCellSize = Math.min(
      this.volumeWorldSize.x / this.collisionGridX,
      this.volumeWorldSize.y / this.collisionGridY,
      this.volumeWorldSize.z / this.collisionGridZ,
    );
    this.uCollisionMinimumCellSize = uniform(minimumCollisionCellSize);
    this.uCollisionDistanceBandWorld = uniform(
      minimumCollisionCellSize * Math.max(1, controls.collisionDistanceBand),
    );
    this.uCollisionPushOut = uniform(THREE.MathUtils.clamp(controls.collisionPushOut, 0, 2));
    this.uCollisionMinimumFluidFraction = uniform(
      THREE.MathUtils.clamp(controls.collisionMinimumFluidFraction, 0.02, 0.5),
    );
    this.uCollisionSmallCellRedistributionEnabled = uniform(
      isOneRingSmallCellMode(controls.collisionSmallCellStabilization) ? 1 : 0,
    );
    this.uCollisionSmallCellOwnershipEnabled = uniform(0);
    this.uCollisionSmallCellRedistributionStrength = uniform(
      THREE.MathUtils.clamp(controls.collisionSmallCellRedistributionStrength, 0, 1),
    );
    this.uCollisionSmallCellMinimumOpenFace = uniform(
      THREE.MathUtils.clamp(controls.collisionSmallCellMinimumOpenFace, 0, 1),
    );
    this.uCollisionMotionEnabled = uniform(0);
    this.uCollisionCurrentToReference = uniform(new THREE.Matrix4());
    this.uCollisionReferenceToCurrent = uniform(new THREE.Matrix4());
    this.uCollisionWallLinearVelocity = uniform(new THREE.Vector3());
    this.uCollisionWallAngularVelocity = uniform(new THREE.Vector3());
    this.uCollisionWallCenter = uniform(new THREE.Vector3());
    this.uCollisionWallCoupling = uniform(
      THREE.MathUtils.clamp(controls.collisionWallCoupling, 0, 1),
    );
    this.emitterWindSlots = Array.from({ length: MAX_VOLUME_EMITTERS }, () => ({
      centerRadius: uniform(new THREE.Vector4(0, 0, 0, 0)),
      velocityStrength: uniform(new THREE.Vector4(0, 0, 0, 0)),
      // xyz = density, temperature, surfaceEmissionRate — drives slot volumetric seed.
      emissionInject: uniform(new THREE.Vector3(0, 0, 0)),
      surfaceLocalSeed: uniform(0),
      activity: uniform(0),
      floorBurstEllipse:uniform(new THREE.Vector4(0,0,1,1)),
      floorBurstGain:uniform(1),
    }));

    this.uFireIntensity = uniform(controls.fireIntensity);
    const flameColor = sanitizeFlameColorControls(controls);
    this.uFlameDetail = uniform(sanitizeFlameDetail(controls.flameDetail));
    this.uEmissionGamma = uniform(flameColor.emissionGamma);
    this.uFlameBlueStrength = uniform(flameColor.flameBlueStrength);
    this.uFlameBlueColor = uniform(new THREE.Color(FLAME_BLUE_COLOR));
    this.uSootStrength = uniform(flameColor.sootStrength);
    this.uSootAbsorption = uniform(flameColor.sootStrength * FLAME_SOOT_ABSORPTION);
    this.uFireGlowSpread = uniform(controls.glowSpread);
    this.uVolumeEmissionGain = uniform(sanitizeVolumeEmissionGain(controls.volumeEmissionGain));
    this.uShadowAbsorption = uniform(controls.shadowAbsorption);
    this.uShadowAmbient = uniform(controls.shadowAmbient);
    this.uFireStartColor = uniform(new THREE.Color(controls.fireStartColor));
    this.uFireMidColor = uniform(new THREE.Color(controls.fireMidColor));
    this.uFireEndColor = uniform(new THREE.Color(controls.fireEndColor));
    this.uFireHue = uniform(THREE.MathUtils.degToRad(controls.fireHue));
    // Blackbody LUT blend: 0 = artistic ramp, 1 = Planck LUT. Uniform-driven so
    // switching fireColorMode never rebuilds the TSL material.
    this.uFireBlackbodyMix = uniform(controls.fireColorMode === 'blackbody' ? 1 : 0);
    this.uFireBlackbodyTemperature = uniform(controls.blackbodyTemperatureK ?? 1900);
    this.uAsymmetry = uniform(controls.asymmetry);
    this.uPowderStrength = uniform(controls.powderStrength);
    this.uMultiScattering = uniform(controls.multiScattering);
    this.uSaturation = uniform(controls.saturation);
    this.uToneContrast = uniform(toneLutContrast(controls.toneLut));
    this.uToneLift = uniform(toneLutLift(controls.toneLut));
    this.uKeyLightPosition = uniform(new THREE.Vector3(-4.5, 15.4, 9));
    this.uDenoiseStrength = uniform(controls.denoiseStrength);
    this.uSlicePosition = uniform(controls.slicePosition);
    this.uDiagnosticGain = uniform(controls.diagnosticGain);
    // Tighter volume silhouette when renderScale is higher (less soft mush).
    this.uVolumeEdgeSoftness = uniform(
      THREE.MathUtils.clamp(0.065 - (controls.renderScale ?? 0.58) * 0.04, 0.025, 0.055),
    );
    const emptySpace = emptySpaceThresholdsForHybrid('balanced', this.profile.cheapVolumeSampling);
    this.uEmptySpaceDensityDetail = uniform(emptySpace.densityDetail);
    this.uEmptySpaceDensityScatter = uniform(emptySpace.densityScatter);
    this.uEmptySpaceDensityEmissive = uniform(emptySpace.densityEmissive);
    this.uCoarseEmptyThreshold = uniform(
      coarseEmptyRejectThreshold(emptySpace.densityDetail),
    );
  }

  createStorage3D(name, options = {}) {
    const texture = new THREE.Storage3DTexture(this.gridX, this.gridY, this.gridZ);
    texture.name = name;
    const scalarR32 = options.format === 'r32float'
      || (options.format === undefined && options.scalar === true);
    if (scalarR32) {
      // r16float is not storage-capable in core WebGPU. r32float is.
      // Nearest: float32-filterable is not a required device feature, and
      // solver samples sit on texel centres so linear == nearest.
      texture.format = THREE.RedFormat;
      texture.type = THREE.FloatType;
      texture.minFilter = THREE.NearestFilter;
      texture.magFilter = THREE.NearestFilter;
    } else {
      texture.format = THREE.RGBAFormat;
      texture.type = THREE.HalfFloatType;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
    }
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.wrapR = THREE.ClampToEdgeWrapping;
    this.textures.push(texture);
    return texture;
  }

  createSimulationResources() {
    this.velocityA = this.createStorage3D('volume/velocity-a');
    this.velocityB = this.createStorage3D('volume/velocity-b');
    this.dyeA = this.createStorage3D('volume/dye-a');
    this.dyeB = this.createStorage3D('volume/dye-b');
    // T2.1 MacCormack scratch: fully rewritten by the correct pass before the
    // commit pass reads it, so it never needs clearing/seeding. Allocated once
    // (constructor invariant); +1 RGBA16F volume, see VOLUME_STORAGE_TEXTURE_COUNT.
    this.dyeMacCormack = this.createStorage3D('volume/dye-maccormack');
    // T3.1: pressure/divergence in r32float (2× less bandwidth than RGBA16F).
    // Rollback = VOLUME_SCALAR_STORAGE_FORMAT = 'rgba16float'.
    const scalarStorage = VOLUME_SCALAR_STORAGE_FORMAT === 'r32float'
      ? { format: 'r32float' }
      : {};
    this.divergence = this.createStorage3D('volume/divergence', scalarStorage);
    this.pressureA = this.createStorage3D('volume/pressure-a', scalarStorage);
    this.pressureB = this.createStorage3D('volume/pressure-b', scalarStorage);
    this.flameA = this.createStorage3D('volume/flame-a', { format: 'r32float' });
    this.flameB = this.createStorage3D('volume/flame-b', { format: 'r32float' });
    this.flameSource = this.createStorage3D('volume/flame-source', { format: 'r32float' });
    this.curlNoise = this.createStorage3D('volume/curl-noise');
    this.curlNoise.wrapS = THREE.RepeatWrapping;
    this.curlNoise.wrapT = THREE.RepeatWrapping;
    this.curlNoise.wrapR = THREE.RepeatWrapping;

    this.solidFieldData = createEmptySolidField([
      this.collisionGridX,
      this.collisionGridY,
      this.collisionGridZ,
    ]);
    this.solidField = new THREE.Data3DTexture(
      this.solidFieldData,
      this.collisionGridX,
      this.collisionGridY,
      this.collisionGridZ,
    );
    this.solidField.name = 'volume/solid-field-rgba8';
    this.solidField.format = THREE.RGBAFormat;
    this.solidField.type = THREE.UnsignedByteType;
    this.solidField.minFilter = THREE.NearestFilter;
    this.solidField.magFilter = THREE.NearestFilter;
    this.solidField.wrapS = THREE.ClampToEdgeWrapping;
    this.solidField.wrapT = THREE.ClampToEdgeWrapping;
    this.solidField.wrapR = THREE.ClampToEdgeWrapping;
    this.solidField.unpackAlignment = 1;
    this.solidField.generateMipmaps = false;
    this.solidField.needsUpdate = true;
    this.textures.push(this.solidField);

    this.solidGeometryData = createEmptySolidGeometryField([
      this.collisionGridX,
      this.collisionGridY,
      this.collisionGridZ,
    ]);
    this.solidGeometryField = new THREE.Data3DTexture(
      this.solidGeometryData,
      this.collisionGridX,
      this.collisionGridY,
      this.collisionGridZ,
    );
    this.solidGeometryField.name = 'volume/solid-geometry-rgba8';
    this.solidGeometryField.format = THREE.RGBAFormat;
    this.solidGeometryField.type = THREE.UnsignedByteType;
    this.solidGeometryField.minFilter = THREE.LinearFilter;
    this.solidGeometryField.magFilter = THREE.LinearFilter;
    this.solidGeometryField.wrapS = THREE.ClampToEdgeWrapping;
    this.solidGeometryField.wrapT = THREE.ClampToEdgeWrapping;
    this.solidGeometryField.wrapR = THREE.ClampToEdgeWrapping;
    this.solidGeometryField.unpackAlignment = 1;
    this.solidGeometryField.generateMipmaps = false;
    this.solidGeometryField.needsUpdate = true;
    this.textures.push(this.solidGeometryField);

    this.solidApertureData = createEmptySharedFaceApertureField([
      this.collisionGridX,
      this.collisionGridY,
      this.collisionGridZ,
    ]);
    this.solidApertureField = new THREE.Data3DTexture(
      this.solidApertureData,
      this.collisionGridX,
      this.collisionGridY,
      this.collisionGridZ,
    );
    this.solidApertureField.name = 'volume/solid-apertures-rgba8';
    this.solidApertureField.format = THREE.RGBAFormat;
    this.solidApertureField.type = THREE.UnsignedByteType;
    this.solidApertureField.minFilter = THREE.LinearFilter;
    this.solidApertureField.magFilter = THREE.LinearFilter;
    this.solidApertureField.wrapS = THREE.ClampToEdgeWrapping;
    this.solidApertureField.wrapT = THREE.ClampToEdgeWrapping;
    this.solidApertureField.wrapR = THREE.ClampToEdgeWrapping;
    this.solidApertureField.unpackAlignment = 1;
    this.solidApertureField.generateMipmaps = false;
    this.solidApertureField.needsUpdate = true;
    this.textures.push(this.solidApertureField);

    // The occupancy field is filtered as RGBA8 UNORM so the alpha channel can
    // expose a smooth sub-voxel solid fraction to the solver.
    this.solidField.minFilter = THREE.LinearFilter;
    this.solidField.magFilter = THREE.LinearFilter;

    this.dyeReadNode = texture3D(this.dyeA);
    this.dyeAdvectedNode = texture3D(this.dyeB);
    this.dyeWriteNode = storageTexture(this.dyeB).toWriteOnly();
    this.dyeResolvedWriteNode = storageTexture(this.dyeA).toWriteOnly();
    this.dyeMacCormackNode = texture3D(this.dyeMacCormack);
    this.curlNoiseNode = texture3D(this.curlNoise);
    this.solidFieldNode = texture3D(this.solidField);
    this.solidGeometryFieldNode = texture3D(this.solidGeometryField);
    this.solidApertureFieldNode = texture3D(this.solidApertureField);

    // Coarse max-density occupancy for raymarch empty-space early reject.
    const coarse = coarseDensityDimensions(this.gridX, this.gridY, this.gridZ);
    this.coarseDensityGrid = coarse;
    this.coarseDensityX = coarse.coarse[0];
    this.coarseDensityY = coarse.coarse[1];
    this.coarseDensityZ = coarse.coarse[2];
    this.coarseDensityBlock = coarse.block;
    this.coarseDensity = new THREE.Storage3DTexture(
      this.coarseDensityX,
      this.coarseDensityY,
      this.coarseDensityZ,
    );
    this.coarseDensity.name = 'volume/coarse-density-max';
    this.coarseDensity.format = THREE.RGBAFormat;
    this.coarseDensity.type = THREE.HalfFloatType;
    this.coarseDensity.minFilter = THREE.LinearFilter;
    this.coarseDensity.magFilter = THREE.LinearFilter;
    this.coarseDensity.wrapS = THREE.ClampToEdgeWrapping;
    this.coarseDensity.wrapT = THREE.ClampToEdgeWrapping;
    this.coarseDensity.wrapR = THREE.ClampToEdgeWrapping;
    this.textures.push(this.coarseDensity);
    this.coarseDensityNode = texture3D(this.coarseDensity);
  }

  createEmitterGpuResources() {
    this.surfacePositionAttribute = new THREE.StorageBufferAttribute(
      this.surfaceSampleCapacity,
      4,
    );
    this.surfaceNormalAttribute = new THREE.StorageBufferAttribute(
      this.surfaceSampleCapacity,
      4,
    );
    this.surfacePositionStorage = storage(
      this.surfacePositionAttribute,
      'vec4',
      this.surfaceSampleCapacity,
    ).toReadOnly();
    this.surfaceNormalStorage = storage(
      this.surfaceNormalAttribute,
      'vec4',
      this.surfaceSampleCapacity,
    ).toReadOnly();

    const emissionCell = struct({
      density: { type: 'uint', atomic: true },
      temperature: { type: 'uint', atomic: true },
    });
    this.emissionAccumulator = instancedArray(this.cellCount, emissionCell);

    // Fixed-capacity inverted ownership CSR (rebuild on collision revision only).
    this.ownershipCsrMembershipCapacity = Math.min(
      this.cellCount * OWNERSHIP_CSR_MEMBERSHIP_MULTIPLIER,
      OWNERSHIP_CSR_MEMBERSHIP_HARD_CAP,
    );
    this.ownershipCsrOffsetsAttribute = new THREE.StorageBufferAttribute(
      this.cellCount + 1,
      1,
      Int32Array,
    );
    this.ownershipCsrSourcesAttribute = new THREE.StorageBufferAttribute(
      this.ownershipCsrMembershipCapacity,
      1,
      Int32Array,
    );
    this.ownershipCsrWeightsAttribute = new THREE.StorageBufferAttribute(
      this.ownershipCsrMembershipCapacity,
      1,
      Float32Array,
    );
    this.ownershipCsrResolvedMaskAttribute = new THREE.StorageBufferAttribute(
      this.cellCount,
      1,
      Int32Array,
    );
    this.ownershipCsrOffsetsStorage = storage(
      this.ownershipCsrOffsetsAttribute,
      'int',
      this.cellCount + 1,
    ).toReadOnly();
    this.ownershipCsrSourcesStorage = storage(
      this.ownershipCsrSourcesAttribute,
      'int',
      this.ownershipCsrMembershipCapacity,
    ).toReadOnly();
    this.ownershipCsrWeightsStorage = storage(
      this.ownershipCsrWeightsAttribute,
      'float',
      this.ownershipCsrMembershipCapacity,
    ).toReadOnly();
    this.ownershipCsrResolvedMaskStorage = storage(
      this.ownershipCsrResolvedMaskAttribute,
      'int',
      this.cellCount,
    ).toReadOnly();
    this.ownershipCsrGpu = null;
    this.ownershipCsrCollisionRevision = -1;
    this.ownershipCsrStatus = 'empty';
    this.clearOwnershipCsrGpuBuffers({ deactivate: true });
  }

  clearOwnershipCsrGpuBuffers({ deactivate = true } = {}) {
    if (!this.ownershipCsrOffsetsAttribute) return;
    this.ownershipCsrOffsetsAttribute.array.fill(0);
    this.ownershipCsrSourcesAttribute.array.fill(0);
    this.ownershipCsrWeightsAttribute.array.fill(0);
    this.ownershipCsrResolvedMaskAttribute.array.fill(0);
    this.ownershipCsrOffsetsAttribute.needsUpdate = true;
    this.ownershipCsrSourcesAttribute.needsUpdate = true;
    this.ownershipCsrWeightsAttribute.needsUpdate = true;
    this.ownershipCsrResolvedMaskAttribute.needsUpdate = true;
    this.ownershipCsrGpu = null;
    this.ownershipCsrCollisionRevision = -1;
    this.ownershipCsrStatus = 'empty';
    if (deactivate && this.uCollisionSmallCellOwnershipEnabled) {
      this.uCollisionSmallCellOwnershipEnabled.value = 0;
    }
  }

  /**
   * Rebuild inverted gather CSR for opt-in ownership finalize. Collision-revision
   * only — never per frame. Falls back to clamp (uniform 0) on failure/over-budget
   * total rejection; truncated plans remain active with unresolved keep-source.
   * @param forceRebuild rebuild even if revision matches
   * @param forDiagnostic allow rebuild while the control mode is not ownership
   *        (diagnostic forces the path, then restores uniforms)
   */
  rebuildOwnershipCsrGpuBuffers({ force = false, forDiagnostic = false } = {}) {
    if (this.disposed || !this.ownershipCsrOffsetsAttribute) return null;
    const mode = this.controlsSnapshot?.collisionSmallCellStabilization;
    const ownershipRequested = isOwnershipSmallCellMode(mode) || forDiagnostic;
    if (!ownershipRequested) {
      this.clearOwnershipCsrGpuBuffers({ deactivate: true });
      return null;
    }
    if (
      !this.controlsSnapshot?.collisionsEnabled
      || this.collisionStatus !== 'ready'
      || !this.solidApertureData
    ) {
      this.clearOwnershipCsrGpuBuffers({ deactivate: true });
      this.ownershipCsrStatus = 'fallback-clamp';
      return null;
    }
    if (
      !force
      && this.ownershipCsrCollisionRevision === this.collisionRevision
      && this.ownershipCsrGpu
      && this.uCollisionSmallCellOwnershipEnabled?.value > 0.5
    ) {
      return this.ownershipCsrGpu;
    }

    try {
      const collisionDimensions = [
        this.collisionGridX,
        this.collisionGridY,
        this.collisionGridZ,
      ];
      const simulationDimensions = [this.gridX, this.gridY, this.gridZ];
      const geometry = buildRuntimeApertureGeometry(
        this.solidApertureData,
        collisionDimensions,
        simulationDimensions,
      );
      const packed = packRuntimeGeometryToSharedFaceRgba8(geometry);
      const plan = buildSmallCellNeighborhoodPlan(packed, simulationDimensions, {
        minimumFluidFraction: this.controlsSnapshot.collisionMinimumFluidFraction,
        minimumFaceAperture: this.controlsSnapshot.collisionSmallCellMinimumOpenFace,
        redistributionStrength:
          this.controlsSnapshot.collisionSmallCellRedistributionStrength,
      });
      const csr = exportInvertedOwnershipGatherCsr(plan, {
        maximumMemberships: this.ownershipCsrMembershipCapacity,
        collisionRevisionHint: this.collisionRevision,
      });
      if (csr.membershipCount > this.ownershipCsrMembershipCapacity) {
        // Should not happen when maximumMemberships is set; defend clamp fallback.
        this.clearOwnershipCsrGpuBuffers({ deactivate: true });
        this.ownershipCsrStatus = 'fallback-clamp';
        this.onStatus?.(
          'Ownership CSR · budget GPU dépassé · fallback clamp.',
        );
        return null;
      }

      this.ownershipCsrOffsetsAttribute.array.set(csr.offsets);
      this.ownershipCsrSourcesAttribute.array.fill(0);
      this.ownershipCsrWeightsAttribute.array.fill(0);
      this.ownershipCsrSourcesAttribute.array.set(csr.sources);
      // CPU plan keeps f64 weights; GPU storage is f32.
      const weightArray = this.ownershipCsrWeightsAttribute.array;
      for (let slot = 0; slot < csr.membershipCount; slot += 1) {
        weightArray[slot] = csr.weights[slot];
      }
      const maskArray = this.ownershipCsrResolvedMaskAttribute.array;
      for (let index = 0; index < this.cellCount; index += 1) {
        maskArray[index] = csr.resolvedSmallMask[index];
      }
      this.ownershipCsrOffsetsAttribute.needsUpdate = true;
      this.ownershipCsrSourcesAttribute.needsUpdate = true;
      this.ownershipCsrWeightsAttribute.needsUpdate = true;
      this.ownershipCsrResolvedMaskAttribute.needsUpdate = true;

      this.ownershipCsrGpu = csr;
      this.ownershipCsrCollisionRevision = this.collisionRevision;
      this.ownershipCsrStatus = csr.truncated ? 'active-truncated' : 'active';
      this.uCollisionSmallCellOwnershipEnabled.value = 1;
      if (csr.truncated) {
        this.onStatus?.(
          `Ownership CSR · actif (tronqué) · ${csr.resolvedSmallCellCount} petites résolues · `
          + `${csr.membershipCount} slots.`,
        );
      }
      return csr;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.clearOwnershipCsrGpuBuffers({ deactivate: true });
      this.ownershipCsrStatus = 'fallback-clamp';
      this.onStatus?.(`Ownership CSR · échec rebuild · clamp : ${message}`);
      return null;
    }
  }

  syncSmallCellStabilizationUniforms() {
    const mode = this.controlsSnapshot?.collisionSmallCellStabilization;
    this.uCollisionSmallCellRedistributionEnabled.value = isOneRingSmallCellMode(mode) ? 1 : 0;
    if (isOwnershipSmallCellMode(mode)) {
      this.rebuildOwnershipCsrGpuBuffers({ force: false });
    } else {
      this.uCollisionSmallCellOwnershipEnabled.value = 0;
    }
  }

  getVoxelCoord(id) {
    const x = id.mod(this.gridX);
    const y = id.div(this.gridX).mod(this.gridY);
    const z = id.div(this.gridX * this.gridY);
    return uvec3(x, y, z);
  }

  coordToUVW(coord) {
    return vec3(coord).add(0.5).div(vec3(this.gridX, this.gridY, this.gridZ));
  }

  createComputePasses() {
    const texelX = this.texel.x;
    const texelY = this.texel.y;
    const texelZ = this.texel.z;
    const sampleAdvectedDye = (sampleUVW) => this.dyeAdvectedNode
      .sample(sampleUVW.clamp(0, 1))
      .level(0);
    const applyVisualFuelReaction = (density, temperature, age, fuel, uvw) => {
      const neighborTemperature = float(0).toVar();
      neighborTemperature.assign(max(
        neighborTemperature,
        sampleAdvectedDye(uvw.add(vec3(texelX, 0, 0))).g,
      ));
      neighborTemperature.assign(max(
        neighborTemperature,
        sampleAdvectedDye(uvw.sub(vec3(texelX, 0, 0))).g,
      ));
      neighborTemperature.assign(max(
        neighborTemperature,
        sampleAdvectedDye(uvw.add(vec3(0, texelY, 0))).g,
      ));
      neighborTemperature.assign(max(
        neighborTemperature,
        sampleAdvectedDye(uvw.sub(vec3(0, texelY, 0))).g,
      ));
      neighborTemperature.assign(max(
        neighborTemperature,
        sampleAdvectedDye(uvw.add(vec3(0, 0, texelZ))).g,
      ));
      neighborTemperature.assign(max(
        neighborTemperature,
        sampleAdvectedDye(uvw.sub(vec3(0, 0, texelZ))).g,
      ));
      const localHot = temperature.greaterThan(FUEL_IGNITION_TEMPERATURE);
      const neighborHot = neighborTemperature.greaterThan(FUEL_SPREAD_TEMPERATURE)
        .and(fuel.greaterThan(FUEL_SPREAD_MINIMUM));
      const heatScale = float(0.28).add(temperature.div(6).clamp(0, 1).mul(0.72));
      const reacted = min(
        fuel,
        float(FUEL_BURN_RATE).mul(this.uDt).mul(heatScale),
      ).toVar();
      If(fuel.lessThan(FUEL_REACTION_MINIMUM), () => reacted.assign(0));
      If(localHot.not().and(neighborHot.not()), () => reacted.assign(0));
      fuel.assign(max(fuel.sub(reacted), 0).clamp(0, FUEL_MAX));
      temperature.assign(temperature.add(reacted.mul(FUEL_HEAT_RELEASE)).clamp(0, 12));
      density.assign(density.add(reacted.mul(FUEL_SOOT_YIELD)).max(0));
      If(reacted.greaterThan(0), () => {
        age.assign(mix(
          age,
          float(0),
          reacted.div(max(density, 0.001)).clamp(0, 1),
        ));
      });
    };
    const uvwToWorld = (uvw) => uvw.sub(0.5).mul(this.uVolumeWorldSize)
      .add(this.uVolumeCenter);
    const worldToUVW = (world) => world.sub(this.uVolumeCenter)
      .div(this.uVolumeWorldSize).add(0.5);
    const mapCurrentUVWToReference = (uvw) => {
      const currentWorld = uvwToWorld(uvw);
      const referenceWorld = this.uCollisionCurrentToReference
        .mul(vec4(currentWorld, 1)).xyz;
      return worldToUVW(referenceWorld);
    };
    const selectCollisionUVW = (uvw) => mix(
      uvw,
      mapCurrentUVWToReference(uvw),
      this.uCollisionMotionEnabled,
    );
    const isInsideCollisionDomain = (uvw) => uvw.x.greaterThanEqual(0)
      .and(uvw.x.lessThanEqual(1))
      .and(uvw.y.greaterThanEqual(0))
      .and(uvw.y.lessThanEqual(1))
      .and(uvw.z.greaterThanEqual(0))
      .and(uvw.z.lessThanEqual(1));
    const sampleSolid = (uvw) => {
      const collisionUVW = selectCollisionUVW(uvw);
      const value = vec4(0).toVar();
      If(isInsideCollisionDomain(collisionUVW), () => {
        value.assign(this.solidFieldNode.sample(collisionUVW).level(0));
      });
      return value;
    };
    const sampleSolidGeometry = (uvw) => {
      const collisionUVW = selectCollisionUVW(uvw);
      const value = vec4(0).toVar();
      If(isInsideCollisionDomain(collisionUVW), () => {
        const referenceGeometry = this.solidGeometryFieldNode
          .sample(collisionUVW).level(0);
        const referenceNormal = referenceGeometry.rgb.mul(2).sub(1);
        const currentNormalRaw = this.uCollisionReferenceToCurrent
          .mul(vec4(referenceNormal, 0)).xyz;
        const currentNormal = currentNormalRaw.div(max(currentNormalRaw.length(), 0.0001));
        const encodedCurrentNormal = currentNormal.mul(0.5).add(0.5);
        value.assign(vec4(
          mix(referenceGeometry.rgb, encodedCurrentNormal, this.uCollisionMotionEnabled),
          referenceGeometry.a,
        ));
      });
      return value;
    };
    const sampleApertureCell = (uvw) => this.solidApertureFieldNode
      .sample(uvw.clamp(0, 1)).level(0);
    const wallVelocityAtWorld = (worldPosition) => {
      const rotationalVelocity = cross(
        this.uCollisionWallAngularVelocity,
        worldPosition.sub(this.uCollisionWallCenter),
      );
      return this.uCollisionWallLinearVelocity.add(rotationalVelocity)
        .mul(this.uCollisionMotionEnabled)
        .mul(this.uCollisionWallCoupling);
    };
    const wallVelocityAtUVW = (uvw) => wallVelocityAtWorld(uvwToWorld(uvw));
    const sampleSharedPositiveFace = (faceUVW, axis) => {
      const value = float(1).toVar();
      const axisCoordinate = axis === 0
        ? faceUVW.x
        : axis === 1
          ? faceUVW.y
          : faceUVW.z;
      const halfCollisionTexel = axis === 0
        ? vec3(0.5 / this.collisionGridX, 0, 0)
        : axis === 1
          ? vec3(0, 0.5 / this.collisionGridY, 0)
          : vec3(0, 0, 0.5 / this.collisionGridZ);
      If(axisCoordinate.greaterThan(0).and(axisCoordinate.lessThan(1)), () => {
        const sample = sampleApertureCell(faceUVW.sub(halfCollisionTexel));
        value.assign(axis === 0 ? sample.r : axis === 1 ? sample.g : sample.b);
      });
      return value;
    };
    const sampleCollisionStencil = (coord) => {
      const coordinate = vec3(coord);
      const simulationGrid = vec3(this.gridX, this.gridY, this.gridZ);
      const center = coordinate.add(0.5).div(simulationGrid);
      const rightFace = vec3(
        coordinate.x.add(1).div(this.gridX),
        center.y,
        center.z,
      );
      const leftFace = vec3(
        coordinate.x.div(this.gridX),
        center.y,
        center.z,
      );
      const upFace = vec3(
        center.x,
        coordinate.y.add(1).div(this.gridY),
        center.z,
      );
      const downFace = vec3(
        center.x,
        coordinate.y.div(this.gridY),
        center.z,
      );
      const frontFace = vec3(
        center.x,
        center.y,
        coordinate.z.add(1).div(this.gridZ),
      );
      const backFace = vec3(
        center.x,
        center.y,
        coordinate.z.div(this.gridZ),
      );
      const currentRaw = sampleApertureCell(center);
      const motion = this.uCollisionMotionEnabled;
      const staticRight = sampleSharedPositiveFace(rightFace, 0);
      const staticLeft = sampleSharedPositiveFace(leftFace, 0);
      const staticUp = sampleSharedPositiveFace(upFace, 1);
      const staticDown = sampleSharedPositiveFace(downFace, 1);
      const staticFront = sampleSharedPositiveFace(frontFace, 2);
      const staticBack = sampleSharedPositiveFace(backFace, 2);
      // A directional packed face field cannot be rigidly rotated on a fixed
      // Cartesian grid. Kinematic mode therefore reconstructs all six face
      // openings from the warped SDF solid fraction at the current face
      // centers. Static mode keeps the higher-fidelity packed constructor.
      const dynamicRight = float(1).sub(sampleSolid(rightFace).a).clamp(0, 1);
      const dynamicLeft = float(1).sub(sampleSolid(leftFace).a).clamp(0, 1);
      const dynamicUp = float(1).sub(sampleSolid(upFace).a).clamp(0, 1);
      const dynamicDown = float(1).sub(sampleSolid(downFace).a).clamp(0, 1);
      const dynamicFront = float(1).sub(sampleSolid(frontFace).a).clamp(0, 1);
      const dynamicBack = float(1).sub(sampleSolid(backFace).a).clamp(0, 1);
      const dynamicFluid = float(1).sub(sampleSolid(center).a).clamp(0, 1);
      const enabled = this.uCollisionsEnabled;
      return {
        right: mix(float(1), mix(staticRight, dynamicRight, motion), enabled),
        left: mix(float(1), mix(staticLeft, dynamicLeft, motion), enabled),
        up: mix(float(1), mix(staticUp, dynamicUp, motion), enabled),
        down: mix(float(1), mix(staticDown, dynamicDown, motion), enabled),
        front: mix(float(1), mix(staticFront, dynamicFront, motion), enabled),
        back: mix(float(1), mix(staticBack, dynamicBack, motion), enabled),
        fluid: mix(float(1), mix(currentRaw.a, dynamicFluid, motion), enabled),
      };
    };

    createFlamePasses(this, sampleSolid);
    createFlameExpansionPasses(this, coord => sampleCollisionStencil(coord).fluid);

    // Split clearing into two kernels so the backend never needs more than
    // four storage textures in one compute stage. This allows a cheap reset
    // without recreating the GPUDevice, renderer or 3D allocations.
    this.clearPrimaryPass = Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const zero = vec4(0);
      textureStore(this.velocityA, coord, zero).toWriteOnly();
      textureStore(this.velocityB, coord, zero).toWriteOnly();
      textureStore(this.dyeA, coord, zero).toWriteOnly();
      textureStore(this.dyeB, coord, zero).toWriteOnly();
    })().compute(this.cellCount).setName('volume/clear-primary');

    this.clearPressurePass = Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const zero = vec4(0);
      textureStore(this.divergence, coord, zero).toWriteOnly();
      textureStore(this.pressureA, coord, zero).toWriteOnly();
      textureStore(this.pressureB, coord, zero).toWriteOnly();
    })().compute(this.cellCount).setName('volume/clear-pressure');

    this.clearEmissionPass = Fn(() => {
      const cell = this.emissionAccumulator.element(instanceIndex);
      atomicStore(cell.get('density'), 0);
      atomicStore(cell.get('temperature'), 0);
    })().compute(this.cellCount).setName('volume/clear-emission-accumulator');

    this.computeCurlNoisePass = Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const uvw = this.coordToUVW(coord);
      const frequency = this.uTurbFrequency;
      const epsilon = float(0.1).div(frequency);
      const dx = vec3(epsilon, 0, 0);
      const dy = vec3(0, epsilon, 0);
      const dz = vec3(0, 0, epsilon);
      const p = uvw.mul(vec3(
        this.uVolumeWorldSize.x.div(this.uVolumeWorldSize.y),
        1,
        this.uVolumeWorldSize.z.div(this.uVolumeWorldSize.y),
      ));
      const px0 = snoiseVec3(p.sub(dx).mul(frequency));
      const px1 = snoiseVec3(p.add(dx).mul(frequency));
      const py0 = snoiseVec3(p.sub(dy).mul(frequency));
      const py1 = snoiseVec3(p.add(dy).mul(frequency));
      const pz0 = snoiseVec3(p.sub(dz).mul(frequency));
      const pz1 = snoiseVec3(p.add(dz).mul(frequency));
      const x = py1.z.sub(py0.z).sub(pz1.y).add(pz0.y);
      const y = pz1.x.sub(pz0.x).sub(px1.z).add(px0.z);
      const z = px1.y.sub(px0.y).sub(py1.x).add(py0.x);
      textureStore(this.curlNoise, coord, vec4(vec3(x, y, z).mul(5), 0)).toWriteOnly();
    })().compute(this.cellCount).setName('volume/compute-curl-noise');

    const velocityAdvection = (authoredForces = false, directional = false) => Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const uvw = this.coordToUVW(coord);
      const velocity = texture3D(this.velocityA, uvw, 0).xyz;
      const centerSolid = sampleSolid(uvw).a.mul(this.uCollisionsEnabled);
      const previousPosition = uvw.sub(velocity.div(this.uVolumeWorldSize).mul(this.uDt)).toVar();
      const previousSolidSample = sampleSolid(previousPosition);
      const previousGeometry = sampleSolidGeometry(previousPosition);
      const previousSignedDistance = previousSolidSample.b.mul(2).sub(1)
        .mul(this.uCollisionDistanceBandWorld);
      const previousNormalRaw = previousGeometry.rgb.mul(2).sub(1);
      const previousNormal = previousNormalRaw.div(max(previousNormalRaw.length(), 0.0001));
      const previousNormalValidity = previousGeometry.a.mul(this.uCollisionsEnabled);
      If(
        previousSignedDistance.lessThan(0).and(previousNormalValidity.greaterThan(0.01)),
        () => {
          const pushWorld = max(previousSignedDistance.negate(), 0)
            .add(this.uCollisionMinimumCellSize.mul(0.5))
            .mul(this.uCollisionPushOut);
          previousPosition.addAssign(
            previousNormal.mul(pushWorld).div(this.uVolumeWorldSize),
          );
        },
      );
      const correctedPreviousSolid = sampleSolid(previousPosition).a.mul(this.uCollisionsEnabled);
      If(correctedPreviousSolid.greaterThan(0.98), () => previousPosition.assign(uvw));
      const nextVelocity = texture3D(this.velocityA, previousPosition, 0).xyz.toVar();
      const dye = this.dyeReadNode.sample(uvw).level(0);
      const density = dye.r;
      const temperature = dye.g;
      const age = dye.b;

      const buoyancy = temperature.mul(this.uBuoyancy)
        .sub(density.mul(this.uWeight))
        .mul(this.uVolumeWorldSize.y);
      // CPU mirror: src/volume/jetBuoyancyHold.ts (horizontal-momentum-buoyancy-hold-v1).
      const horizontalSpeed = length(vec2(nextVelocity.x, nextVelocity.z));
      const buoyancyHold = float(1).sub(smoothstep(float(2), float(10), horizontalSpeed));
      nextVelocity.addAssign(vec3(0, buoyancy, 0).mul(this.uDt).mul(buoyancyHold));

      const thermalNoisePosition = uvw.add(
        vec3(0, age.negate().mul(0.6), age.mul(0.13)).div(this.uTurbFrequency),
      );
      const decay = age.mul(this.uTurbulenceDecay.negate()).exp();
      const thermalTurbulence = this.curlNoiseNode.sample(thermalNoisePosition)
        .level(0).xyz.mul(this.uTurbulence).mul(temperature).mul(decay);
      const ambientNoisePosition = uvw.mul(0.5).add(
        vec3(0, this.uTime.mul(0.25), this.uTime.mul(0.06)).div(this.uTurbFrequency),
      );
      const ambientTurbulence = this.curlNoiseNode.sample(ambientNoisePosition)
        .level(0).xyz.mul(this.uTurbulence.mul(0.2)).mul(density);
      nextVelocity.addAssign(
        thermalTurbulence.add(ambientTurbulence)
          .mul(this.uVolumeWorldSize.y)
          .mul(this.uDt),
      );
      nextVelocity.mulAssign(max(float(1).sub(this.uVelDamping.mul(this.uDt)), 0));

      const worldPosition = uvw.sub(0.5).mul(this.uVolumeWorldSize)
        .add(this.uVolumeCenter);
      for (const windSlot of this.emitterWindSlots) {
        const emitterCenter = windSlot.centerRadius.xyz;
        const emitterRadius = windSlot.centerRadius.w.max(0.001);
        const emitterActivity = windSlot.activity;
        const emitterDistance = worldPosition.distance(emitterCenter);
        If(
          emitterActivity.greaterThan(0.0001).and(emitterDistance.lessThan(emitterRadius)),
          () => {
            const falloff = smoothstep(
              0,
              1,
              float(1).sub(emitterDistance.div(emitterRadius)),
            ).mul(emitterActivity);
            const windNoisePosition = uvw.add(
              vec3(0, this.uTime.mul(0.5), 0).div(this.uTurbFrequency),
            );
            const windTurbulence = this.curlNoiseNode.sample(windNoisePosition)
              .level(0).xyz.mul(this.uTurbulence)
              .mul(windSlot.velocityStrength.xyz.length());
            const windVelocity = windSlot.velocityStrength.xyz
              .mul(windSlot.velocityStrength.w)
              .add(windTurbulence)
              .mul(this.uDt)
              .mul(falloff);
            nextVelocity.addAssign(windVelocity);
          },
        );
      }

      if (authoredForces) applyAuthoredFlowForceNode(this, worldPosition, nextVelocity);
      if (directional) applyDirectionalSourceVelocity(this, worldPosition, nextVelocity);
      const edge = min(uvw, vec3(1).sub(uvw));
      const historicalBoundary = smoothstep(0, 0.08, min(edge.x, min(edge.y, edge.z)));
      // hot-film-bounded-floor-sponge-v1: the shallow film source sat entirely
      // inside the historic floor sponge. Retain a bounded floor factor while
      // it emits, plus the side/top sponge. This is a VFX look, not a wall BC.
      // Rollback is uFloorFilmLift=0 (also the cold/disabled/idle value).
      const filmBoundary = smoothstep(0, 0.08, min(edge.x, min(float(1).sub(uvw.y), edge.z)))
        .mul(mix(float(FLOOR_FILM_BOUNDARY_MIN_RETENTION), float(1), smoothstep(0, 0.08, uvw.y)));
      const boundary = mix(historicalBoundary, filmBoundary, this.uFloorFilmLift);
      nextVelocity.mulAssign(boundary);
      const wallVelocity = wallVelocityAtWorld(worldPosition);
      nextVelocity.assign(mix(nextVelocity, wallVelocity, centerSolid.clamp(0, 1)));
      If(centerSolid.greaterThan(0.995), () => nextVelocity.assign(wallVelocity));
      textureStore(this.velocityB, coord, vec4(nextVelocity, 0)).toWriteOnly();
    })().compute(this.cellCount).setName(directional ? (authoredForces ? 'volume/advect-velocity-forces-directional' : 'volume/advect-velocity-directional') : (authoredForces ? 'volume/advect-velocity-forces' : 'volume/advect-velocity'));
    this.advectVelocityPass = velocityAdvection();
    this.advectVelocityForcePass = velocityAdvection(true);
    this.advectVelocityDirectionalPass = velocityAdvection(false,true);
    this.advectVelocityForceDirectionalPass = velocityAdvection(true,true);

    // T2.2 — Fedkiw vorticity confinement (experimental, opt-in via
    // controls.vorticityConfinement > 1e-4; rollback = 0, these passes are
    // simply not dispatched). After advection the live field is velocityB.
    // WebGPU forbids sampling and storage-writing the same texture, so the
    // fused curl+force pass writes velocityA (idle until project) and a
    // commit copies it back to velocityB for divergence. curlNoise stays
    // the static turbulence table — we do not overwrite it. CPU mirror:
    // src/volume/vorticityConfinement.ts (vorticity-confinement-fedkiw-v1).
    const sampleVelocityB = (sampleUVW) => texture3D(
      this.velocityB,
      sampleUVW.clamp(0, 1),
      0,
    ).xyz;
    const vorticityAt = (sampleUVW) => {
      const right = sampleVelocityB(sampleUVW.add(vec3(texelX, 0, 0)));
      const left = sampleVelocityB(sampleUVW.sub(vec3(texelX, 0, 0)));
      const up = sampleVelocityB(sampleUVW.add(vec3(0, texelY, 0)));
      const down = sampleVelocityB(sampleUVW.sub(vec3(0, texelY, 0)));
      const front = sampleVelocityB(sampleUVW.add(vec3(0, 0, texelZ)));
      const back = sampleVelocityB(sampleUVW.sub(vec3(0, 0, texelZ)));
      const inv2 = this.uInverseCellSize.mul(0.5);
      return vec3(
        up.z.sub(down.z).mul(inv2.y).sub(front.y.sub(back.y).mul(inv2.z)),
        front.x.sub(back.x).mul(inv2.z).sub(right.z.sub(left.z).mul(inv2.x)),
        right.y.sub(left.y).mul(inv2.x).sub(up.x.sub(down.x).mul(inv2.y)),
      );
    };

    this.vorticityConfinePass = Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const uvw = this.coordToUVW(coord);
      const omega = vorticityAt(uvw);
      const magRight = vorticityAt(uvw.add(vec3(texelX, 0, 0))).length();
      const magLeft = vorticityAt(uvw.sub(vec3(texelX, 0, 0))).length();
      const magUp = vorticityAt(uvw.add(vec3(0, texelY, 0))).length();
      const magDown = vorticityAt(uvw.sub(vec3(0, texelY, 0))).length();
      const magFront = vorticityAt(uvw.add(vec3(0, 0, texelZ))).length();
      const magBack = vorticityAt(uvw.sub(vec3(0, 0, texelZ))).length();
      const inv2 = this.uInverseCellSize.mul(0.5);
      const eta = vec3(
        magRight.sub(magLeft).mul(inv2.x),
        magUp.sub(magDown).mul(inv2.y),
        magFront.sub(magBack).mul(inv2.z),
      );
      const confinementNormal = eta.div(max(eta.length(), 1e-6));
      const cellSize = float(1).div(max(
        this.uInverseCellSize.x,
        max(this.uInverseCellSize.y, this.uInverseCellSize.z),
      ));
      const force = cross(confinementNormal, omega)
        .mul(this.uVorticityConfinement)
        .mul(cellSize);
      const nextVelocity = texture3D(this.velocityB, uvw, 0).xyz
        .add(force.mul(this.uDt))
        .toVar();
      const centerSolid = sampleSolid(uvw).a.mul(this.uCollisionsEnabled);
      const worldPosition = uvw.sub(0.5).mul(this.uVolumeWorldSize)
        .add(this.uVolumeCenter);
      const wallVelocity = wallVelocityAtWorld(worldPosition);
      nextVelocity.assign(mix(nextVelocity, wallVelocity, centerSolid.clamp(0, 1)));
      If(centerSolid.greaterThan(0.995), () => nextVelocity.assign(wallVelocity));
      textureStore(this.velocityA, coord, vec4(nextVelocity, 0)).toWriteOnly();
    })().compute(this.cellCount).setName('volume/vorticity-confine');

    this.vorticityCommitPass = Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const uvw = this.coordToUVW(coord);
      const confined = texture3D(this.velocityA, uvw, 0);
      textureStore(this.velocityB, coord, confined).toWriteOnly();
    })().compute(this.cellCount).setName('volume/vorticity-commit');

    // Manufactured *divergent* velocity for user-triggered pressure/RHS diagnostics.
    // Pure write only: Storage3DTexture + texture3D sample of the *same* target
    // fails WGSL compilation (missing sampler when the binding is write-only).
    // Spatially varying (uniform kick ⇒ ∇·u ≈ 0). divergenceRaw zeros solids.
    this.diagnosticVelocityImpulsePass = Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const uvw = this.coordToUVW(coord);
      const phase = uvw.x.mul(6.2831853).add(uvw.y.mul(4.0)).add(uvw.z.mul(2.5));
      const impulse = vec3(
        uvw.x.sub(0.5).mul(8.0).add(phase.sin().mul(3.0)),
        uvw.y.sub(0.35).mul(6.0).add(phase.cos().mul(2.0)),
        uvw.z.sub(0.5).mul(4.0),
      );
      textureStore(this.velocityB, coord, vec4(impulse, 0)).toWriteOnly();
    })().compute(this.cellCount).setName('volume/diagnostic-velocity-impulse');

    // Direct manufactured extensive-RHS into pressureB (after divergenceRaw).
    // Pure write — same storage-sample hazard as the impulse pass. Overwrites
    // the physical divergence so clamp/redistribute and Jacobi are exercised
    // even when the live field is quiet / near divergence-free.
    this.diagnosticRawRhsBoostPass = Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const uvw = this.coordToUVW(coord);
      const phase = uvw.x.mul(6.2831853).add(uvw.y.mul(3.5));
      const boost = uvw.x.sub(0.5).mul(2.5)
        .add(uvw.y.sub(0.4).mul(1.8))
        .add(phase.sin().mul(0.75));
      textureStore(this.pressureB, coord, vec4(boost, 0, 0, 0)).toWriteOnly();
    })().compute(this.cellCount).setName('volume/diagnostic-raw-rhs-boost');

    // Pass 1 stores the extensive pressure RHS (net face flux) in
    // pressureB. pressureA remains a warm start for Jacobi; pressureB is safe
    // scratch because the first Jacobi iteration overwrites it afterwards.
    this.divergenceRawPass = Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const uvw = this.coordToUVW(coord);
      const rightUVW = uvw.add(vec3(texelX, 0, 0));
      const leftUVW = uvw.sub(vec3(texelX, 0, 0));
      const upUVW = uvw.add(vec3(0, texelY, 0));
      const downUVW = uvw.sub(vec3(0, texelY, 0));
      const frontUVW = uvw.add(vec3(0, 0, texelZ));
      const backUVW = uvw.sub(vec3(0, 0, texelZ));
      const aperture = sampleCollisionStencil(coord);
      const centerVelocity = texture3D(this.velocityB, uvw, 0).xyz;
      const rightFaceUVW = uvw.add(vec3(texelX * 0.5, 0, 0));
      const leftFaceUVW = uvw.sub(vec3(texelX * 0.5, 0, 0));
      const upFaceUVW = uvw.add(vec3(0, texelY * 0.5, 0));
      const downFaceUVW = uvw.sub(vec3(0, texelY * 0.5, 0));
      const frontFaceUVW = uvw.add(vec3(0, 0, texelZ * 0.5));
      const backFaceUVW = uvw.sub(vec3(0, 0, texelZ * 0.5));
      const rightFluidFlux = centerVelocity.x.add(texture3D(this.velocityB, rightUVW, 0).x)
        .mul(0.5);
      const leftFluidFlux = centerVelocity.x.add(texture3D(this.velocityB, leftUVW, 0).x)
        .mul(0.5);
      const upFluidFlux = centerVelocity.y.add(texture3D(this.velocityB, upUVW, 0).y)
        .mul(0.5);
      const downFluidFlux = centerVelocity.y.add(texture3D(this.velocityB, downUVW, 0).y)
        .mul(0.5);
      const frontFluidFlux = centerVelocity.z.add(texture3D(this.velocityB, frontUVW, 0).z)
        .mul(0.5);
      const backFluidFlux = centerVelocity.z.add(texture3D(this.velocityB, backUVW, 0).z)
        .mul(0.5);
      const rightFlux = mix(wallVelocityAtUVW(rightFaceUVW).x, rightFluidFlux, aperture.right);
      const leftFlux = mix(wallVelocityAtUVW(leftFaceUVW).x, leftFluidFlux, aperture.left);
      const upFlux = mix(wallVelocityAtUVW(upFaceUVW).y, upFluidFlux, aperture.up);
      const downFlux = mix(wallVelocityAtUVW(downFaceUVW).y, downFluidFlux, aperture.down);
      const frontFlux = mix(wallVelocityAtUVW(frontFaceUVW).z, frontFluidFlux, aperture.front);
      const backFlux = mix(wallVelocityAtUVW(backFaceUVW).z, backFluidFlux, aperture.back);
      const extensiveRhs = rightFlux.sub(leftFlux).mul(this.uInverseCellSize.x)
        .add(upFlux.sub(downFlux).mul(this.uInverseCellSize.y))
        .add(frontFlux.sub(backFlux).mul(this.uInverseCellSize.z))
        .toVar();
      If(aperture.fluid.lessThanEqual(0.001), () => extensiveRhs.assign(0));
      textureStore(this.pressureB, coord, vec4(extensiveRhs, 0, 0, 0)).toWriteOnly();
    })().compute(this.cellCount).setName('volume/divergence-raw');

    const contributionFromSource = ({
      sourceCoord,
      sourceUVW,
      recipientFace,
      isSelf,
      exists = true,
      recipientFluid,
    }) => {
      const contribution = float(0).toVar();
      const evaluate = () => {
        const sourceRhs = texture3D(this.pressureB, sourceUVW.clamp(0, 1), 0).x;
        const sourceStencil = sampleCollisionStencil(sourceCoord);
        const sourceFluid = sourceStencil.fluid;
        if (isSelf) contribution.assign(sourceRhs);
        const isSmall = sourceFluid.greaterThan(0.001)
          .and(sourceFluid.lessThan(this.uCollisionMinimumFluidFraction))
          .and(this.uCollisionSmallCellRedistributionEnabled.greaterThan(0.5));
        If(isSmall, () => {
          const denominator = max(sourceFluid, float(1 / 255)).toVar();
          const addNeighbourWeight = (neighbourCoord, faceOpen, neighbourExists) => {
            If(
              neighbourExists.and(faceOpen.greaterThanEqual(this.uCollisionSmallCellMinimumOpenFace)),
              () => {
                const neighbourFluid = sampleCollisionStencil(neighbourCoord).fluid;
                If(neighbourFluid.greaterThan(0.001), () => {
                  denominator.addAssign(faceOpen.mul(neighbourFluid));
                });
              },
            );
          };
          addNeighbourWeight(sourceCoord.add(ivec3(1, 0, 0)), sourceStencil.right, sourceCoord.x.lessThan(this.gridX - 1));
          addNeighbourWeight(sourceCoord.sub(ivec3(1, 0, 0)), sourceStencil.left, sourceCoord.x.greaterThan(0));
          addNeighbourWeight(sourceCoord.add(ivec3(0, 1, 0)), sourceStencil.up, sourceCoord.y.lessThan(this.gridY - 1));
          addNeighbourWeight(sourceCoord.sub(ivec3(0, 1, 0)), sourceStencil.down, sourceCoord.y.greaterThan(0));
          addNeighbourWeight(sourceCoord.add(ivec3(0, 0, 1)), sourceStencil.front, sourceCoord.z.lessThan(this.gridZ - 1));
          addNeighbourWeight(sourceCoord.sub(ivec3(0, 0, 1)), sourceStencil.back, sourceCoord.z.greaterThan(0));

          const recipientWeight = float(0).toVar();
          if (isSelf) {
            recipientWeight.assign(max(sourceFluid, float(1 / 255)));
          } else {
            const faceOpen = recipientFace === 'right'
              ? sourceStencil.right
              : recipientFace === 'left'
                ? sourceStencil.left
                : recipientFace === 'up'
                  ? sourceStencil.up
                  : recipientFace === 'down'
                    ? sourceStencil.down
                    : recipientFace === 'front'
                      ? sourceStencil.front
                      : sourceStencil.back;
            If(
              faceOpen.greaterThanEqual(this.uCollisionSmallCellMinimumOpenFace)
                .and(recipientFluid.greaterThan(0.001)),
              () => recipientWeight.assign(faceOpen.mul(recipientFluid)),
            );
          }
          contribution.assign(sourceRhs.mul(recipientWeight).div(max(denominator, 0.000001)));
        });
      };
      if (exists === true) evaluate();
      else If(exists, evaluate);
      return contribution;
    };

    // Pass 2: clamp (default), one-ring gather (opt-in), or ownership CSR gather
    // (opt-in, inverted recipient CSR rebuilt on collision revision only).
    // Source weights sum to one → extensive RHS conserved in ideal arithmetic.
    this.divergenceFinalizePass = Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const signedCoord = ivec3(coord);
      const uvw = this.coordToUVW(coord);
      const rightUVW = uvw.add(vec3(texelX, 0, 0));
      const leftUVW = uvw.sub(vec3(texelX, 0, 0));
      const upUVW = uvw.add(vec3(0, texelY, 0));
      const downUVW = uvw.sub(vec3(0, texelY, 0));
      const frontUVW = uvw.add(vec3(0, 0, texelZ));
      const backUVW = uvw.sub(vec3(0, 0, texelZ));
      const aperture = sampleCollisionStencil(coord);
      const centerFluid = aperture.fluid;
      const sourceRhs = texture3D(this.pressureB, uvw, 0).x;
      const redistributedRhs = sourceRhs.toVar();
      If(this.uCollisionSmallCellOwnershipEnabled.greaterThan(0.5), () => {
        // Inverted ownership CSR gather (prebuilt CPU plan, read-only storage).
        const linearIndex = int(coord.x)
          .add(int(coord.y).mul(int(this.gridX)))
          .add(int(coord.z).mul(int(this.gridX * this.gridY)));
        const isResolvedSmall = this.ownershipCsrResolvedMaskStorage
          .element(linearIndex)
          .greaterThan(0);
        const base = float(0).toVar();
        If(isResolvedSmall.not(), () => base.assign(sourceRhs));
        const begin = this.ownershipCsrOffsetsStorage.element(linearIndex);
        const end = this.ownershipCsrOffsetsStorage.element(linearIndex.add(1));
        const gathered = float(0).toVar();
        Loop({ start: begin, end, type: 'int', condition: '<' }, ({ i }) => {
          const sourceLinear = this.ownershipCsrSourcesStorage.element(i);
          const weight = this.ownershipCsrWeightsStorage.element(i);
          const sx = sourceLinear.mod(int(this.gridX));
          const sy = sourceLinear.div(int(this.gridX)).mod(int(this.gridY));
          const sz = sourceLinear.div(int(this.gridX * this.gridY));
          const sourceUVW = this.coordToUVW(uvec3(sx, sy, sz));
          const neighbourRhs = texture3D(this.pressureB, sourceUVW.clamp(0, 1), 0).x;
          gathered.addAssign(neighbourRhs.mul(weight));
        });
        redistributedRhs.assign(base.add(gathered));
      }).Else(() => {
        redistributedRhs.assign(contributionFromSource({
          sourceCoord: signedCoord,
          sourceUVW: uvw,
          recipientFace: 'self',
          isSelf: true,
          recipientFluid: centerFluid,
        }));
        redistributedRhs.addAssign(contributionFromSource({
          sourceCoord: signedCoord.add(ivec3(1, 0, 0)),
          sourceUVW: rightUVW,
          recipientFace: 'left',
          isSelf: false,
          exists: coord.x.lessThan(this.gridX - 1),
          recipientFluid: centerFluid,
        }));
        redistributedRhs.addAssign(contributionFromSource({
          sourceCoord: signedCoord.sub(ivec3(1, 0, 0)),
          sourceUVW: leftUVW,
          recipientFace: 'right',
          isSelf: false,
          exists: coord.x.greaterThan(0),
          recipientFluid: centerFluid,
        }));
        redistributedRhs.addAssign(contributionFromSource({
          sourceCoord: signedCoord.add(ivec3(0, 1, 0)),
          sourceUVW: upUVW,
          recipientFace: 'down',
          isSelf: false,
          exists: coord.y.lessThan(this.gridY - 1),
          recipientFluid: centerFluid,
        }));
        redistributedRhs.addAssign(contributionFromSource({
          sourceCoord: signedCoord.sub(ivec3(0, 1, 0)),
          sourceUVW: downUVW,
          recipientFace: 'up',
          isSelf: false,
          exists: coord.y.greaterThan(0),
          recipientFluid: centerFluid,
        }));
        redistributedRhs.addAssign(contributionFromSource({
          sourceCoord: signedCoord.add(ivec3(0, 0, 1)),
          sourceUVW: frontUVW,
          recipientFace: 'back',
          isSelf: false,
          exists: coord.z.lessThan(this.gridZ - 1),
          recipientFluid: centerFluid,
        }));
        redistributedRhs.addAssign(contributionFromSource({
          sourceCoord: signedCoord.sub(ivec3(0, 0, 1)),
          sourceUVW: backUVW,
          recipientFace: 'front',
          isSelf: false,
          exists: coord.z.greaterThan(0),
          recipientFluid: centerFluid,
        }));
      });
      const redistributionActive = max(
        this.uCollisionSmallCellOwnershipEnabled,
        this.uCollisionSmallCellRedistributionEnabled,
      );
      const blend = redistributionActive.mul(this.uCollisionSmallCellRedistributionStrength);
      const effectiveRhs = mix(sourceRhs, redistributedRhs, blend);
      const stabilizedFluid = max(centerFluid, this.uCollisionMinimumFluidFraction);
      const divergence = float(0).toVar();
      If(centerFluid.greaterThan(0.001), () => divergence.assign(effectiveRhs.div(stabilizedFluid)));
      textureStore(this.divergence, coord, vec4(divergence, 0, 0, 0)).toWriteOnly();
    })().compute(this.cellCount).setName('volume/divergence-finalize');

    const jacobi = (pressureRead, pressureWrite, name) => Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const uvw = this.coordToUVW(coord);
      const rightUVW = uvw.add(vec3(texelX, 0, 0));
      const leftUVW = uvw.sub(vec3(texelX, 0, 0));
      const upUVW = uvw.add(vec3(0, texelY, 0));
      const downUVW = uvw.sub(vec3(0, texelY, 0));
      const frontUVW = uvw.add(vec3(0, 0, texelZ));
      const backUVW = uvw.sub(vec3(0, 0, texelZ));
      const aperture = sampleCollisionStencil(coord);
      const apertureRight = aperture.right;
      const apertureLeft = aperture.left;
      const apertureUp = aperture.up;
      const apertureDown = aperture.down;
      const apertureFront = aperture.front;
      const apertureBack = aperture.back;
      const coefficientRight = apertureRight.mul(this.uInverseCellSizeSquared.x);
      const coefficientLeft = apertureLeft.mul(this.uInverseCellSizeSquared.x);
      const coefficientUp = apertureUp.mul(this.uInverseCellSizeSquared.y);
      const coefficientDown = apertureDown.mul(this.uInverseCellSizeSquared.y);
      const coefficientFront = apertureFront.mul(this.uInverseCellSizeSquared.z);
      const coefficientBack = apertureBack.mul(this.uInverseCellSizeSquared.z);
      const denominator = coefficientRight.add(coefficientLeft)
        .add(coefficientUp).add(coefficientDown)
        .add(coefficientFront).add(coefficientBack);
      const weightedNeighbors = texture3D(pressureRead, rightUVW, 0).x.mul(coefficientRight)
        .add(texture3D(pressureRead, leftUVW, 0).x.mul(coefficientLeft))
        .add(texture3D(pressureRead, upUVW, 0).x.mul(coefficientUp))
        .add(texture3D(pressureRead, downUVW, 0).x.mul(coefficientDown))
        .add(texture3D(pressureRead, frontUVW, 0).x.mul(coefficientFront))
        .add(texture3D(pressureRead, backUVW, 0).x.mul(coefficientBack));
      const centerFluid = aperture.fluid;
      const stabilizedFluid = max(centerFluid, this.uCollisionMinimumFluidFraction);
      const divergence = texture3D(this.divergence, uvw, 0).x;
      const pressure = float(0).toVar();
      If(
        denominator.greaterThan(0.000001).and(centerFluid.greaterThan(0.001)),
        () => pressure.assign(
          weightedNeighbors.sub(divergence.mul(stabilizedFluid)).div(denominator),
        ),
      );
      textureStore(pressureWrite, coord, vec4(pressure, 0, 0, 0)).toWriteOnly();
    })().compute(this.cellCount).setName(name);

    this.jacobiAB = jacobi(this.pressureA, this.pressureB, 'volume/jacobi-ab');
    this.jacobiBA = jacobi(this.pressureB, this.pressureA, 'volume/jacobi-ba');

    this.projectPass = Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const uvw = this.coordToUVW(coord);
      const rightUVW = uvw.add(vec3(texelX, 0, 0));
      const leftUVW = uvw.sub(vec3(texelX, 0, 0));
      const upUVW = uvw.add(vec3(0, texelY, 0));
      const downUVW = uvw.sub(vec3(0, texelY, 0));
      const frontUVW = uvw.add(vec3(0, 0, texelZ));
      const backUVW = uvw.sub(vec3(0, 0, texelZ));
      const aperture = sampleCollisionStencil(coord);
      const apertureRight = aperture.right;
      const apertureLeft = aperture.left;
      const apertureUp = aperture.up;
      const apertureDown = aperture.down;
      const apertureFront = aperture.front;
      const apertureBack = aperture.back;
      const centerPressure = texture3D(this.pressureA, uvw, 0).x;
      const rightDifference = texture3D(this.pressureA, rightUVW, 0).x
        .sub(centerPressure).mul(apertureRight);
      const leftDifference = centerPressure.sub(texture3D(this.pressureA, leftUVW, 0).x)
        .mul(apertureLeft);
      const upDifference = texture3D(this.pressureA, upUVW, 0).x
        .sub(centerPressure).mul(apertureUp);
      const downDifference = centerPressure.sub(texture3D(this.pressureA, downUVW, 0).x)
        .mul(apertureDown);
      const frontDifference = texture3D(this.pressureA, frontUVW, 0).x
        .sub(centerPressure).mul(apertureFront);
      const backDifference = centerPressure.sub(texture3D(this.pressureA, backUVW, 0).x)
        .mul(apertureBack);
      const gradient = vec3(
        rightDifference.add(leftDifference)
          .div(max(apertureRight.add(apertureLeft), 0.0001))
          .mul(this.uInverseCellSize.x),
        upDifference.add(downDifference)
          .div(max(apertureUp.add(apertureDown), 0.0001))
          .mul(this.uInverseCellSize.y),
        frontDifference.add(backDifference)
          .div(max(apertureFront.add(apertureBack), 0.0001))
          .mul(this.uInverseCellSize.z),
      );
      const velocity = texture3D(this.velocityB, uvw, 0).xyz.sub(gradient).toVar();
      const axisOpen = vec3(
        apertureRight.add(apertureLeft).mul(0.5),
        apertureUp.add(apertureDown).mul(0.5),
        apertureFront.add(apertureBack).mul(0.5),
      );
      const touchX = float(1).sub(min(apertureRight, apertureLeft));
      const touchY = float(1).sub(min(apertureUp, apertureDown));
      const touchZ = float(1).sub(min(apertureFront, apertureBack));
      const touching = max(touchX, max(touchY, touchZ));
      const centerFluid = aperture.fluid;
      const wallVelocity = wallVelocityAtUVW(uvw);
      // Contact weight used to be linear in (1-fluid), so a half-cut cell only
      // entered the wall frame at α=0.5: no-slip relative then restored only
      // 0.5·u_wall. Raise the frame weight quickly near solid so relative BC
      // is applied in the true moving frame (α→1 as soon as contact is meaningful).
      const contact = max(touching, float(1).sub(centerFluid)).clamp(0, 1);
      const wallFrameWeight = smoothstep(0.0, 0.2, contact)
        .mul(this.uCollisionMotionEnabled);
      const wallFrame = wallVelocity.mul(wallFrameWeight);
      const relativeVelocity = velocity.sub(wallFrame).toVar();
      const geometry = sampleSolidGeometry(uvw);
      const collisionNormalRaw = geometry.rgb.mul(2).sub(1);
      const collisionNormal = collisionNormalRaw.div(max(collisionNormalRaw.length(), 0.0001));
      const normalValidity = geometry.a.mul(this.uCollisionsEnabled);
      const inwardNormalSpeed = min(relativeVelocity.dot(collisionNormal), float(0));
      relativeVelocity.subAssign(
        collisionNormal.mul(inwardNormalSpeed).mul(normalValidity),
      );
      const hardTouchX = smoothstep(0.92, 0.995, touchX);
      const hardTouchY = smoothstep(0.92, 0.995, touchY);
      const hardTouchZ = smoothstep(0.92, 0.995, touchZ);
      const freeSlipVelocity = vec3(
        relativeVelocity.x.mul(float(1).sub(hardTouchX)),
        relativeVelocity.y.mul(float(1).sub(hardTouchY)),
        relativeVelocity.z.mul(float(1).sub(hardTouchZ)),
      );
      const noSlipBlend = touching.mul(float(1).sub(this.uCollisionSlip));
      relativeVelocity.assign(mix(freeSlipVelocity, vec3(0), noSlipBlend));
      relativeVelocity.mulAssign(axisOpen);
      relativeVelocity.mulAssign(centerFluid);
      velocity.assign(relativeVelocity.add(wallFrame));
      // Fully solid cells always inherit the full wall velocity (not a blended frame).
      If(
        centerFluid.lessThan(0.005).and(this.uCollisionMotionEnabled.greaterThan(0.5)),
        () => velocity.assign(wallVelocity),
      );
      If(
        centerFluid.lessThan(0.005).and(this.uCollisionMotionEnabled.lessThan(0.5)),
        () => velocity.assign(vec3(0)),
      );
      textureStore(this.velocityA, coord, vec4(velocity, 0)).toWriteOnly();
    })().compute(this.cellCount).setName('volume/project');

    const advectDye = (coord) => {
      const uvw = this.coordToUVW(coord);
      const centerSolid = sampleSolid(uvw).a.mul(this.uCollisionsEnabled);
      const velocity = texture3D(this.velocityA, uvw, 0).xyz;
      const previousPosition = uvw.sub(velocity.div(this.uVolumeWorldSize).mul(this.uDt)).toVar();
      const previousSolidSample = sampleSolid(previousPosition);
      const previousGeometry = sampleSolidGeometry(previousPosition);
      const previousSignedDistance = previousSolidSample.b.mul(2).sub(1)
        .mul(this.uCollisionDistanceBandWorld);
      const previousNormalRaw = previousGeometry.rgb.mul(2).sub(1);
      const previousNormal = previousNormalRaw.div(max(previousNormalRaw.length(), 0.0001));
      const previousNormalValidity = previousGeometry.a.mul(this.uCollisionsEnabled);
      If(
        previousSignedDistance.lessThan(0).and(previousNormalValidity.greaterThan(0.01)),
        () => {
          const pushWorld = max(previousSignedDistance.negate(), 0)
            .add(this.uCollisionMinimumCellSize.mul(0.5))
            .mul(this.uCollisionPushOut);
          previousPosition.addAssign(
            previousNormal.mul(pushWorld).div(this.uVolumeWorldSize),
          );
        },
      );
      const correctedPreviousSolid = sampleSolid(previousPosition).a.mul(this.uCollisionsEnabled);
      If(correctedPreviousSolid.greaterThan(0.98), () => previousPosition.assign(uvw));
      const dye = this.dyeReadNode.sample(previousPosition).level(0);
      const density = dye.r.mul(max(float(1).sub(this.uDissipation.mul(this.uDt)), 0)).toVar();
      const temperature = dye.g.mul(max(float(1).sub(this.uCooling.mul(this.uDt)), 0)).toVar();
      const gridDimensions = vec3(this.gridX, this.gridY, this.gridZ);
      const nearestUVW = floor(previousPosition.mul(gridDimensions)).add(0.5).div(gridDimensions);
      const age = this.dyeReadNode.sample(nearestUVW).level(0).b.add(this.uDt).toVar();
      const fuelVelocity = vec3(velocity.x, velocity.y.sub(1.6), velocity.z);
      const fuelPrevious = uvw.sub(fuelVelocity.div(this.uVolumeWorldSize).mul(this.uDt)).toVar();
      If(uvw.y.lessThan(0.12), () => {
        fuelPrevious.y.assign(mix(uvw.y, fuelPrevious.y, 0.06));
      });
      const fuel = this.dyeReadNode.sample(fuelPrevious.clamp(0, 1)).level(0).a
        .mul(max(float(1).sub(float(FUEL_DISSIPATION_PER_SECOND).mul(this.uDt)), 0))
        .clamp(0, FUEL_MAX)
        .toVar();
      temperature.assign(temperature.clamp(0, 12));
      If(density.lessThanEqual(0.01), () => age.assign(0));
      const fluidFraction = float(1).sub(centerSolid);
      density.mulAssign(fluidFraction);
      temperature.mulAssign(fluidFraction);
      age.mulAssign(fluidFraction);
      fuel.mulAssign(fluidFraction);
      If(centerSolid.greaterThan(0.995), () => {
        density.assign(0);
        temperature.assign(0);
        age.assign(0);
        fuel.assign(0);
      });
      textureStore(this.dyeWriteNode, coord, vec4(density, temperature, age, fuel)).toWriteOnly();
    };
    this.advectDyePass = Fn(() => advectDye(this.getVoxelCoord(instanceIndex)))()
      .compute(this.cellCount).setName('volume/advect-dye');
    this.advectDyeFlameBoundsPass = createFlameBoundsDyePass(this, advectDye);

    // T2.1 — MacCormack dye correction (experimental, opt-in via
    // controls.advectionScheme === 'maccormack'; rollback = semi-lagrangian,
    // these passes are simply not dispatched). Forward advection A→B stays the
    // semi-Lagrangian pass above. This pass re-advects the forward result
    // backward along the reversed velocity (phi2 = B sampled at uvw + v·dt),
    // forms the second-order correction phi1 + 0.5·(decayedSource − phi2) and
    // clamps it to the decayed source min/max over the 8 texels surrounding
    // the backtraced position (Selle et al. limiter — mandatory, otherwise
    // the correction oscillates). CPU mirror of the formula:
    // src/volume/maccormackAdvection.ts (maccormackCorrectedScalar).
    // Only density (r) and temperature (g) are corrected; age (b) is a
    // monotonic clock, not a conserved advected quantity, and keeps the
    // forward value. WebGPU forbids sampling and storage-writing the same
    // texture in one dispatch, so the correction lands in the dedicated
    // scratch and a second pass commits it back into dyeB for resolve.
    this.maccormackCorrectDyePass = Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const uvw = this.coordToUVW(coord);
      const velocity = texture3D(this.velocityA, uvw, 0).xyz;
      const displacement = velocity.div(this.uVolumeWorldSize).mul(this.uDt);
      const previousPosition = uvw.sub(displacement);
      const forward = this.dyeAdvectedNode.sample(uvw).level(0);
      const backward = this.dyeAdvectedNode
        .sample(uvw.add(displacement).clamp(0, 1)).level(0);
      // Same decay factors as the forward pass, so the correction compares
      // purely advective error (not the dissipation/cooling terms).
      const densityDecay = max(float(1).sub(this.uDissipation.mul(this.uDt)), 0);
      const temperatureDecay = max(float(1).sub(this.uCooling.mul(this.uDt)), 0);
      const source = this.dyeReadNode.sample(uvw).level(0);
      const density = forward.r
        .add(source.r.mul(densityDecay).sub(backward.r).mul(0.5)).toVar();
      const temperature = forward.g
        .add(source.g.mul(temperatureDecay).sub(backward.g).mul(0.5)).toVar();
      // Limiter bounds: decayed source at the 8 corners of the trilinear cell
      // containing the backtraced position (unrolled — 8 static samples).
      const gridDimensions = vec3(this.gridX, this.gridY, this.gridZ);
      const baseTexel = floor(previousPosition.mul(gridDimensions).sub(0.5));
      const minDensity = float(1e30).toVar();
      const maxDensity = float(-1e30).toVar();
      const minTemperature = float(1e30).toVar();
      const maxTemperature = float(-1e30).toVar();
      for (let cornerIndex = 0; cornerIndex < 8; cornerIndex += 1) {
        const offset = vec3(cornerIndex & 1, (cornerIndex >> 1) & 1, (cornerIndex >> 2) & 1);
        const cornerUVW = baseTexel.add(offset).add(0.5).div(gridDimensions).clamp(0, 1);
        const corner = this.dyeReadNode.sample(cornerUVW).level(0);
        const cornerDensity = corner.r.mul(densityDecay);
        const cornerTemperature = corner.g.mul(temperatureDecay);
        minDensity.assign(min(minDensity, cornerDensity));
        maxDensity.assign(max(maxDensity, cornerDensity));
        minTemperature.assign(min(minTemperature, cornerTemperature));
        maxTemperature.assign(max(maxTemperature, cornerTemperature));
      }
      density.assign(density.clamp(minDensity, maxDensity).max(0));
      temperature.assign(temperature.clamp(minTemperature, maxTemperature).clamp(0, 12));
      // Same solid masking as the forward pass: the correction must never
      // reintroduce dye into solid cells.
      const centerSolid = sampleSolid(uvw).a.mul(this.uCollisionsEnabled);
      const fluidFraction = float(1).sub(centerSolid);
      density.mulAssign(fluidFraction);
      temperature.mulAssign(fluidFraction);
      If(centerSolid.greaterThan(0.995), () => {
        density.assign(0);
        temperature.assign(0);
      });
      textureStore(
        this.dyeMacCormack,
        coord,
        vec4(density, temperature, forward.b, forward.a),
      ).toWriteOnly();
    })().compute(this.cellCount).setName('volume/maccormack-correct-dye');

    this.maccormackCommitDyePass = Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const uvw = this.coordToUVW(coord);
      const corrected = this.dyeMacCormackNode.sample(uvw).level(0);
      textureStore(this.dyeWriteNode, coord, corrected).toWriteOnly();
    })().compute(this.cellCount).setName('volume/maccormack-commit-dye');

    // Per-emitter compute passes are created lazily by createEmitterPass().

    // Max-pool dye.r/g into a coarse grid (exact emptiness test for empty-space skip).
    // Single Loop over block³ avoids nested TSL loop variable shadowing.
    const coarseBlock = this.coarseDensityBlock;
    const coarseBlockCubed = coarseBlock * coarseBlock * coarseBlock;
    const coarseX = this.coarseDensityX;
    const coarseY = this.coarseDensityY;
    const coarseCount = this.coarseDensityGrid.coarseCellCount;
    this.downsampleCoarseDensityPass = Fn(() => {
      const id = instanceIndex;
      const x = int(id.mod(coarseX));
      const y = int(id.div(coarseX).mod(coarseY));
      const z = int(id.div(coarseX * coarseY));
      const maxD = float(0).toVar();
      const maxT = float(0).toVar();
      const maxF = float(0).toVar();
      Loop({ start: 0, end: coarseBlockCubed, type: 'int', condition: '<' }, ({ i }) => {
        const ox = i.mod(int(coarseBlock));
        const oy = i.div(int(coarseBlock)).mod(int(coarseBlock));
        const oz = i.div(int(coarseBlock * coarseBlock));
        const fineX = x.mul(coarseBlock).add(ox);
        const fineY = y.mul(coarseBlock).add(oy);
        const fineZ = z.mul(coarseBlock).add(oz);
        If(
          fineX.lessThan(this.gridX)
            .and(fineY.lessThan(this.gridY))
            .and(fineZ.lessThan(this.gridZ)),
          () => {
            const fineUVW = vec3(fineX, fineY, fineZ).add(0.5)
              .div(vec3(this.gridX, this.gridY, this.gridZ));
            const sample = this.dyeReadNode.sample(fineUVW).level(0);
            maxD.assign(max(maxD, sample.r));
            maxT.assign(max(maxT, sample.g));
            maxF.assign(max(maxF, sample.a));
          },
        );
      });
      textureStore(
        this.coarseDensity,
        ivec3(x, y, z),
        vec4(maxD, maxT, maxF, 1),
      ).toWriteOnly();
    })().compute(coarseCount).setName('volume/downsample-coarse-density');

    const createResolvePass = (interactionStorage = null, interactionCount = null, filmTexture = null, directional = false) => Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const uvw = this.coordToUVW(coord);
      const cell = this.emissionAccumulator.element(instanceIndex);
      const densityAdded = float(atomicLoad(cell.get('density'))).div(EMISSION_FIXED_POINT);
      const temperatureAdded = float(atomicLoad(cell.get('temperature'))).div(EMISSION_FIXED_POINT);
      atomicStore(cell.get('density'), 0);
      atomicStore(cell.get('temperature'), 0);

      const worldPosition = uvw.sub(0.5).mul(this.uVolumeWorldSize).add(this.uVolumeCenter);
      const slotDensity = float(0).toVar();
      const slotTemperature = float(0).toVar();
      for (const windSlot of this.emitterWindSlots) {
        const emitterCenter = windSlot.centerRadius.xyz;
        const emitterRadius = windSlot.centerRadius.w.max(0.15);
        const emitterActivity = windSlot.activity;
        const halfHeight = emitterRadius.mul(1.35);
        const seedOrigin = emitterCenter.sub(vec3(0, halfHeight.mul(0.45), 0));
        const local = worldPosition.sub(seedOrigin);
        const falloff = legacySurfaceSeedFalloffNode(local, emitterRadius, halfHeight)
          .mul(emitterActivity).max(0).toVar();
        If(windSlot.surfaceLocalSeed.greaterThan(0.5), () => {
          falloff.assign(upwardDiscSeedFalloffNode(worldPosition.sub(emitterCenter),
            emitterRadius, this.uVolumeWorldSize.y.div(this.gridY)).mul(emitterActivity).max(0));
        });
        const inject = windSlot.emissionInject;
        const densityScale = inject.x.mul(0.32).max(0);
        const temperatureScale = inject.y.mul(1.55).max(0);
        const rateScale = inject.z.max(0.05);
        slotDensity.addAssign(
          falloff.mul(this.uDt).mul(densityScale).mul(rateScale),
        );
        slotTemperature.addAssign(
          falloff.mul(this.uDt).mul(temperatureScale).mul(rateScale),
        );
      }

      if (directional) applyDirectionalSourceEmission(this,worldPosition,slotDensity,slotTemperature);
      const interactionDensityAdded = float(0).toVar();
      const interactionDensityRemoved = float(0).toVar();
      const interactionTemperatureAdded = float(0).toVar();
      const interactionTemperatureRemoved = float(0).toVar();
      const interactionFuelAdded = float(0).toVar();
      const interactionFuelRemoved = float(0).toVar();
      const steamDensityAdded = float(0).toVar();
      const steamTemperatureAdded = float(0).toVar();
      if (interactionStorage && interactionCount) {
        for (let capsuleIndex = 0; capsuleIndex < MAX_INTERACTION_CAPSULES; capsuleIndex += 1) {
          If(interactionCount.greaterThan(capsuleIndex), () => {
            const positionRadius = interactionStorage.element(capsuleIndex * 3);
            const parameters = interactionStorage.element(capsuleIndex * 3 + 1);
            const jet = interactionStorage.element(capsuleIndex * 3 + 2);
            const radius = positionRadius.w.max(0.001);
            const kind = parameters.y;
            const toPoint = worldPosition.sub(positionRadius.xyz);
            const influence = float(1).sub(
              smoothstep(radius.mul(0.15), radius, toPoint.length()),
            ).toVar();
            If(kind.greaterThan(3.5).and(kind.lessThan(4.5)), () => {
              const streamLength = jet.w.max(radius.mul(2.4));
              const axisLen = max(jet.xyz.length(), 0.0001);
              const axis = jet.xyz.div(axisLen);
              const along = toPoint.dot(axis);
              const alongClamped = along.clamp(0, streamLength);
              const along01 = alongClamped.div(streamLength.max(0.001));
              const radial = toPoint.sub(axis.mul(alongClamped)).length();
              const barrel = float(0.08).add(along01.mul(0.16));
              const mushroom = smoothstep(float(0.62), float(1), along01).mul(1.45);
              const coneRadius = radius.mul(barrel.add(mushroom));
              const radialInfluence = float(1).sub(
                smoothstep(coneRadius.mul(0.06), coneRadius, radial),
              );
              const rootFade = smoothstep(radius.mul(-0.08), radius.mul(0.18), along);
              const tipFade = float(1).sub(
                smoothstep(streamLength.mul(0.88), streamLength.add(radius.mul(0.55)), along),
              );
              influence.assign(radialInfluence.mul(rootFade).mul(tipFade));
            });
            const dose = parameters.x.max(0).mul(this.uDt).mul(influence);
            If(kind.greaterThan(0.5).and(kind.lessThan(1.5)), () => {
              interactionDensityAdded.addAssign(dose.mul(0.45));
              interactionTemperatureAdded.addAssign(dose.mul(16));
            });
            If(kind.greaterThan(1.5).and(kind.lessThan(2.5)), () => {
              interactionDensityRemoved.addAssign(dose.mul(4));
              interactionTemperatureRemoved.addAssign(dose.mul(18));
              interactionFuelRemoved.addAssign(dose.mul(2.8));
            });
            If(kind.greaterThan(2.5).and(kind.lessThan(3.5)), () => {
              interactionDensityAdded.addAssign(dose.mul(0.35));
              interactionFuelAdded.addAssign(dose.mul(3.6));
            });
            If(kind.greaterThan(3.5).and(kind.lessThan(4.5)), () => {
              const streamLength = jet.w.max(radius.mul(2.4));
              const axisLen = max(jet.xyz.length(), 0.0001);
              const axis = jet.xyz.div(axisLen);
              const along01 = toPoint.dot(axis).clamp(0, streamLength).div(streamLength.max(0.001));
              const core = float(1).sub(smoothstep(float(0.62), float(0.95), along01));
              const plume = smoothstep(float(0.58), float(1), along01);
              interactionDensityAdded.addAssign(dose.mul(float(18).add(plume.mul(100))));
              interactionTemperatureAdded.addAssign(dose.mul(float(210).add(core.mul(90))));
              interactionFuelAdded.addAssign(dose.mul(float(24).add(float(1).sub(plume).mul(8))));
            });
            If(kind.greaterThan(4.5).and(kind.lessThan(5.5)), () => {
              // Prescribed cold neutral smoke; no fuel or flame-life seed.
              steamDensityAdded.addAssign(dose.mul(10));
              steamTemperatureAdded.addAssign(dose.mul(.04));
            });
          });
        }

      }

      const floorFilmDensity = float(0).toVar();
      const floorFilmTemperature = float(0).toVar();
      if (filmTexture) {
        // Prescribed one-way VFX inflow. No second gas-fuel stock is seeded.
        const film = texture(filmTexture, vec2(uvw.x, uvw.z)).level(0).r;
        const layerHeight = max(
          float(FLOOR_FILM_GAS_LAYER_MIN),
          this.uVolumeWorldSize.y.div(this.gridY).mul(2),
        );
        const height = uvw.y.mul(this.uVolumeWorldSize.y);
        const vertical = float(1).sub(smoothstep(float(0), layerHeight, height));
        const floorGain=float(1).toVar();
        for(const slot of this.emitterWindSlots)If(slot.floorBurstGain.greaterThan(1),()=>{
          const ellipse=slot.floorBurstEllipse,offset=worldPosition.xz.sub(ellipse.xy).div(ellipse.zw);
          If(offset.dot(offset).lessThanEqual(1),()=>floorGain.assign(max(floorGain,slot.floorBurstGain)));
        });
        const filmDose = film.mul(vertical).mul(this.uDt).mul(floorGain);
        floorFilmDensity.assign(filmDose.mul(FLOOR_FILM_GAS_DENSITY_RATE));
        floorFilmTemperature.assign(filmDose.mul(FLOOR_FILM_GAS_TEMPERATURE_RATE));
      }

      const centerSolid = sampleSolid(uvw).a.mul(this.uCollisionsEnabled);
      const advected = this.dyeAdvectedNode.sample(uvw).level(0);
      const nextDensity = advected.r
        .add(densityAdded)
        .add(slotDensity)
        .add(interactionDensityAdded)
        .add(steamDensityAdded)
        .add(floorFilmDensity)
        .sub(interactionDensityRemoved)
        .max(0)
        .toVar();
      const nextTemperature = advected.g
        .add(temperatureAdded)
        .add(slotTemperature)
        .add(interactionTemperatureAdded)
        .add(steamTemperatureAdded)
        .add(floorFilmTemperature)
        .sub(interactionTemperatureRemoved)
        .clamp(0, 12)
        .toVar();
      const nextAge = advected.b.toVar();
      const nextFuel = advected.a
        .add(interactionFuelAdded)
        .sub(interactionFuelRemoved)
        .clamp(0, FUEL_MAX)
        .toVar();
      If(this.uFlameEnabled.greaterThan(0), () => {
        const heatInjected = temperatureAdded.add(slotTemperature).add(interactionTemperatureAdded).add(floorFilmTemperature);
        const source = float(0).toVar();
        If(heatInjected.greaterThan(0).and(centerSolid.lessThan(0.995)), () => source.assign(1));
        textureStore(this.flameSource, coord, vec4(source, 0, 0, 0)).toWriteOnly();
      });
      const anyInject = densityAdded.add(slotDensity).add(interactionDensityAdded).add(steamDensityAdded).add(floorFilmDensity);
      If(anyInject.greaterThan(0), () => {
        nextAge.assign(mix(
          advected.b,
          float(0),
          anyInject.div(max(nextDensity, 0.001)),
        ));
      });
      applyVisualFuelReaction(nextDensity, nextTemperature, nextAge, nextFuel, uvw);
      If(nextDensity.lessThanEqual(0.01), () => nextAge.assign(0));
      const fluidFraction = float(1).sub(centerSolid);
      nextDensity.mulAssign(fluidFraction);
      nextTemperature.mulAssign(fluidFraction);
      nextAge.mulAssign(fluidFraction);
      nextFuel.mulAssign(fluidFraction);
      If(centerSolid.greaterThan(0.995), () => {
        nextDensity.assign(0);
        nextTemperature.assign(0);
        nextAge.assign(0);
        nextFuel.assign(0);
      });
      textureStore(
        this.dyeResolvedWriteNode,
        coord,
        vec4(nextDensity, nextTemperature, nextAge, nextFuel),
      ).toWriteOnly();
    })().compute(this.cellCount);
    // Historical graphs keep their bindings. The film variants are created
    // lazily only when a derived hot-stock mask can emit.
    this.resolveEmissionPass = createResolvePass().setName('volume/resolve-surface-emission');
    this.resolveDirectionalEmissionPass = createResolvePass(null,null,null,true).setName('volume/resolve-directional-emission');
    this.createInteractionResolvePass = (capsules, count, directional = false) => createResolvePass(capsules, count, null, directional)
      .setName(directional ? 'volume/resolve-directional-with-local-vfx' : 'volume/resolve-emission-with-local-vfx');
    this.createFloorFilmResolvePass = (film, capsules = null, count = null, directional = false) => createResolvePass(capsules, count, film, directional)
      .setName(directional ? 'volume/resolve-directional-floor-film' : (capsules ? 'volume/resolve-floor-film-with-local-vfx' : 'volume/resolve-floor-film'));

    this.combustFuelPass = Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const uvw = this.coordToUVW(coord);
      const centerSolid = sampleSolid(uvw).a.mul(this.uCollisionsEnabled);
      const advected = this.dyeAdvectedNode.sample(uvw).level(0);
      const nextDensity = advected.r.toVar();
      const nextTemperature = advected.g.clamp(0, 12).toVar();
      const nextAge = advected.b.toVar();
      const nextFuel = advected.a.clamp(0, FUEL_MAX).toVar();
      applyVisualFuelReaction(nextDensity, nextTemperature, nextAge, nextFuel, uvw);
      If(nextDensity.lessThanEqual(0.01), () => nextAge.assign(0));
      const fluidFraction = float(1).sub(centerSolid);
      nextDensity.mulAssign(fluidFraction);
      nextTemperature.mulAssign(fluidFraction);
      nextAge.mulAssign(fluidFraction);
      nextFuel.mulAssign(fluidFraction);
      If(centerSolid.greaterThan(0.995), () => {
        nextDensity.assign(0);
        nextTemperature.assign(0);
        nextAge.assign(0);
        nextFuel.assign(0);
      });
      textureStore(
        this.dyeResolvedWriteNode,
        coord,
        vec4(nextDensity, nextTemperature, nextAge, nextFuel),
      ).toWriteOnly();
    })().compute(this.cellCount).setName('volume/combust-visual-fuel');

    // advected-dye-idle-commit-v1. A→B advection must publish B→A even
    // without an emitter, hot film or fuel reaction. No injection or atomics.
    this.commitAdvectedDyePass = Fn(() => {
      const coord = this.getVoxelCoord(instanceIndex);
      const uvw = this.coordToUVW(coord);
      textureStore(this.dyeResolvedWriteNode, coord,
        this.dyeAdvectedNode.sample(uvw).level(0)).toWriteOnly();
    })().compute(this.cellCount).setName('volume/commit-advected-dye-idle');

    this.createInteractionVelocityPasses = (interactionStorage, interactionCount) => ({
      inject: Fn(() => {
        const coord = this.getVoxelCoord(instanceIndex);
        const uvw = this.coordToUVW(coord);
        const worldPosition = uvw.sub(0.5).mul(this.uVolumeWorldSize).add(this.uVolumeCenter);
        const velocity = texture3D(this.velocityB, uvw, 0).xyz.toVar();
        for (let capsuleIndex = 0; capsuleIndex < MAX_INTERACTION_CAPSULES; capsuleIndex += 1) {
          If(interactionCount.greaterThan(capsuleIndex), () => {
            const positionRadius = interactionStorage.element(capsuleIndex * 3);
            const parameters = interactionStorage.element(capsuleIndex * 3 + 1);
            const jet = interactionStorage.element(capsuleIndex * 3 + 2);
            const radius = positionRadius.w.max(0.001);
            const kind = parameters.y;
            If(kind.greaterThan(3.5).and(kind.lessThan(4.5)), () => {
              const toPoint = worldPosition.sub(positionRadius.xyz);
              const streamLength = jet.w.max(radius.mul(2.4));
              const axisLen = max(jet.xyz.length(), 0.0001);
              const axis = jet.xyz.div(axisLen);
              const along = toPoint.dot(axis);
              const alongClamped = along.clamp(0, streamLength);
              const along01 = alongClamped.div(streamLength.max(0.001));
              const radialVec = toPoint.sub(axis.mul(alongClamped));
              const radial = radialVec.length();
              const barrel = float(0.10).add(along01.mul(0.18));
              const mushroom = smoothstep(float(0.62), float(1), along01).mul(1.35);
              const coneRadius = radius.mul(barrel.add(mushroom));
              const influence = float(1).sub(
                smoothstep(coneRadius.mul(0.1), coneRadius, radial),
              ).mul(
                smoothstep(radius.mul(-0.08), radius.mul(0.18), along),
              ).mul(
                float(1).sub(smoothstep(streamLength.mul(0.88), streamLength.add(radius.mul(0.55)), along)),
              );
              const outward = radialVec.div(max(radial, 0.0001));
              const impact = smoothstep(streamLength.mul(0.62), streamLength.add(radius.mul(0.35)), along);
              velocity.addAssign(axis.mul(axisLen).mul(influence));
              velocity.addAssign(outward.mul(axisLen.mul(0.32)).mul(impact).mul(influence));
            });
          });
        }
        textureStore(this.velocityA, coord, vec4(velocity, 0)).toWriteOnly();
      })().compute(this.cellCount).setName('volume/interaction-velocity-inject'),
      commit: Fn(() => {
        const coord = this.getVoxelCoord(instanceIndex);
        const uvw = this.coordToUVW(coord);
        const injected = texture3D(this.velocityA, uvw, 0);
        textureStore(this.velocityB, coord, injected).toWriteOnly();
      })().compute(this.cellCount).setName('volume/interaction-velocity-commit'),
    });
  }

  createEmitterPass(record) {
    record.uMatrix = uniform(new THREE.Matrix4());
    record.uSampleOffset = uniform(0, 'uint');
    record.uSampleCount = uniform(0, 'uint');
    record.uDensity = uniform(record.settings.smokeDensity);
    record.uTemperature = uniform(record.settings.temperature);
    record.uArea = uniform(0);
    record.uEmissionRate = uniform(record.settings.surfaceEmissionRate);
    record.uEnvelope = uniform(record.envelope);
    record.uSpeed = uniform(0);
    record.uMotionBoost = uniform(record.settings.motionBoost);
    record.uWoodEmissionGains = uniform(new THREE.Vector4(1, 1, 1, 1));
    record.uWoodDoseScale = uniform(1);

    record.emitPass = Fn(() => {
      If(instanceIndex.lessThan(record.uSampleCount), () => {
        const sampleIndex = instanceIndex.add(record.uSampleOffset);
        const samplePosition = this.surfacePositionStorage.element(sampleIndex);
        const sampleNormal = this.surfaceNormalStorage.element(sampleIndex).xyz;
        const worldNormal = record.uMatrix.mul(vec4(sampleNormal, 0)).xyz.normalize();
        const baseWorldPosition = record.uMatrix.mul(vec4(samplePosition.xyz, 1)).xyz;
        const jitter = snoiseVec3(
          samplePosition.xyz.mul(17).add(
            vec3(
              this.uTime.mul(0.73),
              this.uTime.mul(1.13),
              float(sampleIndex).mul(0.001),
            ),
          ),
        ).mul(this.uSurfaceJitter);
        const worldPosition = baseWorldPosition
          .add(worldNormal.mul(this.uSurfaceNormalOffset))
          .add(jitter);
        const uvw = worldPosition.sub(this.uVolumeCenter)
          .div(this.uVolumeWorldSize).add(0.5);
        const inside = uvw.x.greaterThanEqual(0).and(uvw.x.lessThan(1))
          .and(uvw.y.greaterThanEqual(0)).and(uvw.y.lessThan(1))
          .and(uvw.z.greaterThanEqual(0)).and(uvw.z.lessThan(1));

        If(inside, () => {
          const coord = uvec3(uvw.mul(vec3(this.gridX, this.gridY, this.gridZ)));
          const linearIndex = int(coord.x)
            .add(int(coord.y).mul(int(this.gridX)))
            .add(int(coord.z).mul(int(this.gridX * this.gridY)));
          const cell = this.emissionAccumulator.element(linearIndex);
          const sampleCount = max(float(record.uSampleCount), 1);
          // Prescribed wood spends the legacy movement headroom on a local
          // surface dose. area × movement never exceeds the existing ceiling.
          const movementCeiling = float(MAX_EMISSION_MOVEMENT_FACTOR).div(record.uWoodDoseScale).max(1);
          const movementFactor = float(1).add(record.uSpeed.mul(record.uMotionBoost))
            .clamp(1, movementCeiling);
          const areaCeiling = float(MAX_EMISSION_SURFACE_AREA)
            .mul(record.uWoodDoseScale.clamp(1, MAX_EMISSION_MOVEMENT_FACTOR));
          const emissionArea = record.uArea.mul(record.uWoodDoseScale).clamp(0, areaCeiling);
          // positions.w already carries the catalog-ordered primitive index.
          // Legacy sources retain unit gain; finite wood has at most four logs.
          const woodGain = record.uWoodEmissionGains.element(int(samplePosition.w).clamp(0, 3));
          const flicker = mx_noise_float(
            samplePosition.xyz.mul(9).add(
              vec3(0, this.uTime.negate().mul(2.5), this.uTime.mul(0.7)),
            ),
          ).mul(0.5).add(0.5).mul(0.85).add(0.15);
          const densityFixed = record.uDensity
            .mul(emissionArea)
            .mul(record.uEmissionRate)
            .mul(this.uDt)
            .mul(movementFactor)
            .mul(flicker)
            .mul(record.uEnvelope)
            .mul(woodGain)
            .mul(EMISSION_FIXED_POINT)
            .div(sampleCount);
          const temperatureFixed = record.uTemperature
            .mul(emissionArea)
            .mul(record.uEmissionRate)
            .mul(this.uDt)
            .mul(movementFactor)
            .mul(flicker)
            .mul(record.uEnvelope)
            .mul(woodGain)
            .mul(EMISSION_FIXED_POINT)
            .div(sampleCount);
          atomicAdd(cell.get('density'), uint(densityFixed.add(0.5)));
          atomicAdd(cell.get('temperature'), uint(temperatureFixed.add(0.5)));
        });
      });
    })().compute(1).setName(`volume/emit-surface/${record.id}`);
  }

  createSceneObjects({ addDefaultEmitter = true } = {}) {
    const shadowsEnabled = resolveVolumeShadowsEnabled(
      this.controlsSnapshot.volumeShadows,
      this.profile.shadowsEnabled,
    );

    // Surface-only fill; tuned after the optional IBL has actually succeeded.
    this.ambientLight = new THREE.AmbientLight(0x2a2c38, 0.28);
    this.hemiLight = new THREE.HemisphereLight(0x6a7390, 0x1a1612, 0.42);
    this.scene.add(this.ambientLight, this.hemiLight);

    // Basic light-reactive studio room (floor + walls + ceiling, BackSide box).
    // MeshStandardMaterial responds to key light + emitter point lights.
    const roomMaterial = new THREE.MeshStandardMaterial({
      color: 0x0b0c10,
      roughness: 0.38,
      metalness: 0.12,
      side: THREE.BackSide,
    });
    const roomGeometry = new THREE.BoxGeometry(1, 1, 1);
    this.geometries.push(roomGeometry);
    this.materials.push(roomMaterial);
    this.studioRoom = new THREE.Mesh(roomGeometry, roomMaterial);
    this.studioRoom.name = 'Studio room shell';
    this.studioRoom.receiveShadow = shadowsEnabled;
    this.studioRoom.castShadow = false;
    this.studioRoom.renderOrder = -2;
    // Sized relative to domain in applyDomainMetrics.
    this.studioRoom.scale.set(
      Math.max(this.volumeWorldSize.x * 1.45, 14),
      Math.max(this.volumeWorldSize.y * 1.25, 10),
      Math.max(this.volumeWorldSize.z * 1.35, 16),
    );
    this.studioRoom.position.copy(this.volumeCenter);
    this.scene.add(this.studioRoom);

    // Interior floor plate. Fluide+ mixes 3D dye with a 2D water/fuel/heat stain.
    // Économe skips that TSL graph and shows a CPU-packed slate/oil/wet albedo.
    const floorGeometry = new THREE.PlaneGeometry(1, 1);
    const useAlbedoFloor = !this.profile.studioFloorFilm;
    this.floorStain = createFloorStainModel(
      useAlbedoFloor ? FLOOR_STAIN_ALBEDO_RESOLUTION : undefined,
      useAlbedoFloor ? 'albedo' : 'amount',
    );
    const floorStainTexture = new THREE.DataTexture(
      this.floorStain.rgba,
      this.floorStain.resolution,
      this.floorStain.resolution,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    floorStainTexture.name = useAlbedoFloor
      ? 'Volume3D visual floor albedo stain'
      : 'Volume3D visual floor water stain';
    floorStainTexture.minFilter = THREE.LinearFilter;
    floorStainTexture.magFilter = THREE.LinearFilter;
    floorStainTexture.wrapS = THREE.ClampToEdgeWrapping;
    floorStainTexture.wrapT = THREE.ClampToEdgeWrapping;
    floorStainTexture.generateMipmaps = false;
    floorStainTexture.flipY = useAlbedoFloor;
    if (useAlbedoFloor) floorStainTexture.colorSpace = THREE.SRGBColorSpace;
    floorStainTexture.needsUpdate = true;
    this.floorStainTexture = floorStainTexture;
    this.textures.push(floorStainTexture);
    let floorMaterial;
    if (this.profile.studioFloorFilm) {
      try {
        const nodeMaterial = new THREE.MeshStandardNodeMaterial({
          roughness: 0.24,
          metalness: 0.22,
        });
        nodeMaterial.name = 'Volume3D domain floor film';
        nodeMaterial.colorNode = Fn(() => {
          const world = positionWorld;
          const uvw = world.sub(this.uVolumeCenter).div(this.uVolumeWorldSize).add(0.5);
          const insideX = smoothstep(-0.012, 0.02, uvw.x)
            .mul(smoothstep(-0.012, 0.02, float(1).sub(uvw.x)));
          const insideZ = smoothstep(-0.012, 0.02, uvw.z)
            .mul(smoothstep(-0.012, 0.02, float(1).sub(uvw.z)));
          const inside = insideX.mul(insideZ);
          const floorUVW = vec3(uvw.x.clamp(0, 1), float(0.028), uvw.z.clamp(0, 1));
          const dye = this.dyeReadNode.sample(floorUVW).level(0);
          const stain = texture(floorStainTexture, vec2(uvw.x, uvw.z).clamp(0, 1));
          const water = stain.r;
          const puddleFuel = stain.g;
          const puddleHeat = stain.b;
          const fuel = max(dye.a, puddleFuel);
          const temperature = max(dye.g, puddleHeat.mul(4));
          const base = vec3(0.016, 0.018, 0.022);
          const oil = mix(
            vec3(0.028, 0.016, 0.006),
            vec3(0.7, 0.32, 0.07),
            smoothstep(0.015, 1.35, fuel),
          );
          const burn = mix(
            oil,
            vec3(FLOOR_FILM_BURN_ALBEDO[0], FLOOR_FILM_BURN_ALBEDO[1], FLOOR_FILM_BURN_ALBEDO[2]),
            smoothstep(0.7, 3.6, temperature).mul(smoothstep(0.04, 0.7, fuel)),
          );
          const wet = mix(vec3(0.08, 0.15, 0.2), vec3(0.24, 0.44, 0.52), water);
          const stained = mix(base, burn, smoothstep(0.008, 0.38, fuel));
          const puddle = mix(stained, wet, smoothstep(0.02, 0.42, water));
          return mix(base, puddle, inside);
        })();
        nodeMaterial.roughnessNode = Fn(() => {
          const world = positionWorld;
          const uvw = world.sub(this.uVolumeCenter).div(this.uVolumeWorldSize).add(0.5);
          const stain = texture(floorStainTexture, vec2(uvw.x, uvw.z).clamp(0, 1));
          const water = stain.r;
          const puddleFuel = stain.g;
          const fuel = max(
            this.dyeReadNode.sample(
              vec3(uvw.x.clamp(0, 1), float(0.028), uvw.z.clamp(0, 1)),
            ).level(0).a,
            puddleFuel,
          );
          return mix(float(0.62), float(0.18), smoothstep(0.03, 0.55, water.add(fuel.mul(0.42))));
        })();
        floorMaterial = nodeMaterial;
      } catch {
        floorMaterial = new THREE.MeshStandardMaterial({
          color: 0x14181c,
          roughness: 0.9,
          metalness: 0.06,
        });
        floorMaterial.name = 'Volume3D domain floor fallback';
      }
    } else {
      floorMaterial = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: floorStainTexture,
        emissive: 0xffffff,
        emissiveMap: floorStainTexture,
        emissiveIntensity: 0.42,
        roughness: 0.9,
        metalness: 0.04,
      });
      floorMaterial.name = 'Volume3D domain floor (low)';
    }
    this.geometries.push(floorGeometry);
    this.materials.push(floorMaterial);
    this.floor = new THREE.Mesh(floorGeometry, floorMaterial);
    this.floor.name = 'Studio floor plate';
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.set(
      this.volumeCenter.x,
      this.domainBottomY + 0.01,
      this.volumeCenter.z,
    );
    const floorPlate = floorStainPlateScale(
      this.floorStain.packing,
      this.volumeWorldSize,
    );
    this.floor.scale.set(floorPlate.width, floorPlate.depth, 1);
    this.floor.receiveShadow = shadowsEnabled;
    this.floor.renderOrder = -1;
    this.scene.add(this.floor);

    this.keyLight = new THREE.SpotLight(0xffffff, 900);
    this.keyLight.position.set(-4.5, 15.4, 9);
    this.keyLight.angle = Math.PI / 5;
    this.keyLight.penumbra = 1;
    this.keyLight.decay = 2;
    this.keyLight.castShadow = shadowsEnabled;
    this.keyLight.shadow.intensity = 0.97;
    // Interactive Safe uses 512² when shadows are on; fidelity keeps 1024².
    const shadowMapSize = Math.max(256, Math.round(this.profile.shadowMapSize));
    this.keyLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 60;
    this.keyLight.shadow.bias = -0.001;
    this.keyLight.target.position.set(1, 0, 0);
    this.scene.add(this.keyLight, this.keyLight.target);
    this.uKeyLightPosition.value.copy(this.keyLight.position);

    this.interactionFillLight = new THREE.PointLight(0xffd08a, 0, 12, 1.7);
    this.interactionFillLight.name = 'Flamethrower fill light';
    this.interactionFillLight.castShadow = false;
    this.interactionFillLight.layers.enable(VOLUMETRIC_LAYER);
    this.scene.add(this.interactionFillLight);

    // Studio IBL: bake a RoomEnvironment PMREM once after renderer.init().
    // scene.background stays the user color; only scene.environment is set.
    // Failure is non-fatal — key/hemi/ambient lights remain the fallback.
    this.environmentTarget = null;
    if (this.profile.environmentIbl && this.ownsRenderer) {
      try {
        const environmentScene = new RoomEnvironment();
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const size = this.profile.role === 'interactive' ? 128 : 256;
        this.environmentTarget = pmrem.fromScene(environmentScene, 0.04, 0.1, 100, { size });
        this.scene.environment = this.environmentTarget.texture;
        this.scene.environmentIntensity = 0.78 * sanitizeStudioAmbient(this.controlsSnapshot.studioAmbient);
        roomMaterial.envMapIntensity = 0.82;
        floorMaterial.envMapIntensity = 0.35;
        pmrem.dispose();
        environmentScene.traverse((object) => {
          if (object.geometry) safeDispose(object.geometry);
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of materials) safeDispose(material);
        });
      } catch {
        this.environmentTarget = null;
        this.scene.environment = null;
      }
    }

    applyStudioSurfaceFill(this.ambientLight, this.hemiLight, Boolean(this.environmentTarget), this.controlsSnapshot.studioAmbient);

    const domainBoxGeometry = new THREE.BoxGeometry(1, 1, 1);
    const domainEdgesGeometry = new THREE.EdgesGeometry(domainBoxGeometry);
    domainBoxGeometry.dispose();
    const domainBoundsMaterial = new THREE.LineBasicMaterial({
      color: 0xf0b16f,
      transparent: true,
      opacity: 0.72,
      depthTest: false,
      depthWrite: false,
    });
    this.geometries.push(domainEdgesGeometry);
    this.materials.push(domainBoundsMaterial);
    this.domainBoundsHelper = new THREE.LineSegments(
      domainEdgesGeometry,
      domainBoundsMaterial,
    );
    this.domainBoundsHelper.name = 'Volume3D domain bounds';
    this.domainBoundsHelper.renderOrder = 100;
    this.domainBoundsHelper.visible = Boolean(this.controlsSnapshot?.showDomainBounds);
    this.scene.add(this.domainBoundsHelper);

    // Floor grid so the ground plane is obvious when dragging emitters.
    const gridSize = Math.max(
      this.volumeWorldSize?.x ?? 12,
      this.volumeWorldSize?.z ?? 24,
      12,
    );
    const domainGrid = new THREE.GridHelper(
      gridSize,
      Math.max(8, Math.round(gridSize)),
      0x6e5a44,
      0x3a3f4a,
    );
    domainGrid.name = 'Volume3D domain floor grid';
    domainGrid.renderOrder = -1;
    domainGrid.position.y = (Number.isFinite(this.domainBottomY) ? this.domainBottomY : 0) + 0.02;
    domainGrid.material.transparent = true;
    if (Array.isArray(domainGrid.material)) {
      const [center, grid] = domainGrid.material;
      center.transparent = true;
      center.opacity = 0.28;
      center.depthWrite = false;
      grid.transparent = true;
      grid.opacity = 0.42;
      grid.depthWrite = false;
    } else {
      domainGrid.material.opacity = 0.42;
      domainGrid.material.depthWrite = false;
    }
    domainGrid.visible = Boolean(this.controlsSnapshot?.showFloorGrid);
    this.domainFloorGrid = domainGrid;
    this.scene.add(domainGrid);

    const axisSpecs = [
      { dir: [1, 0, 0], color: 0xdc5a48 },
      { dir: [0, 1, 0], color: 0x6bb861 },
      { dir: [0, 0, 1], color: 0x6194db },
    ];
    const worldAxes = new THREE.Group();
    worldAxes.name = 'Volume3D world axes';
    for (const spec of axisSpecs) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array([0, 0, 0, ...spec.dir]), 3),
      );
      const material = new THREE.LineBasicMaterial({
        color: spec.color,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
        depthWrite: false,
      });
      this.geometries.push(geometry);
      this.materials.push(material);
      const line = new THREE.LineSegments(geometry, material);
      line.renderOrder = 101;
      worldAxes.add(line);
    }
    this.worldAxesHelper = worldAxes;
    this.worldAxesHelper.visible = Boolean(this.controlsSnapshot?.showWorldAxes);
    this.scene.add(this.worldAxesHelper);

    if (addDefaultEmitter) {
      // Default interactive scene: a ground disk flame (no teapot). Keeps the
      // surface-emission path while guaranteeing upward normals into the volume.
      this.addGroundFlameEmitter({ select: true, announce: false });
      this.igniteAllEmitters();
      this.syncEmitterPresentation?.();
    }
  }

  createSceneDocument(fieldMigrationMode = 'reset') {
    for (const record of this.emitters.values()) this.updateEmitterSpatialMetadata(record);
    const document=createVolumeSceneDocument({
      appVersion: FLAME_LAB_VERSION,
      controls: this.controlsSnapshot,
      quality: this.quality,
      fieldMigrationMode,
      emitterScene: this.getEmitterSceneInfo(),
    });
    for(const emitter of document.emitters){
      const state=this.emitters.get(emitter.id)?.woodVfxState;
      if(emitter.settings.woodVfxSource?.method===MATERIAL_VFX_SOURCE_METHOD && state)emitter.materialVfxState=snapshotWoodVfx(state);
    }
    return document;
  }

  getNativeTexture(texture) {
    const native = this.renderer?.backend?.get?.(texture)?.texture;
    if (!native) {
      throw new Error(`Texture GPU native indisponible pour ${texture?.name ?? 'un volume'}.`);
    }
    return native;
  }

  async readNativeTexture3D(texture, label) {
    const {
      volumeSnapshotBytesPerRow,
      promoteR32FloatReadbackToRgba16f,
      RGBA16_FLOAT_BYTES_PER_TEXEL,
    } = await import('./fieldMigration');
    const isScalarR32 = texture.format === THREE.RedFormat
      && texture.type === THREE.FloatType;
    const bytesPerTexel = isScalarR32 ? 4 : RGBA16_FLOAT_BYTES_PER_TEXEL;
    const bytesPerRow = volumeSnapshotBytesPerRow(this.gridX, bytesPerTexel);
    const byteLength = bytesPerRow * this.gridY * this.gridZ;
    const buffer = this.device.createBuffer({
      label: `Flame Lab field snapshot · ${label}`,
      size: byteLength,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    });
    try {
      const encoder = this.device.createCommandEncoder({
        label: `Flame Lab field snapshot encoder · ${label}`,
      });
      encoder.copyTextureToBuffer(
        { texture: this.getNativeTexture(texture) },
        { buffer, bytesPerRow, rowsPerImage: this.gridY },
        { width: this.gridX, height: this.gridY, depthOrArrayLayers: this.gridZ },
      );
      this.device.queue.submit([encoder.finish()]);
      await buffer.mapAsync(GPUMapMode.READ, 0, byteLength);
      this.assertAlive();
      const data = buffer.getMappedRange(0, byteLength).slice(0);
      buffer.unmap();
      if (isScalarR32) {
        return promoteR32FloatReadbackToRgba16f(
          data,
          [this.gridX, this.gridY, this.gridZ],
          bytesPerRow,
        );
      }
      return {
        grid: [this.gridX, this.gridY, this.gridZ],
        bytesPerRow,
        data,
      };
    } finally {
      if (buffer.mapState === 'mapped') buffer.unmap();
      buffer.destroy();
    }
  }

  async captureFieldSnapshot() {
    this.assertAlive();
    if (this.lookComparisonCaptureInProgress || this.lookComparisonEngineLock) {
      throw new Error('Une comparaison look A/B Volume3D est déjà en cours.');
    }
    if (this.snapshotPromise) return this.snapshotPromise;
    this.snapshotCaptureInProgress = true;
    this.snapshotPromise = (async () => {
      const { assertVolumeFieldSnapshot, VOLUME_DYE_FUEL_LAYOUT } = await import('./fieldMigration');
      await this.device.queue.onSubmittedWorkDone();
      this.assertAlive();
      const [velocity, dye] = await Promise.all([
        this.readNativeTexture3D(this.velocityA, 'velocity'),
        this.readNativeTexture3D(this.dyeReadNode.value, 'dye'),
      ]);
      const snapshot = {
        format: 'rgba16float',
        dyeLayout: VOLUME_DYE_FUEL_LAYOUT,
        sourceGrid: [this.gridX, this.gridY, this.gridZ],
        domainWorldSize: [
          this.volumeWorldSize.x,
          this.volumeWorldSize.y,
          this.volumeWorldSize.z,
        ],
        capturedAtSimulationTime: this.simulationTime,
        velocity,
        dye,
      };
      assertVolumeFieldSnapshot(snapshot);
      return snapshot;
    })().finally(() => {
      this.snapshotCaptureInProgress = false;
      this.snapshotPromise = null;
      this.previousFrameTime = undefined;
      this.accumulator = 0;
    });
    return this.snapshotPromise;
  }

  async exportSceneSessionSnapshot({
    includeFields = false,
    fieldMigrationMode = 'reset',
  } = {}) {
    this.assertAlive();
    const assetsById = new Map();
    for (const record of this.emitters.values()) {
      this.updateEmitterSpatialMetadata(record);
      if (!record.assetId || record.sourceFiles.length === 0) continue;
      if (!assetsById.has(record.assetId)) {
        assetsById.set(record.assetId, {
          id: record.assetId,
          files: [...record.sourceFiles],
        });
      }
    }
    const document = this.createSceneDocument(fieldMigrationMode);
    const fields = includeFields ? await this.captureFieldSnapshot() : undefined;
    const visualFloorStain = this.floorStain ? snapshotFloorStain(this.floorStain) : null;
    // session-camera-quality-transfer-v1. CPU-only view state follows the
    // explicit session transfer; no GPU readback and no portable format change.
    const cameraPose = this.getCameraPose?.();
    const woodVfx = captureWoodVfxSources(this);
    return {
      document,
      assets: [...assetsById.values()],
      ...(fields ? { fields } : {}),
      ...(visualFloorStain ? { visualFloorStain } : {}),
      ...(cameraPose ? { cameraPose } : {}),
      ...(woodVfx.length ? { woodVfx } : {}),
    };
  }

  writePreparedFieldTexture(texture, field) {
    this.device.queue.writeTexture(
      { texture: this.getNativeTexture(texture) },
      new Uint8Array(field.data),
      { bytesPerRow: field.bytesPerRow, rowsPerImage: this.gridY },
      { width: this.gridX, height: this.gridY, depthOrArrayLayers: this.gridZ },
    );
  }

  async restoreFieldSnapshot(fields, mode) {
    invalidateSceneLightCache(this);
    const targetGrid = [this.gridX, this.gridY, this.gridZ];
    const targetWorldSize = [
      this.volumeWorldSize.x,
      this.volumeWorldSize.y,
      this.volumeWorldSize.z,
    ];
    if (!fields || mode === 'reset') {
      this.lastFieldMigrationReport = null;
      return null;
    }

    const {
      assertVolumeFieldSnapshot,
      migrateVolumeFieldSnapshot,
      prepareVolumeDyeForRuntime,
    } = await import('./fieldMigration');
    assertVolumeFieldSnapshot(fields);
    const { snapshot: prepared, report } = migrateVolumeFieldSnapshot(
      fields,
      targetGrid,
      mode,
      { targetWorldSize },
    );

    const restoredDye = prepareVolumeDyeForRuntime(prepared);
    this.writePreparedFieldTexture(this.velocityA, prepared.velocity);
    this.writePreparedFieldTexture(this.velocityB, prepared.velocity);
    this.writePreparedFieldTexture(this.dyeA, restoredDye.dye);
    this.writePreparedFieldTexture(this.dyeB, restoredDye.dye);
    this.fuelReactionActive = restoredDye.hasFuel;
    invalidateFlameOpticalField(this);
    await this.renderer.computeAsync(this.clearFlamePass);
    await this.renderer.computeAsync(this.clearPressurePass);
    await this.renderer.computeAsync(this.clearEmissionPass);
    // A paused restore never reaches the simulation occupancy batch. Publish
    // the derived majorant now, or the new zero-filled coarse grid rejects
    // valid restored dye. One existing dispatch on this explicit operation;
    // no readback or additional per-frame work. Rollback removes this rebuild.
    if (this.downsampleCoarseDensityPass) {
      await this.renderer.computeAsync(this.downsampleCoarseDensityPass);
    }
    this.domainPressureDirty = false;
    this.timelineClearDispatchPending = false;
    this.lastFieldMigrationReport = report;
    return report;
  }

  async exportSceneConfiguration() {
    this.assertAlive();
    if (this.configurationExportInProgress || this.bakeCaptureInProgress || this.snapshotCaptureInProgress || this.lookComparisonEngineLock || this.sceneRestoreDepth > 0) {
      throw new Error('Une opération de scène ou un export est déjà en cours.');
    }
    this.configurationExportInProgress = true;
    try {
      const { createSceneConfiguration } = await import('../scene/sceneConfiguration');
      this.assertAlive();
      const look = {
        flame: { ...this.flameOptions }, optics: { ...this.flameRenderOptions },
        postEmissionFusion: this.flamePostEmissionFusionEnabled === true,
        sceneLights: this.getFlameSceneLightStatus().enabled,
      };
      const held = this.interactionSustainStroke && this.flamethrowerGesture?.releasedAt == null
        ? structuredClone(this.interactionSustainStroke) : null;
      const snapshot = await this.exportSceneSessionSnapshot({ includeFields: false });
      const result = await createSceneConfiguration(snapshot, look, held);
      this.assertAlive();
      return result;
    } finally { this.configurationExportInProgress = false; }
  }

  async downloadSceneConfiguration() {
    const artifact = await this.exportSceneConfiguration();
    this.assertAlive();
    downloadBlob(artifact.bundle, artifact.bundleFileName);
    downloadBlob(artifact.json, artifact.jsonFileName);
    return { jsonFileName: artifact.jsonFileName, bundleFileName: artifact.bundleFileName,
      sourcePolicy: artifact.configuration.sourcePolicy };
  }

  getSceneRestoreReceipt() {
    return sceneRestoreReceipt(this.lastFieldMigrationReport, this.simulationTime);
  }

  async restoreSceneSessionSnapshot(snapshot, {
    replaceExisting = true,
    restoreFields = true,
    announce = true,
  } = {}) {
    this.assertAlive();
    this.temporalPass?.resetHistory();
    invalidateSceneLightCache(this);
    if (!snapshot?.document) throw new Error('Snapshot de scène absent.');
    const document = sanitizeVolumeSceneDocument(
      snapshot.document,
      this.controlsSnapshot,
    );
    if (document.emitters.length > MAX_VOLUME_EMITTERS) {
      throw new Error(`La scène dépasse la limite de ${MAX_VOLUME_EMITTERS} émetteurs.`);
    }
    this.sceneRestoreDepth = (this.sceneRestoreDepth ?? 0) + 1;
    try {
    const assetMap = new Map((snapshot.assets ?? []).map((asset) => [asset.id, asset]));
    this.resetSceneInteractionFeedback();
    if (replaceExisting) this.clearEmitterScene();
    this.controlsSnapshot = { ...document.controls };
    this.applyDomainControls(this.controlsSnapshot, true);

    try {
      for (const emitter of document.emitters) {
        const common = {
          id: emitter.id,
          slot: emitter.slot,
          select: false,
          selectedPrimitiveIds: emitter.selectedPrimitiveIds,
          material: emitter.material,
          settings: emitter.settings,
          lifecycle: emitter.lifecycle,
          envelope: emitter.envelope,
          transform: emitter.transform,
          timelineIgniteTriggered: emitter.timelineIgniteTriggered,
          timelineExtinguishTriggered: emitter.timelineExtinguishTriggered,
          deferFinalize: true,
        };
        if (emitter.source === 'teapot') {
          const model = this.createTeapotModel(emitter.name);
          this.createEmitterRecord({ ...model, ...common });
        } else if (emitter.source === 'ground-flame') {
          const model = this.createGroundFlameModel(emitter.name);
          this.createEmitterRecord({ ...model, ...common });
        } else if (
          emitter.source === 'sphere'
          || emitter.source === 'box'
          || emitter.source === 'cylinder'
          || emitter.source === 'cone'
          || emitter.source === 'torus'
        ) {
          const model = this.createPrimitiveModel(emitter.source, emitter.name);
          this.createEmitterRecord({ ...model, ...common });
        } else {
          const asset = emitter.assetId ? assetMap.get(emitter.assetId) : null;
          if (!asset) {
            throw new Error(`Asset source manquant pour l’émetteur ${emitter.name}.`);
          }
          await this.importEmitterFiles(asset.files, {
            ...common,
            name: emitter.name,
            assetId: asset.id,
            announce: false,
          });
        }
      }
    } catch (error) {
      this.clearEmitterScene();
      this.addGroundFlameEmitter({ select: true, announce: false });
      throw error;
    }

    this.selectedEmitterId = document.selectedEmitterId
      && this.emitters.has(document.selectedEmitterId)
      ? document.selectedEmitterId
      : this.emitterOrder[0] ?? null;
    this.simulationTime = Math.max(0, document.simulationTime);
    this.burstProcessedTick=Math.round(this.simulationTime*120);
    if([...this.emitters.values()].some(r=>r.settings.burstEvents?.length)&&!await this.prepareBurstInteraction())throw new Error('Préparation des Boum impossible.');
    this.timelineClearTriggered = Boolean(document.timelineClearTriggered);
    this.timelineClearDispatchPending = false;
    this.accumulator = 0;
    this.previousFrameTime = undefined;
    this.repackEmitterSamples();
    this.updateAllEmitterUniforms();
    this.rebuildDragControls();
    this.applyControls(document.controls, true);
    this.markCollisionDirty('scène restaurée', 20);

    let fieldResult;
    if (restoreFields && snapshot.fields && document.fieldMigrationMode !== 'reset') {
      fieldResult = await this.restoreFieldSnapshot(
        snapshot.fields,
        document.fieldMigrationMode,
      );
      this.simulationTime = Math.max(
        this.simulationTime,
        snapshot.fields.capturedAtSimulationTime,
      );
    } else {
      invalidateFlameOpticalField(this);
      await this.renderer.computeAsync(this.clearFlamePass);
      await this.renderer.computeAsync(this.clearPrimaryPass);
      await this.renderer.computeAsync(this.clearPressurePass);
      await this.renderer.computeAsync(this.clearEmissionPass);
      fieldResult = await this.restoreFieldSnapshot(snapshot.fields, 'reset');
    }
    this.updateTemporalUniforms(this.simulationTime);
    if (this.floorStain) {
      restoreFloorStain(this.floorStain, snapshot.visualFloorStain);
      // Cold logical restore prepares the authored stock exactly once.
      // A resumed scene without film channels cannot replenish spent stock.
      if (!snapshot.visualFloorStain && this.simulationTime === 0) this.prepareAuthoredFloorFilms();
      syncFloorStainRgba(this.floorStain);
      this.floorFilmPresentation?.update(this.floorStain);
      if (this.floorStainTexture) this.floorStainTexture.needsUpdate = true;
    }
    // Apply after domain/controls and asynchronous field restoration so the
    // new engine's initial home pose cannot overwrite the transferred view.
    restoreWoodVfxSources(this, snapshot);
    if (snapshot.cameraPose) this.applyCameraPose?.(snapshot.cameraPose);
    // An explicit restore must not publish a ready-to-ignite scene while its
    // static boundary is still disabled/building. Reuse the existing bounded
    // rebuild, including cancellation/fallback; no new dispatch or readback.
    if (document.controls.collisionsEnabled) {
      const collision = await this.rebuildCollisionField();
      this.assertAlive();
      if (!collision || this.collisionStatus !== 'ready') {
        throw new Error('Restauration interrompue : le champ collision n’est pas prêt.');
      }
    }
    const info = this.getEmitterSceneInfo();
    this.emitEmitterInfo();
    if (announce) {
      const fieldLabel = fieldResult?.mode === 'conservative'
        ? `densité migrée conservativement · erreur masse ${(fieldResult.relativeSmokeMassErrorAfter * 100).toFixed(3)} %`
        : fieldResult?.mode === 'stretch'
          ? 'champs étirés par voisin le plus proche'
          : fieldResult?.mode === 'direct'
            ? 'champs restaurés sans changement de grille'
            : 'champs réinitialisés';
      this.onStatus?.(
        `Scène restaurée · ${info.emitters.length} émetteur(s) · ${fieldLabel}.`,
      );
    }
    return info;
    } finally {
      this.sceneRestoreDepth = Math.max(0, this.sceneRestoreDepth - 1);
      this.previousFrameTime = undefined;
      this.accumulator = 0;
    }
  }

  getImportedEmitterTargetSize() {
    return Math.max(
      0.75,
      Math.min(
        IMPORTED_EMITTER_TARGET_SIZE,
        this.volumeWorldSize.x * 0.35,
        this.volumeWorldSize.y * 0.3,
        this.volumeWorldSize.z * 0.25,
      ),
    );
  }

  updateDomainBounds() {
    this.domainMinimum.copy(this.volumeWorldSize).multiplyScalar(-0.5).add(this.volumeCenter);
    this.domainMaximum.copy(this.volumeWorldSize).multiplyScalar(0.5).add(this.volumeCenter);
    this.domainBounds.min.copy(this.domainMinimum);
    this.domainBounds.max.copy(this.domainMaximum);
    this.cellWorldSize.set(
      this.volumeWorldSize.x / this.gridX,
      this.volumeWorldSize.y / this.gridY,
      this.volumeWorldSize.z / this.gridZ,
    );
    this.inverseCellSize.set(
      1 / Math.max(this.cellWorldSize.x, 1e-6),
      1 / Math.max(this.cellWorldSize.y, 1e-6),
      1 / Math.max(this.cellWorldSize.z, 1e-6),
    );
    this.inverseCellSizeSquared.copy(this.inverseCellSize).multiply(this.inverseCellSize);
    this.pressureDenominator = 2 * (
      this.inverseCellSizeSquared.x
      + this.inverseCellSizeSquared.y
      + this.inverseCellSizeSquared.z
    );
  }

  applyVolumeShadowCasting() {
    const enabled = resolveVolumeShadowsEnabled(
      this.controlsSnapshot?.volumeShadows,
      this.profile?.shadowsEnabled === true,
    );
    if (this.ownsRenderer && this.renderer?.shadowMap) {
      this.renderer.shadowMap.enabled = enabled;
      this.renderer.shadowMap.transmitted = enabled;
    }
    if (this.studioRoom) this.studioRoom.receiveShadow = enabled;
    if (this.floor) this.floor.receiveShadow = enabled;
    if (this.keyLight) this.keyLight.castShadow = enabled;
    if (this.volumeMesh) this.volumeMesh.receiveShadow = enabled;
    if (this.volumeShadowMesh) {
      this.volumeShadowMesh.castShadow = enabled;
      this.volumeShadowMesh.visible = enabled;
    }
  }

  applyDomainControls(controls, force = false) {
    const domain = sanitizeVolumeDomain(controls);
    const studioScale = sanitizeStudioScale(controls.studioScale);
    const metricKey = [
      domain.width,
      domain.height,
      domain.depth,
      domain.centerX,
      domain.centerY,
      domain.centerZ,
    ].join('|');
    const domainKey = [
      metricKey,
      controls.showDomainBounds ? 1 : 0,
      controls.showFloorGrid ? 1 : 0,
      controls.showWorldAxes ? 1 : 0,
      controls.showEmitterMeshes === false ? 0 : 1,
      controls.showEmitterWireframe === false ? 0 : 1,
      studioScale,
    ].join('|');
    if (!force && domainKey === this.domainStateKey) return false;
    // Look/HQ sides and restoration force a presentation refresh. Only an
    // actual metric change invalidates pressure, curl, collision and floor state.
    const metricChanged = metricKey !== this.domainMetricKey;
    this.domainStateKey = domainKey;
    this.domainMetricKey = metricKey;

    this.volumeWorldSize.set(domain.width, domain.height, domain.depth);
    this.volumeCenter.set(domain.centerX, domain.centerY, domain.centerZ);
    this.volumeDiagonal = domain.diagonal;
    this.domainBottomY = domain.bottomY;
    this.updateDomainBounds();

    if (this.uVolumeWorldSize) this.uVolumeWorldSize.value.copy(this.volumeWorldSize);
    if (this.uVolumeCenter) this.uVolumeCenter.value.copy(this.volumeCenter);
    if (this.uVolumeDiagonal) this.uVolumeDiagonal.value = this.volumeDiagonal;
    if (this.uInverseCellSize) this.uInverseCellSize.value.copy(this.inverseCellSize);
    if (this.uInverseCellSizeSquared) {
      this.uInverseCellSizeSquared.value.copy(this.inverseCellSizeSquared);
    }
    if (this.uPressureDenominator) {
      this.uPressureDenominator.value = this.pressureDenominator;
    }
    const minimumCollisionCellSize = Math.min(
      this.volumeWorldSize.x / this.collisionGridX,
      this.volumeWorldSize.y / this.collisionGridY,
      this.volumeWorldSize.z / this.collisionGridZ,
    );
    if (this.uCollisionMinimumCellSize) {
      this.uCollisionMinimumCellSize.value = minimumCollisionCellSize;
    }
    if (this.uCollisionDistanceBandWorld) {
      this.uCollisionDistanceBandWorld.value = minimumCollisionCellSize
        * Math.max(1, controls.collisionDistanceBand);
    }
    if (metricChanged) {
      this.curlNoiseDirty = true;
      this.domainPressureDirty = true;
      this.markCollisionDirty('domaine physique modifié');
      if (this.floorStain) {
        resetFloorStain(this.floorStain);
        syncFloorStainRgba(this.floorStain);
        if (this.floorStainTexture) this.floorStainTexture.needsUpdate = true;
      }
    }

    for (const mesh of [this.volumeMesh, this.volumeShadowMesh, this.domainBoundsHelper]) {
      if (!mesh) continue;
      mesh.position.copy(this.volumeCenter);
      mesh.scale.copy(this.volumeWorldSize);
      mesh.updateMatrixWorld(true);
    }
    if (this.domainBoundsHelper) {
      this.domainBoundsHelper.visible = Boolean(controls.showDomainBounds);
    }
    if (this.domainFloorGrid) {
      this.domainFloorGrid.visible = Boolean(controls.showFloorGrid);
      this.domainFloorGrid.position.set(
        this.volumeCenter.x,
        this.domainBottomY + 0.02,
        this.volumeCenter.z,
      );
      // GridHelper is unit-sized at creation; scale to domain XZ footprint.
      const span = Math.max(this.volumeWorldSize.x, this.volumeWorldSize.z, 1);
      const base = this.domainFloorGrid.userData.baseSpan ?? span;
      this.domainFloorGrid.userData.baseSpan = base;
      const scale = span / Math.max(base, 1e-6);
      this.domainFloorGrid.scale.set(scale, 1, scale);
    }
    if (this.worldAxesHelper) {
      const axisLength = Math.min(
        4,
        Math.max(
          1.25,
          Math.min(this.volumeWorldSize.x, this.volumeWorldSize.y, this.volumeWorldSize.z) * 0.28,
        ),
      );
      this.worldAxesHelper.visible = Boolean(controls.showWorldAxes);
      this.worldAxesHelper.position.set(
        this.volumeCenter.x,
        this.domainBottomY + 0.03,
        this.volumeCenter.z,
      );
      this.worldAxesHelper.scale.setScalar(axisLength);
      this.worldAxesHelper.updateMatrixWorld(true);
    }
    // Keep the light-reactive room fitted around the domain shell.
    if (this.studioRoom) {
      this.studioRoom.position.copy(this.volumeCenter);
    }
    if (this.floor) {
      this.floor.position.set(
        this.volumeCenter.x,
        this.domainBottomY + 0.01,
        this.volumeCenter.z,
      );
    }
    applyStudioBackdropScale(this, studioScale);
    this.syncEmitterPresentation?.();

    if (this.keyLight) {
      this.keyLight.position.set(
        this.volumeCenter.x - this.volumeWorldSize.x * 0.375,
        this.volumeCenter.y + this.volumeWorldSize.y * 0.75,
        this.volumeCenter.z + this.volumeWorldSize.z * 0.375,
      );
      this.keyLight.target.position.set(
        this.volumeCenter.x + this.volumeWorldSize.x * 0.08,
        this.domainBottomY,
        this.volumeCenter.z,
      );
      this.keyLight.shadow.camera.far = Math.max(30, this.volumeDiagonal * 2.5);
      this.keyLight.target.updateMatrixWorld(true);
      this.keyLight.updateMatrixWorld(true);
      this.uKeyLightPosition?.value.copy(this.keyLight.position);
    }

    // Forced Look refreshes apply both sides while the admitted camera is frozen.
    // OrbitControls.update() still consumes damping when enabled=false.
    if ((force || metricChanged) && this.orbitControls && this.camera && !this.lookComparisonCaptureInProgress) {
      const homeHint = {
        centerX: domain.centerX,
        centerZ: domain.centerZ,
        bottomY: domain.bottomY,
        height: domain.height,
        width: domain.width,
        depth: domain.depth,
      };
      this.cameraNavigator?.setHomeDomain(homeHint);
      this.syncCameraHomeEmitter();
      this.orbitControls.maxDistance = Math.max(16, this.volumeDiagonal * 1.75);
      this.orbitControls.minDistance = DEFAULT_VOLUME_CAMERA.minDistance;
      // Full domain-aware home once at boot. Later domain tweaks must not yank
      // the camera (felt like "push back" / framing at the flame tip).
      if (!this.cameraHomePoseApplied && this.cameraNavigator) {
        this.cameraNavigator.resetPose(this.camera, this.orbitControls);
        this.cameraHomePoseApplied = true;
      }
      if (this.ownsRenderer) this.clampCameraAboveGround();
      if (this.ownsRenderer) this.orbitControls.update();
    }

    this.clampAllEmittersToDomain();
    return true;
  }

  clampEmitterRecordToDomain(record) {
    if (!record?.root || !this.domainBounds) return false;
    record.root.updateMatrixWorld(true);
    record.worldBounds.setFromObject(record.root);
    if (record.worldBounds.isEmpty()) return false;

    const correction = this.domainCorrection.set(0, 0, 0);
    const margin = 0.08;
    const minimumX = this.domainMinimum.x + margin;
    const maximumX = this.domainMaximum.x - margin;
    const minimumY = this.domainMinimum.y + margin;
    const maximumY = this.domainMaximum.y - margin;
    const minimumZ = this.domainMinimum.z + margin;
    const maximumZ = this.domainMaximum.z - margin;

    if (record.worldBounds.min.x < minimumX) {
      correction.x += minimumX - record.worldBounds.min.x;
    } else if (record.worldBounds.max.x > maximumX) {
      correction.x -= record.worldBounds.max.x - maximumX;
    }
    if (record.worldBounds.min.y < minimumY) {
      correction.y += minimumY - record.worldBounds.min.y;
    } else if (record.worldBounds.max.y > maximumY) {
      correction.y -= record.worldBounds.max.y - maximumY;
    }
    if (record.worldBounds.min.z < minimumZ) {
      correction.z += minimumZ - record.worldBounds.min.z;
    } else if (record.worldBounds.max.z > maximumZ) {
      correction.z -= record.worldBounds.max.z - maximumZ;
    }

    if (correction.lengthSq() <= 1e-12) return false;
    record.root.position.add(correction);
    record.root.updateMatrixWorld(true);
    this.updateEmitterSpatialMetadata(record);
    this.updateEmitterUniforms(record);
    return true;
  }

  clampAllEmittersToDomain() {
    let changed = false;
    for (const record of this.emitters.values()) {
      changed = this.clampEmitterRecordToDomain(record) || changed;
    }
    return changed;
  }

  createInteractions() {
    this.rebuildDragControls();
  }

  isSelectedRigidCollisionRecord(record) {
    const controls = this.controlsSnapshot;
    return Boolean(
      record
      && controls?.collisionsEnabled
      && controls.collisionMotionMode === 'selected-rigid'
      && controls.collisionSourceMode === 'selected-emitter'
      && this.selectedEmitterId === record.id
      && this.collisionStatus === 'ready'
      && this.collisionMotionReference?.emitterId === record.id,
    );
  }

  rebuildDragControls() {
    safeDispose(this.dragControls);
    this.dragControls = undefined;
    if (this.sharedContext) return;
    const record = this.selectedEmitterId
      ? this.emitters.get(this.selectedEmitterId)
      : null;
    if (!record?.root || !this.camera || !this.canvas) return;

    this.dragControls = new DragControls([record.root], this.camera, this.canvas);
    this.dragControls.enabled = this.scriptedRigidMotion === null;
    this.dragControls.recursive = true;
    this.dragControls.transformGroup = true;
    this.dragControls.rotateSpeed = this.isSelectedRigidCollisionRecord(record) ? 1 : 0;
    this.dragControls.addEventListener('dragstart', () => {
      this.onEmitterTransformStart?.(record.id);
      this.draggedEmitterId = record.id;
      const rigidMotionActive = this.isSelectedRigidCollisionRecord(record);
      if (this.controlsSnapshot.collisionsEnabled && !rigidMotionActive) {
        this.collisionStatus = 'dirty';
        this.syncCollisionUniform();
      } else if (rigidMotionActive) {
        // The reference voxel field remains valid under translation/rotation.
        // Clear pressure once so the first moving-wall solve does not inherit a
        // warm start built for a distant pose.
        this.domainPressureDirty = true;
      }
      this.orbitControls.enabled = false;
    });
    this.dragControls.addEventListener('drag', () => {
      if (!this.emitters.has(record.id)) return;
      // Default DCC-style move: keep the emitter on the domain floor. Free
      // vertical motion is reserved for selected-rigid wall tests.
      if (!this.isSelectedRigidCollisionRecord(record)) {
        this.snapEmitterRootToGround?.(record);
      }
      record.root.updateMatrixWorld(true);
      this.clampEmitterRecordToDomain(record);
      // Clamp may lift Y — re-pin unless rigid.
      if (!this.isSelectedRigidCollisionRecord(record)) {
        this.snapEmitterRootToGround?.(record);
        record.root.updateMatrixWorld(true);
      }
      this.updateEmitterSpatialMetadata(record);
      this.updateEmitterUniforms(record);
      if (this.isSelectedRigidCollisionRecord(record)) {
        // Update the warp for diagnostics/rendering without consuming the pose
        // delta that the next simulation substep must convert into wall speed.
        this.updateCollisionMotionUniforms(0);
      }
    });
    this.dragControls.addEventListener('dragend', () => {
      const rigidMotionActive = this.isSelectedRigidCollisionRecord(record);
      if (!rigidMotionActive) {
        this.snapEmitterRootToGround?.(record);
        record.root.updateMatrixWorld(true);
        this.clampEmitterRecordToDomain(record);
        this.snapEmitterRootToGround?.(record);
      }
      this.draggedEmitterId = null;
      this.orbitControls.enabled = true;
      if (rigidMotionActive) {
        this.updateCollisionMotionUniforms(0);
        this.domainPressureDirty = true;
        this.onStatus?.('Solide rigide déplacé · champ de référence conservé.');
      } else {
        this.markCollisionDirty('déplacement manuel terminé', 40);
        this.onStatus?.('Émetteur déplacé sur le plancher (Y verrouillé).');
      }
      this.emitEmitterInfo();
    });
  }

  clampCameraAboveGround() {
    if (!this.camera || !this.orbitControls) return false;
    const floorY = (Number.isFinite(this.domainBottomY) ? this.domainBottomY : 0) + 0.12;
    let changed = false;
    if (this.camera.position.y < floorY) {
      this.camera.position.y = floorY;
      changed = true;
    }
    if (this.orbitControls.target.y < floorY) {
      this.orbitControls.target.y = floorY;
      changed = true;
    }
    return changed;
  }

  /**
   * Push the selected emitter's cached AABB into the navigator.
   * Reuses spatial metadata already maintained for drag/metrics — no extra
   * setFromObject on the Home click when the pose is stable.
   */
  syncCameraHomeEmitter() {
    if (!this.cameraNavigator) return false;
    const selected = this.selectedEmitterId
      ? this.emitters.get(this.selectedEmitterId)
      : null;
    if (selected) this.updateEmitterSpatialMetadata(selected);
    const size = selected?.worldBoundsSize;
    const center = selected?.worldBoundsCenter;
    if (
      !selected
      || !size
      || !center
      || !Number.isFinite(size.x)
      || Math.max(size.x, size.y, size.z) <= 1e-3
    ) {
      this.cameraNavigator.setHomeEmitter(null);
      return false;
    }
    this.cameraNavigator.setHomeEmitter({
      centerX: center.x,
      centerY: center.y,
      centerZ: center.z,
      sizeX: size.x,
      sizeY: size.y,
      sizeZ: size.z,
    });
    return true;
  }

  getCameraPose() {
    if (!this.camera || !this.orbitControls) return null;
    return {
      position: [
        this.camera.position.x,
        this.camera.position.y,
        this.camera.position.z,
      ],
      target: [
        this.orbitControls.target.x,
        this.orbitControls.target.y,
        this.orbitControls.target.z,
      ],
      fov: this.camera.fov,
      freeFly: Boolean(this.cameraNavigator?.freeFly),
    };
  }

  getLookComparisonView() {
    if (!this.camera || !this.orbitControls) return null;
    return {
      canvas: {
        width: Math.max(1, this.canvasWidth || this.canvas.width || 1),
        height: Math.max(1, this.canvasHeight || this.canvas.height || 1),
        devicePixelRatio: typeof window === 'undefined' ? 1 : (window.devicePixelRatio || 1),
      },
      camera: {
        position: [
          this.camera.position.x,
          this.camera.position.y,
          this.camera.position.z,
        ],
        target: [
          this.orbitControls.target.x,
          this.orbitControls.target.y,
          this.orbitControls.target.z,
        ],
        projection: 'perspective',
        fovOrSize: this.camera.fov,
        near: this.camera.near,
        far: this.camera.far,
      },
      collisionStatus: this.collisionStatus ?? 'disabled',
      simulationTime: this.simulationTime,
    };
  }

  panCameraByViewportDelta(deltaX, deltaY, viewportHeight) {
    if (!this.camera || !this.orbitControls || !this.cameraNavigator) return false;
    const changed = this.cameraNavigator.panByPixels(
      deltaX,
      deltaY,
      viewportHeight,
      this.camera,
      this.orbitControls,
    );
    if (!changed) return false;
    this.clampCameraAboveGround();
    this.orbitControls.update();
    return true;
  }

  applyCameraPose(pose) {
    if (!this.camera || !this.orbitControls || !pose) return false;
    const position = pose.position;
    const target = pose.target;
    if (!Array.isArray(position) || position.length !== 3) return false;
    if (!Array.isArray(target) || target.length !== 3) return false;
    if (!position.every(Number.isFinite) || !target.every(Number.isFinite)) return false;
    this.camera.position.set(position[0], position[1], position[2]);
    if (Number.isFinite(pose.fov)) {
      this.camera.fov = Math.max(12, Math.min(90, pose.fov));
      this.camera.updateProjectionMatrix();
    }
    this.orbitControls.target.set(target[0], target[1], target[2]);
    if (this.cameraNavigator) this.cameraNavigator.freeFly = pose.freeFly === true;
    this.clampCameraAboveGround();
    this.orbitControls.update();
    return true;
  }

  resetCameraPose() {
    if (!this.camera || !this.orbitControls || !this.cameraNavigator) return false;
    this.syncCameraHomeEmitter();
    this.cameraNavigator.resetPose(this.camera, this.orbitControls);
    this.clampCameraAboveGround();
    this.orbitControls.update();
    return true;
  }

  toggleCameraFreeFly() {
    if (!this.cameraNavigator) return false;
    this.cameraNavigator.freeFly = !this.cameraNavigator.freeFly;
    return this.cameraNavigator.freeFly;
  }

  setCameraFreeFly(enabled) {
    if (!this.cameraNavigator) return false;
    this.cameraNavigator.freeFly = Boolean(enabled);
    return this.cameraNavigator.freeFly;
  }

  isCameraFreeFly() {
    return Boolean(this.cameraNavigator?.freeFly);
  }

  /**
   * Soft-follow selected emitter with the orbit pivot. Keeps camera offset so
   * mouse orbit framing is preserved. Skipped in free-fly or while dragging.
   */
  updateCameraFollowEmitter(controls, deltaSeconds) {
    if (!controls?.cameraFollowEmitter || !this.orbitControls || !this.camera) return false;
    if (this.cameraNavigator?.freeFly) return false;
    if (this.draggedEmitterId) return false;
    if (this.cameraNavigator?.active) return false;
    const record = this.selectedEmitterId
      ? this.emitters.get(this.selectedEmitterId)
      : null;
    if (!record) return false;
    const center = record.worldCenter ?? record.worldBoundsCenter;
    if (!center) return false;
    const size = record.worldBoundsSize ?? record.localSize;
    const rawY = size?.y ?? 0;
    const characteristic = Math.max(size?.x ?? 0, rawY, size?.z ?? 0, 0.2);
    const sizeY = rawY > 0.05 ? rawY : characteristic;
    const anchor = controls.cameraFollowAnchor === 'tip' ? 'tip' : 'base';
    const desired = emitterFollowTarget(
      center,
      sizeY,
      this.cameraFollowScratch,
      anchor,
      characteristic,
    );
    const floorY = (Number.isFinite(this.domainBottomY) ? this.domainBottomY : 0) + 0.12;
    if (desired.y < floorY) desired.y = floorY;
    const lift = emitterFollowLift(sizeY, characteristic);
    const reducedMotion = prefersReducedMotion();
    return followOrbitTarget(
      this.camera.position,
      this.orbitControls.target,
      desired,
      deltaSeconds,
      reducedMotion ? Number.POSITIVE_INFINITY : followOrbitResponsiveness(characteristic),
      Math.min(followOrbitDeadZone(characteristic), lift * 0.22),
    );
  }

  /** G4 — orbit inertia follows the OS reduced-motion flag, including mid-session toggles. */
  syncOrbitDampingToMotionPreference() {
    if (!this.orbitControls) return;
    const reduced = prefersReducedMotion();
    const enable = !reduced;
    if (this.orbitControls.enableDamping === enable) return;
    this.orbitControls.enableDamping = enable;
    this.orbitControls.dampingFactor = reduced ? 0 : DEFAULT_VOLUME_CAMERA.dampingFactor;
    if (this.renderPipeline) this.rebuildPostProcessing();
  }

  createResizeObserver() {
    const resize = () => {
      if (this.disposed) return;
      const rectangle = this.canvas.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rectangle.width));
      const height = Math.max(1, Math.floor(rectangle.height));
      if (this.lookComparisonCaptureInProgress || this.lookComparisonEngineLock) {
        if (width !== this.canvasWidth || height !== this.canvasHeight) {
          this.lookComparisonInvalidated = 'resize';
          void this.lookComparisonFrameDriver?.cancelFrame(new Error('Comparaison invalidée (resize).'));
          this.lookComparisonPendingResize = { width, height };
        }
        return;
      }
      this.applyViewportSize(width, height);
    };
    this.resizeObserver = new ResizeObserver(resize);
    this.resizeObserver.observe(this.canvas);
    resize();
  }

  applyViewportSize(width, height, { record = true } = {}) {
    const previousSize = this.canvasWidth > 0 && this.canvasHeight > 0
      ? `${this.canvasWidth}×${this.canvasHeight}`
      : null;
    if (record && (width !== this.canvasWidth || height !== this.canvasHeight)) {
      this.gpuResources.recordResize(previousSize
        ? `viewport ${previousSize} → ${width}×${height}`
        : `initialisation viewport ${width}×${height}`);
    }
    this.canvasWidth = width;
    this.canvasHeight = height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  applyLookComparisonPendingResize() {
    const pending = this.lookComparisonPendingResize;
    this.lookComparisonPendingResize = null;
    if (!pending || this.disposed || this.gpuDeviceLost) return;
    this.applyViewportSize(pending.width, pending.height);
  }

  applyControls(controls, forcePostProcessing = false) {
    const controlsChanged = forcePostProcessing || controls !== this.lastControlsReference;
    if (controlsChanged) {
      const lightPlacementChanged = (this.controlsSnapshot?.flickerAmount ?? 0) !== (controls.flickerAmount ?? 0);
      this.lastControlsReference = controls;
      this.controlsSnapshot = { ...controls };
      if (lightPlacementChanged) {
        for (const record of this.emitters.values()) record.spatialMetadataReady = false;
      }
      setAuthoredFlowForces(this, controls.flowForces);
      this.applyDomainControls(controls, forcePostProcessing);
    this.uSurfaceJitter.value = Math.max(0, controls.surfaceJitter);
    this.uSurfaceNormalOffset.value = controls.surfaceNormalOffset;
    this.uBuoyancy.value = controls.buoyancy;
    this.uWeight.value = controls.smokeWeight;
    this.uTurbulenceDecay.value = controls.turbulenceDecay;
    this.uVorticityConfinement.value = THREE.MathUtils.clamp(
      controls.vorticityConfinement ?? 0,
      0,
      1,
    );
    if (Math.abs(controls.turbulenceFrequency - this.curlNoiseFrequency) > 1e-6) {
      this.curlNoiseFrequency = controls.turbulenceFrequency;
      this.uTurbFrequency.value = controls.turbulenceFrequency;
      this.curlNoiseDirty = true;
    }
    this.uVelDamping.value = controls.velocityDamping;
    this.uDissipation.value = controls.smokeLifespan >= 100
      ? 0
      : 1 / Math.max(0.1, controls.smokeLifespan);
    this.uCooling.value = 1 / Math.max(0.1, controls.fireLifespan);
    this.uCollisionSlip.value = THREE.MathUtils.clamp(controls.collisionSlip, 0, 1);
    this.uCollisionPushOut.value = THREE.MathUtils.clamp(controls.collisionPushOut, 0, 2);
    this.uCollisionMinimumFluidFraction.value = THREE.MathUtils.clamp(
      controls.collisionMinimumFluidFraction,
      0.02,
      0.5,
    );
    this.uCollisionSmallCellRedistributionStrength.value = THREE.MathUtils.clamp(
      controls.collisionSmallCellRedistributionStrength,
      0,
      1,
    );
    this.syncSmallCellStabilizationUniforms();
    this.uCollisionSmallCellMinimumOpenFace.value = THREE.MathUtils.clamp(
      controls.collisionSmallCellMinimumOpenFace,
      0,
      1,
    );
    this.uCollisionWallCoupling.value = THREE.MathUtils.clamp(
      controls.collisionWallCoupling,
      0,
      1,
    );
    const minimumCollisionCellSize = Math.min(
      this.volumeWorldSize.x / this.collisionGridX,
      this.volumeWorldSize.y / this.collisionGridY,
      this.volumeWorldSize.z / this.collisionGridZ,
    );
    this.uCollisionMinimumCellSize.value = minimumCollisionCellSize;
    this.uCollisionDistanceBandWorld.value = minimumCollisionCellSize
      * Math.max(1, controls.collisionDistanceBand);
    const collisionControlKey = [
      controls.collisionsEnabled ? 1 : 0,
      controls.collisionSourceMode,
      controls.collisionFillMode,
      Math.round(controls.collisionShellThickness),
      Math.round(controls.collisionClosingIterations),
      Math.round(controls.collisionMinimumComponentVoxels),
      Math.round(controls.collisionDistanceBand),
      controls.collisionFaceApertureMode,
      Math.round(controls.collisionFaceApertureSupersample),
      controls.collisionMotionMode,
    ].join('|');
    if (collisionControlKey !== this.collisionControlKey) {
      this.collisionControlKey = collisionControlKey;
      if (controls.collisionsEnabled) {
        this.markCollisionDirty('paramètres de collision modifiés');
      } else {
        this.resetSolidField('disabled');
      }
    } else {
      this.syncCollisionUniform();
    }
    if (this.dragControls) {
      const selectedRecord = this.selectedEmitterId
        ? this.emitters.get(this.selectedEmitterId)
        : null;
      this.dragControls.rotateSpeed = this.isSelectedRigidCollisionRecord(selectedRecord) ? 1 : 0;
    }
    this.uFireIntensity.value = controls.fireIntensity;
    this.uVolumeEmissionGain.value = sanitizeVolumeEmissionGain(controls.volumeEmissionGain);
    const flameColor = sanitizeFlameColorControls(controls);
    this.uFlameDetail.value = sanitizeFlameDetail(controls.flameDetail);
    this.uEmissionGamma.value = flameColor.emissionGamma;
    this.uFlameBlueStrength.value = flameColor.flameBlueStrength;
    this.uSootStrength.value = flameColor.sootStrength;
    this.uSootAbsorption.value = flameColor.sootStrength * FLAME_SOOT_ABSORPTION;
    this.uFireGlowSpread.value = controls.glowSpread;
    this.uShadowAbsorption.value = controls.shadowAbsorption;
    this.uShadowAmbient.value = controls.shadowAmbient;
    this.uAsymmetry.value = controls.asymmetry;
    this.uPowderStrength.value = controls.powderStrength;
    this.uMultiScattering.value = controls.multiScattering;
    this.uSaturation.value = controls.saturation;
    this.uToneContrast.value = toneLutContrast(controls.toneLut);
    this.uToneLift.value = toneLutLift(controls.toneLut);
    this.uSlicePosition.value = THREE.MathUtils.clamp(controls.slicePosition, 0, 1);
    this.uDiagnosticGain.value = Math.max(0.01, controls.diagnosticGain);
    this.uVolumeEdgeSoftness.value = THREE.MathUtils.clamp(
      0.065 - (controls.renderScale ?? 0.58) * 0.04,
      0.025,
      0.055,
    );
    this.uFireHue.value = THREE.MathUtils.degToRad(controls.fireHue);
    this.uFireBlackbodyMix.value = controls.fireColorMode === 'blackbody' ? 1 : 0;
    this.uFireBlackbodyTemperature.value = THREE.MathUtils.clamp(
      controls.blackbodyTemperatureK ?? 1900,
      1_200,
      4_500,
    );
    this.uFireStartColor.value.set(controls.fireStartColor);
    this.uFireMidColor.value.set(controls.fireMidColor);
    this.uFireEndColor.value.set(controls.fireEndColor);

    if (this.ownsRenderer) {
    this.renderer.toneMapping = controls.debugView === 'beauty'
      ? (sanitizeToneMapper(controls.toneMapper) === 'agx' ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping)
      : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = controls.debugView === 'beauty'
      ? controls.exposure
      : 1;
    }
    }
    if (controls.embers > 0 || this.interactionParticlePool?.ambientCount || this.ambientEmberStates.size) this.configureAmbientEmbers(controls);
    // Hybrid CPU controller: ease GPU cost from previous-frame telemetry.
    this.applyHybridBudget(controls);
    // Hybrid state may change even when React keeps the same controls object.
    const denoiseBoost = controls.denoise && this.adaptiveRayActive
      ? Math.min(1, controls.denoiseStrength * 1.12 + 0.03)
      : controls.denoiseStrength;
    this.uDenoiseStrength.value = denoiseBoost;
    const effectiveScale = quantizeHybridRenderScale(
      this.hybridBudget?.effectiveRenderScale ?? controls.renderScale,
      controls.renderScale,
    );
    const requestedScaleChanged = controls.renderScale !== this.lastRequestedRenderScale;
    this.lastRequestedRenderScale = controls.renderScale;
    // Hysteresis: hybrid easing may oscillate between adjacent 1/16 steps,
    // and every applied change resizes the volume render target. Forced
    // rebuilds and explicit user changes still apply immediately.
    if (shouldApplyHybridRenderScale({
      nextScale: effectiveScale,
      appliedScale: this.lastEffectiveRenderScale,
      forced: forcePostProcessing,
      requestedScaleChanged,
      nowMs: performance.now(),
      lastAppliedAtMs: this.lastRenderScaleAppliedAt,
    })) {
      const previousScale = this.lastEffectiveRenderScale;
      this.gpuResources.recordResize(
        `volumePass scale ${Number(previousScale ?? 0).toFixed(4)} → ${effectiveScale.toFixed(4)}`,
      );
      this.volumePass.setResolutionScale(effectiveScale);
      this.lastEffectiveRenderScale = effectiveScale;
      this.lastRenderScaleAppliedAt = performance.now();
    }
    if (controlsChanged) {
      this.keyLight.intensity = controls.keyLightIntensity;
      applyStudioSurfaceFill(this.ambientLight, this.hemiLight, Boolean(this.environmentTarget), controls.studioAmbient);
      if (this.ownsRenderer) this.scene.environmentIntensity = (this.environmentTarget ? .78 : 1) * sanitizeStudioAmbient(controls.studioAmbient);
      this.applyVolumeShadowCasting();

    // Skip emissive mesh polish when selection/emissive/emission/visibility unchanged.
    const meshLookKey = [
      this.selectedEmitterId ?? '',
      controls.teapotEmissive.toFixed(3),
      controls.emissionEnabled ? 1 : 0,
      controls.showEmitterMeshes === false ? 0 : 1,
      controls.showEmitterWireframe === false ? 0 : 1,
    ].join('|');
    if (forcePostProcessing || meshLookKey !== this.lastMeshLookKey) {
      this.lastMeshLookKey = meshLookKey;
      for (const record of this.emitters.values()) {
        const woodGain = record.settings.woodVfxSource
          ? Math.max(0, ...(record.woodVfxState?.gains ?? [])) : 1;
        const activity = controls.emissionEnabled ? record.envelope * woodGain : 0;
        const selected = record.id === this.selectedEmitterId;
        for (const material of record.emissiveMaterials) {
          // Readable albedo so max/add volume composite does not erase the mesh.
          // Keep in lockstep with the per-frame loop (théière en feu).
          const baseEmissive = 0.32 + controls.teapotEmissive * (0.4 + activity * 0.9);
          material.emissiveIntensity = baseEmissive;
          if ('color' in material && material.color) {
            material.color.setHex(selected ? 0xd4c4b0 : 0xb8a898);
          }
          if ('emissive' in material && material.emissive) {
            material.emissive.setHex(
              activity > 0.05
                ? (selected ? 0xff7a28 : 0xe06018)
                : (selected ? 0x5a4030 : 0x3a2210),
            );
          }
        }
      }
      this.syncEmitterPresentation?.();
    }
    // While the animation loop is running, updateTemporalUniforms refreshes
    // emitter matrices / uniforms every simulated step. Rebuilding them here
    // every frame doubled CPU work for static ground flames. Refresh only when
    // the master emission switch changes, or when called outside the loop
    // (forcePostProcessing / not running — restore, import, quality change).
    const emissionKey = controls.emissionEnabled ? 1 : 0;
    const needEmitterUniformRefresh = forcePostProcessing
      || !this.running
      || emissionKey !== this.lastEmissionEnabledKey;
    this.lastEmissionEnabledKey = emissionKey;
    if (needEmitterUniformRefresh) {
      this.updateAllEmitterUniforms();
    }

    this.rebuildPostProcessing(forcePostProcessing);
    if (this.bloomPass) {
      this.bloomPass.threshold.value = controls.bloomThreshold;
      this.bloomPass.strength.value = controls.bloomStrength;
      this.bloomPass.radius.value = controls.bloomRadius;
    }
    }
  }

  updateTemporalUniforms(time) {
    syncSteamAppearance(this,time);
    this.uTime.value = time % 1000;
    for (const record of this.emitters.values()) {
      // Global autoRotateEmitter is the campaign/UI kill switch. Per-emitter
      // settings alone used to keep spinning at 0.25 rad/s even when a campaign
      // forced autoRotateEmitter=false, overwriting scripted trajectories and
      // injecting a constant wall angular velocity into diagnostics.
      const scriptedOwnsPose = this.scriptedRigidMotion?.emitterId === record.id;
      const automaticRotationAllowed = Boolean(this.controlsSnapshot?.autoRotateEmitter)
        && record.settings.autoRotate
        && !scriptedOwnsPose
        && this.draggedEmitterId !== record.id
        && (
          !this.controlsSnapshot.collisionsEnabled
          || this.isSelectedRigidCollisionRecord(record)
        );
      if (automaticRotationAllowed) {
        record.root.rotation.y = time * 0.25 + record.slot * 0.47;
      }
      record.root.updateMatrixWorld(true);
      if (automaticRotationAllowed) this.clampEmitterRecordToDomain(record);
      this.updateEmitterSpatialMetadata(record);
      this.updateEmitterUniforms(record);
    }
    if(this.directionalSourceSlots)syncDirectionalSources(this,time);
  }

  /**
   * Hybrid CPU→GPU budget: previous-frame CPU + GPU timestamps drive eased
   * ray / pressure / scale / substep caps. Never mutates user controls.
   */
  applyHybridBudget(controls) {
    const gpuSampleCount = Math.max(
      this.gpuComputeSamples.length,
      this.gpuRenderSamples.length,
    );
    const gpuSignal = selectHybridGpuTimingSignal({
      status: this.gpuTimingStatus,
      sampleCount: gpuSampleCount,
      computeP95Ms: percentile(this.gpuComputeSamples, 0.95),
      renderP95Ms: percentile(this.gpuRenderSamples, 0.95),
      computeLatestMs: this.lastGpuComputeMs,
      renderLatestMs: this.lastGpuRenderMs,
    });
    const next = updateHybridBudget(this.hybridBudget ?? null, {
      policy: this.hybridPolicyOverride ?? controls?.qualityPolicy ?? 'auto',
      allowSimulationAdaptation: controls?.adaptiveSimulationQuality === true,
      simulationQuality: controls?.simulationQuality ?? 1,
      raySteps: controls?.raySteps ?? 22,
      pressureIterations: controls?.pressureIterations ?? 2,
      renderScale: controls?.renderScale ?? 0.58,
      maxSubstepsCap: hybridSubstepCapForProfile(this.profile, MAX_SIMULATION_STEPS),
      fps: this.latestMetrics?.fps,
      frameCpuMs: this.lastFrameCpuMs,
      simulationCpuMs: this.lastSimulationCpuMs,
      gpuTimingStatus: gpuSignal.status,
      gpuComputeMs: gpuSignal.computeMs,
      gpuRenderMs: gpuSignal.renderMs,
      overloadFrames: this.overloadFrames,
      droppedSimulationSeconds: this.droppedSimulationSeconds,
      substeps: this.lastSubsteps,
      emittedSampleWork: this.lastEmittedSampleWork,
      activeEmitterSlots: this.lastActiveEmitterSlots,
    });
    this.hybridBudget = next;
    this.lastEffectiveRaySteps = next.effectiveRaySteps;
    this.adaptiveRayActive = next.adaptiveRayActive
      || next.adaptivePressureActive
      || next.adaptiveScaleActive
      || next.adaptiveSubstepsActive;
    if (this.volumeMaterial) {
      this.volumeMaterial.steps = next.effectiveRaySteps;
    }
    if (this.volumeShadowMesh?.material) {
      this.volumeShadowMesh.material.steps = Math.max(
        8,
        Math.round(next.effectiveRaySteps * 0.5),
      );
    }
    // Adaptive empty-space gates: no extra dispatch, uniform-only update.
    if (this.uEmptySpaceDensityScatter && this.uEmptySpaceDensityEmissive) {
      const emptySpace = emptySpaceThresholdsForHybrid(
        next.mode,
        this.profile.cheapVolumeSampling,
      );
      this.uEmptySpaceDensityDetail.value = emptySpace.densityDetail;
      this.uEmptySpaceDensityScatter.value = emptySpace.densityScatter;
      this.uEmptySpaceDensityEmissive.value = emptySpace.densityEmissive;
      if (this.uCoarseEmptyThreshold) {
        this.uCoarseEmptyThreshold.value = coarseEmptyRejectThreshold(
          emptySpace.densityDetail,
        );
      }
    }
    return next;
  }

  buildGpuPassCaptureContext() {
    const controls = this.controlsSnapshot;
    const pressureIterations = this.hybridBudget?.effectivePressureIterations
      ?? evenPressureIterations(controls?.pressureIterations ?? 2);
    return {
      quality: this.quality,
      grid: [this.gridX, this.gridY, this.gridZ],
      pressureIterations: Math.round(controls?.pressureIterations ?? pressureIterations),
      effectivePressureIterations: pressureIterations,
      substepsInFrame: this.lastSubsteps,
      hybridMode: this.hybridBudget?.mode ?? 'balanced',
      hybridQualityRetention: this.hybridBudget?.qualityRetention ?? 1,
      emissionEnabled: Boolean(controls?.emissionEnabled),
      emittedSampleWork: this.lastEmittedSampleWork,
      activeEmitterSlots: this.lastActiveEmitterSlots,
      raySteps: Math.round(controls?.raySteps ?? this.lastEffectiveRaySteps),
      effectiveRaySteps: this.lastEffectiveRaySteps,
      renderScale: controls?.renderScale ?? this.lastEffectiveRenderScale,
      effectiveRenderScale: this.hybridBudget?.effectiveRenderScale
        ?? controls?.renderScale
        ?? this.lastEffectiveRenderScale,
      canvasWidth: this.canvasWidth,
      canvasHeight: this.canvasHeight,
      pixelRatio: this.renderer.getPixelRatio?.()
        ?? Math.min(window.devicePixelRatio || 1, this.profile.maxPixelRatio),
      adapterVendor: this.capabilities.adapterVendor ?? null,
      adapterArchitecture: this.capabilities.adapterArchitecture ?? null,
      adapterDevice: this.capabilities.adapterDevice ?? null,
    };
  }

  /**
   * User-triggered compute-group capture. Optional multi-sample median (default 1).
   * @param {{ sampleCount?: number }} [options]
   */
  captureGpuPassProfile(options = {}) {
    this.assertAlive();
    if (this.lookComparisonCaptureInProgress || this.lookComparisonEngineLock) {
      return Promise.reject(new Error('Une comparaison look A/B Volume3D est déjà en cours.'));
    }
    if (!this.capabilities.timestampQuery) {
      return Promise.reject(new Error(
        'La capture par passes exige timestamp-query sur cet adaptateur.',
      ));
    }
    if (!getThreeTimestampBackend(this.renderer)) {
      return Promise.reject(new Error(
        'API de timestamp par groupe absente du backend Three r185 actif.',
      ));
    }
    if (this.suspended) {
      return Promise.reject(new Error('La capture GPU est indisponible dans un onglet suspendu.'));
    }
    if (this.controlsSnapshot?.paused || (this.controlsSnapshot?.simulationSpeed ?? 0) <= 0) {
      return Promise.reject(new Error('Reprendre la simulation avant de capturer les passes GPU.'));
    }
    if (this.gpuPassCapturePromise) return this.gpuPassCapturePromise;

    const sampleCount = clampGpuPassSampleCount(options.sampleCount ?? 1);
    const trackedPromise = (sampleCount <= 1
      ? this.captureGpuPassProfileOnce()
      : this.captureGpuPassProfileMedian(sampleCount)
    ).finally(() => {
      if (this.gpuPassCapturePromise === trackedPromise) {
        this.gpuPassCapturePromise = null;
      }
    });
    this.gpuPassCapturePromise = trackedPromise;
    return trackedPromise;
  }

  /**
   * Median of N independent single-substep captures (each still split-submit).
   * @param {number} sampleCount
   */
  async captureGpuPassProfileMedian(sampleCount = GPU_PASS_PROFILE_DEFAULT_SAMPLE_COUNT) {
    const count = clampGpuPassSampleCount(sampleCount);
    const samples = [];
    for (let index = 0; index < count; index += 1) {
      // Sequential: each sample waits for a real simulation substep + resolve.
      samples.push(await this.captureGpuPassProfileOnce());
    }
    return aggregateGpuPassProfileSamples(samples);
  }

  /** Capture one simulation substep with split timestamped compute groups. */
  captureGpuPassProfileOnce() {
    this.assertAlive();
    if (this.disposed) {
      return Promise.reject(new Error('Capture GPU annulée : runtime détruit.'));
    }
    if (this.controlsSnapshot?.paused || (this.controlsSnapshot?.simulationSpeed ?? 0) <= 0) {
      return Promise.reject(new Error('Reprendre la simulation avant de capturer les passes GPU.'));
    }

    let request;
    const promise = new Promise((resolve, reject) => {
      request = { resolve, reject, timeoutId: 0 };
    });
    request.timeoutId = setTimeout(() => {
      const isPending = this.pendingGpuPassCapture === request;
      const isActive = this.activeGpuPassCapture?.request === request;
      if (!isPending && !isActive) return;
      if (isPending) this.pendingGpuPassCapture = null;
      if (isActive) this.activeGpuPassCapture = null;
      request.reject(new Error('La capture GPU n’a pas produit de sous-pas dans le délai imparti.'));
    }, 10_000);
    this.pendingGpuPassCapture = request;
    return promise;
  }

  finalizeGpuPassCapture() {
    const capture = this.activeGpuPassCapture;
    if (!capture || capture.resolving || this.disposed) return false;
    const backend = getThreeTimestampBackend(this.renderer);
    if (!backend) {
      this.activeGpuPassCapture = null;
      clearTimeout(capture.request.timeoutId);
      capture.request.reject(new Error('Backend timestamp Three indisponible après la capture.'));
      return false;
    }

    capture.resolving = true;
    this.gpuTimingPending = true;
    const generation = this.gpuTimingGeneration;
    this.gpuTimingPendingGeneration = generation;
    const resolvePromise = Promise.all([
      this.renderer.resolveTimestampsAsync(THREE.TimestampQuery.COMPUTE),
      this.renderer.resolveTimestampsAsync(THREE.TimestampQuery.RENDER),
    ]).then(([computeMilliseconds, renderMilliseconds]) => {
      if (this.disposed || generation !== this.gpuTimingGeneration) {
        throw new Error('Capture GPU annulée pendant la destruction du runtime.');
      }
      const resolved = readCapturedComputeGroups(backend, capture.groups);
      const totalComputeMs = Number.isFinite(computeMilliseconds)
        ? Math.max(0, computeMilliseconds)
        : 0;
      const totalRenderMs = Number.isFinite(renderMilliseconds)
        ? Math.max(0, renderMilliseconds)
        : 0;
      if (Number.isFinite(computeMilliseconds)) {
        this.lastGpuComputeMs = totalComputeMs;
        pushMetricSample(this.gpuComputeSamples, totalComputeMs);
      }
      if (Number.isFinite(renderMilliseconds)) {
        this.lastGpuRenderMs = totalRenderMs;
        pushMetricSample(this.gpuRenderSamples, totalRenderMs);
      }
      const report = buildGpuPassProfileReport({
        captureMode: 'single',
        sampleCount: 1,
        capturedSimulationTime: capture.capturedSimulationTime,
        totalComputeMs,
        totalRenderMs,
        groups: resolved.groups,
        context: this.buildGpuPassCaptureContext(),
        extraWarnings: resolved.warnings,
      });
      this.gpuTimingStatus = resolved.groups.length > 0 ? 'active' : 'warming';
      clearTimeout(capture.request.timeoutId);
      capture.request.resolve(report);
    }).catch((error) => {
      clearTimeout(capture.request.timeoutId);
      capture.request.reject(error instanceof Error ? error : new Error('Capture GPU échouée.'));
      if (!this.disposed && generation === this.gpuTimingGeneration) {
        this.gpuTimingStatus = 'error';
      }
    }).finally(() => {
      if (this.activeGpuPassCapture === capture) this.activeGpuPassCapture = null;
      if (this.gpuTimingPendingGeneration === generation) {
        this.gpuTimingPending = false;
        this.gpuTimingPendingGeneration = -1;
      }
      if (this.gpuTimingResolvePromise === resolvePromise) {
        this.gpuTimingResolvePromise = null;
      }
    });
    this.gpuTimingResolvePromise = resolvePromise;
    return true;
  }

  scheduleGpuTimingResolve(now) {
    if (
      !this.capabilities.timestampQuery
      || this.gpuTimingPending
      || this.gpuTimingStatus === 'error'
      || this.disposed
    ) return;
    if (now < this.nextGpuTimingResolveAt) return;

    this.gpuTimingPending = true;
    const generation = this.gpuTimingGeneration;
    this.gpuTimingPendingGeneration = generation;
    this.nextGpuTimingResolveAt = now + GPU_TIMESTAMP_RESOLVE_INTERVAL_MS;

    // Keep the promise so dispose can wait briefly before GPUDevice.destroy
    // (React StrictMode unmount races otherwise abort mapAsync mid-flight).
    const resolvePromise = Promise.all([
      this.renderer.resolveTimestampsAsync(THREE.TimestampQuery.COMPUTE),
      this.renderer.resolveTimestampsAsync(THREE.TimestampQuery.RENDER),
    ]).then(([computeMilliseconds, renderMilliseconds]) => {
      if (this.disposed || generation !== this.gpuTimingGeneration) return;
      let recorded = false;
      if (Number.isFinite(computeMilliseconds) && computeMilliseconds >= 0) {
        this.lastGpuComputeMs = computeMilliseconds;
        pushMetricSample(this.gpuComputeSamples, computeMilliseconds);
        recorded = true;
      }
      if (Number.isFinite(renderMilliseconds) && renderMilliseconds >= 0) {
        this.lastGpuRenderMs = renderMilliseconds;
        pushMetricSample(this.gpuRenderSamples, renderMilliseconds);
        recorded = true;
      }
      this.gpuTimingStatus = recorded ? 'active' : 'warming';
    }).catch(() => {
      // AbortError after dispose is expected; only mark error while still alive.
      if (!this.disposed && generation === this.gpuTimingGeneration) {
        this.gpuTimingStatus = 'error';
      }
    }).finally(() => {
      if (this.gpuTimingPendingGeneration === generation) {
        this.gpuTimingPending = false;
        this.gpuTimingPendingGeneration = -1;
      }
      if (this.gpuTimingResolvePromise === resolvePromise) {
        this.gpuTimingResolvePromise = null;
      }
    });
    this.gpuTimingResolvePromise = resolvePromise;
  }

  /**
   * Best-effort wait for in-flight timestamp readbacks so device.destroy does
   * not unmap buffers while mapAsync is still pending (StrictMode teardown).
   */
  async waitForPendingGpuTiming(timeoutMs = 100) {
    const pending = this.gpuTimingResolvePromise;
    if (!pending) return;
    await Promise.race([
      pending.catch(() => undefined),
      new Promise((resolve) => {
        setTimeout(resolve, Math.max(0, timeoutMs));
      }),
    ]);
  }

  getLatestMetricsSnapshot() {
    if (!this.latestMetrics) return null;
    return {
      ...this.latestMetrics,
      grid: [...this.latestMetrics.grid],
      emitterBoundsSize: [...this.latestMetrics.emitterBoundsSize],
      emitterBoundsCenter: [...this.latestMetrics.emitterBoundsCenter],
      combinedEmitterBoundsSize: [...this.latestMetrics.combinedEmitterBoundsSize],
      combinedEmitterBoundsCenter: [...this.latestMetrics.combinedEmitterBoundsCenter],
      domainWorldSize: [...this.latestMetrics.domainWorldSize],
      domainCenter: [...this.latestMetrics.domainCenter],
      cellWorldSize: [...this.latestMetrics.cellWorldSize],
      collisionGrid: [...this.latestMetrics.collisionGrid],
      collisionWarnings: [...this.latestMetrics.collisionWarnings],
      capabilities: this.latestMetrics.capabilities
        ? { ...this.latestMetrics.capabilities }
        : null,
      fieldMigration: this.latestMetrics.fieldMigration
        ? { ...this.latestMetrics.fieldMigration }
        : null,
    };
  }

  async waitForSimulationAdvance(seconds, { timeoutMs } = {}) {
    this.assertAlive();
    const requestedSeconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    if (requestedSeconds <= 0) return this.simulationTime;
    if (document.hidden) {
      throw new Error('La baseline ne peut pas avancer lorsque l’onglet est masqué.');
    }
    const startSimulationTime = this.simulationTime;
    const targetSimulationTime = startSimulationTime + requestedSeconds;
    const startedAt = performance.now();
    // Under soak / headless load the wall-clock per simulated second rises
    // sharply (Balanced can drop to a few FPS). Keep a generous default.
    const effectiveTimeoutMs = Number.isFinite(timeoutMs)
      ? Math.max(1_000, timeoutMs)
      : Math.max(45_000, requestedSeconds * 45_000);
    while (this.simulationTime < targetSimulationTime) {
      this.assertAlive();
      if (document.hidden) {
        throw new Error('La baseline a été interrompue parce que l’onglet est devenu masqué.');
      }
      if (performance.now() - startedAt > effectiveTimeoutMs) {
        throw new Error(
          `Le temps simulé n’a pas avancé de ${requestedSeconds.toFixed(2)} s dans le délai imparti.`,
        );
      }
      await new Promise((resolve) => {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
        else setTimeout(resolve, 16);
      });
    }
    return this.simulationTime;
  }

  async sampleRuntimeWindow(seconds, { intervalMs = 250 } = {}) {
    this.assertAlive();
    if (this.browserBaselineSamplingPromise) return this.browserBaselineSamplingPromise;
    const durationSeconds = Math.max(1, Math.min(600, Number(seconds) || 1));
    const sampleInterval = Math.max(100, Math.min(2_000, Number(intervalMs) || 250));
    this.browserBaselineSamplingPromise = (async () => {
      const { createVolumeBrowserBaselineRuntimeSample } = await import(
        '../diagnostics/browserBaseline'
      );
      const samples = [];
      const startedAt = performance.now();
      const durationMs = durationSeconds * 1_000;
      while (performance.now() - startedAt < durationMs) {
        this.assertAlive();
        if (document.hidden) {
          throw new Error('La fenêtre de stabilité a été interrompue : onglet masqué.');
        }
        const remaining = durationMs - (performance.now() - startedAt);
        await new Promise((resolve) => setTimeout(resolve, Math.min(sampleInterval, remaining)));
        const metrics = this.getLatestMetricsSnapshot();
        if (metrics) {
          samples.push(createVolumeBrowserBaselineRuntimeSample(
            metrics,
            (performance.now() - startedAt) / 1_000,
          ));
        }
      }
      return samples;
    })().finally(() => {
      this.browserBaselineSamplingPromise = null;
    });
    return this.browserBaselineSamplingPromise;
  }

  async captureFrameBlob(requestedControls = this.controlsSnapshot) {
    this.assertAlive();
    this.applyControls(requestedControls);
    this.uRenderFrameIndex.value = (this.uRenderFrameIndex.value + 1) % 65_536;
    this.renderPipeline.render();
    await this.device.queue.onSubmittedWorkDone();
    this.assertAlive();

    const blob = await new Promise((resolve, reject) => {
      this.canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error('Le navigateur n’a pas pu encoder la capture WebGPU.'));
      }, 'image/png');
    });

    const timestamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
    const activeControls = this.controlsSnapshot;
    const diagnosticSuffix = activeControls.debugView === 'beauty'
      ? 'beauty'
      : `${activeControls.debugView}-${activeControls.sliceAxis}-${Math.round(activeControls.slicePosition * 100)}`;
    return {
      blob,
      fileName: `flame-lab-${diagnosticSuffix}-${timestamp}.png`,
    };
  }

  async captureFrame(requestedControls = this.controlsSnapshot) {
    const { blob, fileName } = await this.captureFrameBlob(requestedControls);
    downloadBlob(blob, fileName);
    return fileName;
  }

  async captureHighQualityFrameBlob(
    requestedControls = this.controlsSnapshot,
    requestedOptions = {},
  ) {
    if (!this.ownsRenderer) throw new Error('Cette opération nécessite une boucle de rendu possédée par Flame Lab.');
    this.assertAlive();
    if (
      this.snapshotCaptureInProgress
      || this.deterministicFrameCaptureInProgress
      || this.lookComparisonCaptureInProgress
      || this.lookComparisonEngineLock
    ) {
      throw new Error('Un export ou readback Volume3D est déjà en cours.');
    }
    const savedControls = { ...this.controlsSnapshot };
    const options = sanitizeHighQualityCaptureOptions(requestedOptions, requestedControls);
    const wasRunning = this.running;
    const savedGetControls = this.getControls;
    const savedOnMetrics = this.onMetrics;
    const savedBackground = this.viewportBackgroundColor;
    const savedHybridBudget = this.hybridBudget;
    const savedFloorVisible = this.floor?.visible;
    const savedRoomVisible = this.studioRoom?.visible;
    const savedEffectiveRaySteps = this.lastEffectiveRaySteps;
    const savedAdaptiveRayActive = this.adaptiveRayActive;
    const savedEffectiveRenderScale = this.lastEffectiveRenderScale;
    const savedRenderFrameIndex = this.uRenderFrameIndex.value;
    this.snapshotCaptureInProgress = true;
    this.deterministicFrameCaptureInProgress = true;
    this.hybridPolicyOverride = 'capture';
    const plate = stillImagePlateColor(options.still, savedBackground);
    try {
      if (plate !== savedBackground) this.setViewportBackgroundColor(plate);
      // The black-plate alpha heuristic must see the effect, not studio walls.
      if (options.still.background === 'transparent') {
        if (this.floor) this.floor.visible = false;
        if (this.studioRoom) this.studioRoom.visible = false;
      }
      const captureControls = {
        ...requestedControls,
        qualityPolicy: 'fixed',
        raySteps: options.raySteps,
        renderScale: options.renderScale,
        denoise: options.denoise,
        denoiseStrength: options.denoiseStrength,
      };
      this.applyControls(captureControls, true);
      this.uRenderFrameIndex.value = options.seed;
      const sourceWidth = Math.max(1, this.canvas.width | 0);
      const sourceHeight = Math.max(1, this.canvas.height | 0);
      const scratch = document.createElement('canvas');
      scratch.width = sourceWidth;
      scratch.height = sourceHeight;
      const scratchContext = scratch.getContext('2d', { willReadFrequently: true });
      if (!scratchContext) throw new Error('Canvas 2D indisponible pour composer le still.');
      // PassNode updates once per Three frame. Copy the canvas inside that tick,
      // the same way the flipbook bake does, then give the live loop back.
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          this.renderer.setAnimationLoop(null);
          reject(new Error('Le tick de capture n’a pas répondu.'));
        }, 10000);
        this.renderer.setAnimationLoop(() => {
          clearTimeout(timeout);
          this.renderer.setAnimationLoop(null);
          try {
            this.assertAlive();
            this.renderPipeline.render();
            scratchContext.drawImage(this.canvas, 0, 0);
            resolve();
          } catch (error) {
            reject(error);
          }
        });
      });
      await this.device.queue.onSubmittedWorkDone();
      this.assertAlive();
      const sourcePixels = scratchContext.getImageData(0, 0, sourceWidth, sourceHeight);
      let coverage;
      if (options.still.background === 'transparent' && requestedOptions.still?.legacyAlpha !== true) {
        const { AlphaCoverageCapture } = await import('./AlphaCoverageCapture');
        const capture = new AlphaCoverageCapture(this);
        try { coverage = await capture.capture(); } finally { capture.dispose(); }
      }
      const composed = composeStillImage({
        source: sourcePixels.data,
        coverage,
        sourceWidth,
        sourceHeight,
        still: {
          ...options.still,
          backgroundColor: plate,
        },
      });
      options.still.alphaMethod = composed.alphaMethod;
      const dest = document.createElement('canvas');
      dest.width = composed.width;
      dest.height = composed.height;
      const destContext = dest.getContext('2d');
      if (!destContext) throw new Error('Canvas 2D indisponible pour encoder le still.');
      destContext.putImageData(
        new ImageData(composed.pixels, composed.width, composed.height),
        0,
        0,
      );
      const blob = await new Promise((resolve, reject) => {
        dest.toBlob((result) => {
          if (result) resolve(result);
          else reject(new Error('Le navigateur n’a pas pu encoder la capture HQ WebGPU.'));
        }, 'image/png');
      });
      const timestamp = new Date().toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
      const sizeSuffix = stillImageFileSuffix(options.still, composed);
      return {
        blob,
        options,
        fileName: `flame-lab-capture-hq-${sizeSuffix}-${options.raySteps}steps-seed${options.seed}-${timestamp}.png`,
      };
    } finally {
      this.hybridPolicyOverride = null;
      try {
        if (this.floor) this.floor.visible = savedFloorVisible;
        if (this.studioRoom) this.studioRoom.visible = savedRoomVisible;
        if (this.viewportBackgroundColor !== savedBackground) {
          this.setViewportBackgroundColor(savedBackground);
        }
        this.applyControls(savedControls, true);
        this.hybridBudget = savedHybridBudget;
        this.lastEffectiveRaySteps = savedEffectiveRaySteps;
        this.adaptiveRayActive = savedAdaptiveRayActive;
        this.lastEffectiveRenderScale = savedEffectiveRenderScale;
        this.volumeMaterial.steps = savedEffectiveRaySteps;
        if (this.volumeShadowMesh?.material) {
          this.volumeShadowMesh.material.steps = Math.max(
            8,
            Math.round(savedEffectiveRaySteps * 0.5),
          );
        }
        this.volumePass.setResolutionScale(savedEffectiveRenderScale);
        this.uDenoiseStrength.value = savedControls.denoise && savedAdaptiveRayActive
          ? Math.min(1, savedControls.denoiseStrength * 1.12 + 0.03)
          : savedControls.denoiseStrength;
      } finally {
        this.uRenderFrameIndex.value = savedRenderFrameIndex;
        this.deterministicFrameCaptureInProgress = false;
        this.snapshotCaptureInProgress = false;
        this.previousFrameTime = undefined;
        if (wasRunning && savedGetControls) {
          this.running = false;
          this.start(savedGetControls, savedOnMetrics);
        }
      }
      if (plate !== savedBackground || options.still.background === 'transparent') {
        this.renderPipeline.render();
      }
    }
  }

  async captureHighQualityFrame(
    requestedControls = this.controlsSnapshot,
    requestedOptions = {},
  ) {
    const { blob, fileName } = await this.captureHighQualityFrameBlob(
      requestedControls,
      requestedOptions,
    );
    downloadBlob(blob, fileName);
    return fileName;
  }

  updateEmitterLighting(controls, delta) {
      const flickerAmount = sanitizeFlickerAmount(controls.flickerAmount);
      for (const record of this.emitters.values()) {
        const activity = controls.emissionEnabled ? record.envelope : 0;
        const temperatureRatio = record.settings.temperature / 8.34 * activity;
        const densityRatio = record.settings.smokeDensity / 11.02 * activity;
        const size = Math.sqrt(Math.max(0, temperatureRatio * densityRatio));
        const fade = THREE.MathUtils.smoothstep(this.simulationTime, 0, 3);
        record.pointLight.distance = Math.max(0.01, 40 * Math.max(0.2, size) * fade);
        record.pointLight.intensity = activity > 0
          ? controls.pointLightIntensity * Math.max(0.15, size) * activity
          : Math.max(0, record.pointLight.intensity * Math.exp(-delta * 4));
        if (flickerAmount > 0) {
          const flicker = flickerGain(this.simulationTime, record.slot, activity);
          record.pointLight.intensity *= 1 + (flicker.gain - 1) * flickerAmount;
          record.pointLight.color.copy(flickerLowColour).lerp(flickerHighColour, flicker.tint)
            .lerp(flickerLegacyColour, 1 - flickerAmount);
        } else {
          record.pointLight.color.copy(flickerLegacyColour);
        }
        if(record.settings.burstEvents?.length){
          if(activity<=0)record.pointLight.intensity=0;
          const flash=this.authoredFlowForces.length<8?burstFlash(record.settings.burstEvents,this.simulationTime):0;
          if(flash>0){record.pointLight.intensity=Math.max(record.pointLight.intensity*(1+4*flash),3200*flash);record.pointLight.distance=Math.max(record.pointLight.distance,12);}
        }
        for (const material of record.emissiveMaterials) {
          // Keep the same bright “objet en feu” formula as applyControls — a near-zero
          // teapotEmissive alone makes meshes vanish under the volume composite.
          const baseEmissive = 0.32 + controls.teapotEmissive * (0.4 + activity * 0.9);
          material.emissiveIntensity = baseEmissive;
        }
      }

      return updateSceneLightCache(this);
  }

  getBakeCheckpointResources() {
    const backend = this.renderer.backend;
    const textures = BAKE_CHECKPOINT_TEXTURE_KEYS.flatMap(key => {
      const native = backend.get(this[key])?.texture;
      return native ? [{ key, texture: native }] : [];
    });
    for (const key of ['velocityA', 'velocityB', 'dyeA', 'dyeB', 'pressureA', 'pressureB', 'flameA', 'flameB', 'flameSource']) {
      if (!textures.some(r => r.key === key)) throw new Error('Les champs GPU ne sont pas prêts pour le bake.');
    }
    const attributes = {
      emissionAccumulator: this.emissionAccumulator.value,
      flameBoundsRaw: this.flameBoundsRaw.value,
      flameBoundsActive: this.flameBoundsActive.value,
      interactionCapsules: this.interactionCapsuleAttribute,
      sceneLightAnchors: this.sceneLightCache?.anchors.value,
      sceneLightPartials: this.sceneLightCache?.partials.value,
      sceneLightResult: this.sceneLightCache?.result.value,
    };
    const buffers = Object.entries(attributes).flatMap(([key, attribute]) => {
      const buffer = attribute && backend.has(attribute) ? backend.get(attribute).buffer : null;
      return buffer ? [{ key, buffer }] : [];
    });
    return { textures, buffers };
  }

  async bakeDeterministicFlipbook(requestedOptions = {}) {
    if (!this.ownsRenderer) throw new Error('Cette opération nécessite une boucle de rendu possédée par Flame Lab.');
    this.assertAlive();
    throwIfBakeDownloadCancelled(requestedOptions.signal);
    if (this.configurationExportInProgress || this.bakeCaptureInProgress || this.snapshotCaptureInProgress || this.lookComparisonCaptureInProgress || this.lookComparisonEngineLock) {
      throw new Error('Un export ou readback Volume3D est déjà en cours.');
    }
    // Reserve synchronously, before either lazy import can yield to a second
    // export. That second caller must never release the first caller's lock.
    this.bakeCaptureInProgress = true;
    try {
    if([...this.emitters.values()].some(r=>r.settings.burstEvents?.length)&&!await this.prepareBurstInteraction())throw new Error('Préparation des Boum impossible.');
    const { throwIfBakeCancelled, runCancellableBakeTick, encodeCancellableBakePng } = await import('./bakeCancellation');
    const signal = requestedOptions.signal;
    throwIfBakeCancelled(signal);
    if (requestedOptions.output !== undefined && !['atlas', 'sequence'].includes(requestedOptions.output)) throw new Error('Format d’export animé inconnu.');
    const sequence = requestedOptions.output === 'sequence';
    if (this.snapshotCaptureInProgress || this.lookComparisonCaptureInProgress || this.lookComparisonEngineLock) {
      throw new Error('Un export ou readback Volume3D est déjà en cours.');
    }
    const {
      createDeterministicBakeFrames,
      createDeterministicBakeSidecar,
      deriveStraightAlphaPixels,
      deriveCoveredStraightAlphaPixels,
      COVERAGE_PNG_ALPHA_METHOD,
      sanitizeDeterministicBakeOptions,
    } = await import('./deterministicBake');
    const options = sanitizeDeterministicBakeOptions(requestedOptions);
    const frames = createDeterministicBakeFrames(options, SIMULATION_STEP);
    const frameWidth = options.libraryPlate ? options.tileSize : Math.max(1, this.canvas.width);
    const frameHeight = options.libraryPlate ? options.tileSize : Math.max(1, this.canvas.height);
    const rows = Math.ceil(options.frameCount / options.columns);
    if (sequence && options.libraryPlate) throw new Error('Le photoshoot de bibliothèque utilise un atlas.');
    if (!sequence && (frameWidth * options.columns > 16_384 || frameHeight * rows > 16_384)) {
      throw new Error('Flipbook trop grand pour une texture canvas 16 384 px.');
    }

    this.assertAlive();
    throwIfBakeCancelled(signal);
    const savedControls = { ...this.controlsSnapshot };
    const savedCamera = {
      position: this.camera.position.clone(),
      quaternion: this.camera.quaternion.clone(),
      fov: this.camera.fov,
    };
    const wasRunning = this.running;
    const savedGetControls = this.getControls;
    const savedOnMetrics = this.onMetrics;
    const savedBackground = this.viewportBackgroundColor;
    const savedFloorVisible = this.floor?.visible;
    const savedRoomVisible = this.studioRoom?.visible;
    const savedHybridPolicyOverride = this.hybridPolicyOverride;
    let masterBlob;
    let sessionSnapshot;
    let checkpoint;
    let transientState;
    let alphaCoverage;
    let restoreSucceeded = false;
    this.lastBakeCheckpointReceipt = null;
    try {
      this.snapshotCaptureInProgress = true;
      this.renderer.setAnimationLoop(null);
      this.running = false;
      // Explicit user export: the readback is allowed here and is restored in
      // finally. It never enters the interactive frame loop.
      sessionSnapshot = await this.exportSceneSessionSnapshot({ includeFields: false });
      transientState = captureBakeRuntimeState(this);
      checkpoint = new BakeGpuCheckpoint(this.device, this.getBakeCheckpointResources());
      this.activeBakeCheckpoint = checkpoint;
      await checkpoint.capture();
      this.assertAlive();
      throwIfBakeCancelled(signal);
      this.reset({ rewindTimeline: true });
      // A continuous interaction is the jet's source; the cold reset clears
      // it along with transient feedback. Replay that source from simulated
      // time zero for the authored bake, then restore the live gesture/pool.
      const bakeInteraction = transientState.cpu.interactionSustainStroke && transientState.cpu.flamethrowerGesture?.releasedAt == null
        ? { ...structuredClone(transientState.cpu.interactionSustainStroke), startedAtSimulationTime: 0 }
        : null;
      if (bakeInteraction) this.queueInteractionStroke(bakeInteraction);
      const bakeMatch = transientState.cpu.matchInteraction?.point
        ? structuredClone(transientState.cpu.matchInteraction) : null;
      if (bakeMatch) {
        bakeMatch.warmth.clear(); bakeMatch.startedAt=0;
        this.matchInteraction=bakeMatch; this.updateMatchPresentation();
      }
      if (this.simulationTime !== 0) throw new Error('Le bake exige un temps simulé initial nul.');
      if (options.libraryPlate && this.canvas.width !== this.canvas.height) {
        throw new Error('Le photoshoot exige un viewport carré.');
      }
      // Ordinary alpha exports also need a black stage. Library shoots use
      // their declared opaque plate; both paths restore the studio in finally.
      this.setViewportBackgroundColor(options.libraryPlate ?? '#000000');
      if (this.floor) this.floor.visible = false;
      if (this.studioRoom) this.studioRoom.visible = false;
      this.hybridPolicyOverride = 'capture';
      const bakeControls = {
        ...savedControls,
        paused: false,
        simulationSpeed: 1,
        ...(options.libraryPlate ? { qualityPolicy: 'fixed', adaptiveSimulationQuality: false } : {}),
      };
      this.applyControls(bakeControls);
      if (!options.libraryPlate && requestedOptions.legacyAlpha !== true) {
        const { AlphaCoverageCapture } = await import('./AlphaCoverageCapture');
        alphaCoverage = new AlphaCoverageCapture(this);
      }
      // CPU logical provenance on this explicit export, captured after reset.
      // A timestamp-free scene8 records every emitter's actual cold source;
      // no GPU fields, assets or per-frame readbacks enter this metadata.
      const bakeSource = createBakeSourceProvenance(this.createSceneDocument('reset'));

      const atlas = document.createElement('canvas');
      atlas.width = sequence ? 1 : frameWidth * options.columns;
      atlas.height = sequence ? 1 : frameHeight * rows;
      const context = atlas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Canvas 2D indisponible pour composer le flipbook.');
      const frameCanvas = document.createElement('canvas');
      frameCanvas.width = this.canvas.width; frameCanvas.height = this.canvas.height;
      const frameContext = frameCanvas.getContext('2d', { willReadFrequently: sequence });
      const sequenceFrames = [];
      let sequenceBytes = 0;
      const sequenceTools = sequence ? pngSequenceArchive : null;
      if (!frameContext) throw new Error('Canvas de capture indisponible.');
      if (this.curlNoiseDirty && bakeControls.turbulence > 1e-4) {
        this.renderer.compute(this.computeCurlNoisePass);
        this.curlNoiseDirty = false;
      }
      let completedSteps = 0;
      for (const frame of frames) {
        while (completedSteps < frame.simulationStep) {
          // Three's shared node uniforms are frame-scoped. A fresh renderer
          // tick per fixed step avoids replaying stale uniforms during fast bakes.
          await runCancellableBakeTick(this.renderer, signal, () => {
            this.assertAlive();
            const nextSimulationTime = this.simulationTime + SIMULATION_STEP;
            this.processEmitterTimeline(bakeControls, nextSimulationTime);
            this.simulationTime = nextSimulationTime;
            this.updateTemporalUniforms(this.simulationTime);
            this.updateCollisionMotionUniforms(SIMULATION_STEP);
            this.encodeSimulationStep(bakeControls);
            // The enhanced live jet owns a simulated-time light and spark
            // stream too. Advance them even when ambient embers are disabled.
            if (this.flamethrowerGesture) this.updateInteractionParticles(SIMULATION_STEP);
            completedSteps += 1;
          });
        }
        this.updateEmitterLighting(bakeControls, 1 / options.fps);
        if (this.matchInteraction) this.updateMatchPresentation();
        if (bakeControls.embers > 0) this.updateInteractionParticles(0);
        this.uRenderFrameIndex.value = (options.seed + frame.index) % 65_536;
        // PassNode/BloomNode update once per Three frame (r185). Render on a
        // fresh renderer tick, with simulation still driven only by our schedule.
        await runCancellableBakeTick(this.renderer, signal, () => {
          this.assertAlive();
          this.renderPipeline.render();
          // Preserve the swapchain before yielding to the compositor.
          frameContext.drawImage(this.canvas, 0, 0);
        });
        await this.device.queue.onSubmittedWorkDone();
        this.assertAlive();
        throwIfBakeCancelled(signal);
        if (options.libraryPlate && frame.index === 0) {
          const master = document.createElement('canvas');
          master.width = 1024; master.height = 1024;
          const masterContext = master.getContext('2d');
          if (!masterContext) throw new Error('Canvas master indisponible.');
          masterContext.drawImage(frameCanvas, 0, 0, 1024, 1024);
          masterBlob = await encodeCancellableBakePng(master, signal, 'Encodage master impossible.');
        }
        const coverage = alphaCoverage ? await alphaCoverage.capture(signal) : undefined;
        if (coverage && !sequenceTools) {
          const image = frameContext.getImageData(0, 0, frameWidth, frameHeight);
          image.data.set(deriveCoveredStraightAlphaPixels(image.data, coverage, options.alphaThreshold));
          frameContext.putImageData(image, 0, 0);
        }
        if (sequenceTools) {
          const image = frameContext.getImageData(0, 0, frameWidth, frameHeight);
          image.data.set(coverage
            ? deriveCoveredStraightAlphaPixels(image.data, coverage, options.alphaThreshold)
            : deriveStraightAlphaPixels(image.data, options.alphaThreshold));
          frameContext.putImageData(image, 0, 0);
          const blob = await encodeCancellableBakePng(frameCanvas, signal, 'Le navigateur n’a pas pu encoder une image de la séquence.');
          sequenceBytes += blob.size + 128;
          if (sequenceBytes > sequenceTools.MAX_PNG_SEQUENCE_BYTES - 1024 * 1024) throw new Error('La séquence dépasse la limite de 256 Mio. Réduisez le nombre d’images ou la taille du viewport.');
          sequenceFrames.push({fileName: sequenceTools.pngSequenceFrameName(frame.index), blob});
          continue;
        }
        const column = frame.index % options.columns;
        const row = Math.floor(frame.index / options.columns);
        context.drawImage(
          frameCanvas,
          column * frameWidth,
          row * frameHeight,
          frameWidth,
          frameHeight,
        );
      }

      if (!sequence && !options.libraryPlate && !alphaCoverage) {
        const image = context.getImageData(0, 0, atlas.width, atlas.height);
        image.data.set(deriveStraightAlphaPixels(image.data, options.alphaThreshold));
        context.putImageData(image, 0, 0);
      }
      const atlasBlob = sequence ? null : await encodeCancellableBakePng(atlas, signal, 'Le navigateur n’a pas pu encoder le flipbook PNG.');
      throwIfBakeCancelled(signal);
      const camera = {
        position: savedCamera.position.toArray(),
        quaternion: savedCamera.quaternion.toArray(),
        fov: savedCamera.fov,
      };
      const sidecar = createDeterministicBakeSidecar({
        applicationVersion: FLAME_LAB_VERSION,
        options,
        ...(alphaCoverage ? { alphaMethod: COVERAGE_PNG_ALPHA_METHOD } : {}),
        frameSize: [frameWidth, frameHeight],
        camera,
        controlsFingerprint: JSON.stringify({ ...savedControls, bakeSource, ...(bakeInteraction ? { activeBakeInteraction: bakeInteraction } : {}),
          ...(bakeMatch ? {activeBakeMatch:{method:bakeMatch.method,point:bakeMatch.point,radius:bakeMatch.radius,startedAt:0}} : {}) }),
        frames,
        effectiveQuality: { raySteps: this.lastEffectiveRaySteps, renderScale: this.lastEffectiveRenderScale, grid: [this.gridX, this.gridY, this.gridZ] },
      });
      const suffix = `${options.frameCount}f-${options.fps}fps-seed${options.seed}`;
      const archive = sequenceTools ? await sequenceTools.createPngSequenceArchive(sidecar, sequenceFrames, signal) : null;
      throwIfBakeCancelled(signal);
      return {
        blob: archive?.blob ?? atlasBlob,
        output: sequence ? 'sequence' : 'atlas',
        sequenceManifest: archive?.manifest,
        masterBlob,
        fileName: sequence ? `flame-lab-sequence-${suffix}.zip` : `flame-lab-flipbook-${suffix}.png`,
        sidecarFileName: sequence ? 'sequence.json' : `flame-lab-flipbook-${suffix}.json`,
        sidecar: archive?.manifest ?? sidecar,
      };
    } finally {
      try {
        if (!this.disposed && sessionSnapshot && checkpoint?.receipt().captured) {
          await this.restoreSceneSessionSnapshot(sessionSnapshot, {
            replaceExisting: true, restoreFields: false, announce: false,
          });
        }
        if (!this.disposed) {
          this.camera.position.copy(savedCamera.position);
          this.camera.quaternion.copy(savedCamera.quaternion);
          this.camera.fov = savedCamera.fov;
          this.camera.updateProjectionMatrix();
          this.applyControls(savedControls);
          if (checkpoint?.receipt().captured) {
            restoreBakeRuntimeState(this, transientState);
            await checkpoint.restore(this.getBakeCheckpointResources());
            this.assertAlive();
          }
          restoreSucceeded = true;
        }
      } finally {
        alphaCoverage?.dispose();
        checkpoint?.dispose();
        if (checkpoint) this.lastBakeCheckpointReceipt = checkpoint.receipt();
        this.activeBakeCheckpoint = null;
        if (!this.disposed) {
          this.renderer.setAnimationLoop(null);
          this.hybridPolicyOverride = savedHybridPolicyOverride;
          this.setViewportBackgroundColor(savedBackground);
          if (this.floor) this.floor.visible = savedFloorVisible;
          if (this.studioRoom) this.studioRoom.visible = savedRoomVisible;
          this.previousFrameTime = undefined;
          this.accumulator = 0;
          if (wasRunning && savedGetControls && restoreSucceeded) {
            this.running = false;
            this.start(savedGetControls, savedOnMetrics);
          }
        }
        this.snapshotCaptureInProgress = false;
      }
    }
    } finally { this.bakeCaptureInProgress = false; }
  }

  async downloadDeterministicFlipbook(requestedOptions = {}) {
    const artifact = await this.bakeDeterministicFlipbook(requestedOptions);
    throwIfBakeDownloadCancelled(requestedOptions.signal);
    const downloads = artifact.output === 'sequence' ? [{ blob: artifact.blob, fileName: artifact.fileName }] : [
      { blob: artifact.blob, fileName: artifact.fileName },
      {
        blob: new Blob([`${JSON.stringify(artifact.sidecar, null, 2)}\n`], {
          type: 'application/json',
        }),
        fileName: artifact.sidecarFileName,
      },
    ];
    if (artifact.masterBlob) downloads.push({ blob: artifact.masterBlob, fileName: 'effect-library-master.png' });
    for (const download of downloads) {
      throwIfBakeDownloadCancelled(requestedOptions.signal);
      downloadBlob(download.blob, download.fileName);
    }
    return {
      fileName: artifact.fileName,
      sidecarFileName: artifact.sidecarFileName,
      sidecar: artifact.sidecar,
      sequenceManifest: artifact.sequenceManifest,
    };
  }

  reset({ rewindTimeline = true } = {}) {
    this.assertAlive();
    this.resetMatchSource();
    this.temporalPass?.resetHistory();
    invalidateEmissionReconstruction(this);
    invalidateSceneLightCache(this);
    this.lookComparisonFaulted = false;
    this.rigidMotionCampaignGeneration += 1;
    this.stopScriptedRigidMotion({ restoreBase: true, announce: false });
    this.discardInteractionCapsules();
    this.waterSteam = null;
    this.transientFlowForces = [];
    this.breathSerial = 0;
    this.burstProcessedTick=-1;
    this.challengeRun=null;
    this.resetInteractionParticles();
    invalidateFlameOpticalField(this);
    this.renderer.compute(this.clearFlamePass);
    this.renderer.compute(this.clearPrimaryPass);
    this.renderer.compute(this.clearPressurePass);
    this.renderer.compute(this.clearEmissionPass);
    this.domainPressureDirty = false;
    this.timelineClearDispatchPending = false;
    this.simulationTime = 0;
    this.accumulator = 0;
    this.previousFrameTime = undefined;
    this.lastPausedRenderTime = -Infinity;
    this.lastRenderedControls = null;
    this.lastSubsteps = 0;
    this.lastDispatches = 0;
    this.lastFrameCpuMs = 0;
    this.lastSimulationCpuMs = 0;
    this.lastRenderCpuMs = 0;
    this.lastFieldMigrationReport = null;
    this.frameCpuSamples.length = 0;
    this.simulationCpuSamples.length = 0;
    this.renderCpuSamples.length = 0;
    this.gpuTimingGeneration += 1;
    this.gpuComputeSamples.length = 0;
    this.gpuRenderSamples.length = 0;
    this.lastGpuComputeMs = 0;
    this.lastGpuRenderMs = 0;
    this.lastEmittedSampleWork = 0;
    this.lastActiveEmitterSlots = 0;
    this.lastResolveDispatched = false;
    this.fuelReactionActive = false;
    this.interactionVelocityPending = false;
    this.hybridBudget = createDefaultHybridBudget({
      raySteps: this.controlsSnapshot?.raySteps ?? 22,
      pressureIterations: this.controlsSnapshot?.pressureIterations ?? 2,
      renderScale: this.controlsSnapshot?.renderScale ?? 0.58,
      maxSubstepsCap: hybridSubstepCapForProfile(this.profile, MAX_SIMULATION_STEPS),
    });
    this.lastEffectiveRaySteps = this.hybridBudget.effectiveRaySteps;
    this.adaptiveRayActive = false;
    this.lastEffectiveRenderScale = this.hybridBudget.effectiveRenderScale;
    // Reset the real pass together with its budget metadata after an Auto throttle.
    this.volumePass?.setResolutionScale?.(this.lastEffectiveRenderScale);
    this.lastRenderScaleAppliedAt = -Infinity;
    this.gpuTimingStatus = this.capabilities.timestampQuery ? 'warming' : 'unavailable';
    this.nextGpuTimingResolveAt = performance.now() + GPU_TIMESTAMP_RESOLVE_INTERVAL_MS;
    this.droppedSimulationSeconds = 0;
    this.overloadFrames = 0;

    for (const record of this.emitters.values()) {
      this.updateEmitterSpatialMetadata(record);
      record.speed = 0;
      record.velocity.set(0, 0, 0);
      record.previousPosition.copy(record.worldCenter);
      record.pointLight.intensity = 0;
      record.pointLight.distance = 0.01;
    }
    if (rewindTimeline) this.resetEmitterTimelineState();
    else this.updateAllEmitterUniforms();
    resetWoodVfxSources(this);
    if (this.floorStain) {
      resetFloorStain(this.floorStain);
      this.prepareAuthoredFloorFilms();
      syncFloorStainRgba(this.floorStain);
      if (this.floorStainTexture) this.floorStainTexture.needsUpdate = true;
    }
    this.updateTemporalUniforms(0);
    this.updateCollisionMotionUniforms(0, { commitPose: true });
    this.emitEmitterInfo();
  }

  hasRenderedFrame(): boolean {
    return !this.disposed && this.lastRenderedControls !== null;
  }

  start(getControls, onMetrics) {
    if (!this.ownsRenderer) throw new Error('Cette opération nécessite une boucle de rendu possédée par Flame Lab.');
    this.assertAlive();
    if (this.running) return;
    this.running = true;
    this.getControls = getControls;
    this.onMetrics = onMetrics;
    resumeFrameIntervalRecording();

    this.renderer.setAnimationLoop((timeMilliseconds) => {
      if (this.disposed) return;
      if (
        this.lookComparisonCaptureInProgress
        || this.deterministicFrameCaptureInProgress
        || this.lookComparisonFaulted
      ) {
        return;
      }
      const frameCpuStart = performance.now();
      const controls = this.getControls();
      this.applyControls(controls);
      const frameDeltaSeconds = this.previousFrameTime === undefined
        ? 0
        : Math.min(0.05, Math.max(0, (timeMilliseconds - this.previousFrameTime) / 1000));
      this.syncOrbitDampingToMotionPreference();
      const keyboardCameraChanged = this.cameraNavigator
        ? this.cameraNavigator.update(frameDeltaSeconds, this.camera, this.orbitControls)
        : false;
      const orbitChanged = this.orbitControls.update();
      const followChanged = this.updateCameraFollowEmitter(controls, frameDeltaSeconds);
      const groundClampChanged = this.clampCameraAboveGround();
      const cameraChanged = orbitChanged
        || keyboardCameraChanged
        || followChanged
        || groundClampChanged;

      if (this.suspended) {
        this.previousFrameTime = timeMilliseconds;
        return;
      }

      if (this.deterministicFrameCaptureInProgress) {
        this.previousFrameTime = timeMilliseconds;
        return;
      }

      if (this.snapshotCaptureInProgress || this.sceneRestoreDepth > 0) {
        this.previousFrameTime = timeMilliseconds;
        this.accumulator = 0;
        this.uRenderFrameIndex.value = (this.uRenderFrameIndex.value + 1) % 65_536;
        this.renderPipeline.render();
        return;
      }

      // A static paused frame is identical. Keep full-rate feedback while the
      // camera, an emitter or a control moves, then cap idle pause rendering
      // to 30 Hz without changing ray steps or resolution.
      const idlePausedFrame = controls.paused
        && !cameraChanged
        && this.draggedEmitterId === null
        && controls === this.lastRenderedControls
        && timeMilliseconds - this.lastPausedRenderTime < 1000 / 30;
      if (idlePausedFrame) {
        this.previousFrameTime = timeMilliseconds;
        return;
      }

      const rawDelta = this.previousFrameTime === undefined
        ? 0
        : Math.max(0, (timeMilliseconds - this.previousFrameTime) * 0.001);
      if (this.previousFrameTime !== undefined) {
        pushMetricSample(this.frameIntervalSamples, rawDelta * 1000);
      }
      const delta = Math.min(rawDelta, 1 / 30);
      this.previousFrameTime = timeMilliseconds;
      if (!controls.paused && controls.simulationSpeed > 0 && rawDelta > delta) {
        this.droppedSimulationSeconds += (rawDelta - delta) * controls.simulationSpeed;
        this.overloadFrames += 1;
      }

      // When the simulation advances, updateTemporalUniforms rebuilds emitter
      // AABBs and uploads uniforms once per substep after pose changes. Doing a
      // full setFromObject pass here as well doubled CPU work every frame for
      // no extra accuracy on the motionBoost speed meter.
      const willSimulate = !controls.paused && controls.simulationSpeed > 0;
      for (const record of this.emitters.values()) {
        if (willSimulate) {
          record.root.updateMatrixWorld(true);
          this.emitterTemporaryPosition.setFromMatrixPosition(record.root.matrixWorld);
        } else {
          this.updateEmitterSpatialMetadata(record);
          this.emitterTemporaryPosition.copy(record.worldCenter);
        }
        const currentPosition = this.emitterTemporaryPosition;
        const distance = currentPosition.distanceTo(record.previousPosition);
        record.speed = delta > 0 ? distance / delta : 0;
        if (delta > 0) {
          record.velocity.subVectors(currentPosition, record.previousPosition)
            .multiplyScalar(1 / delta);
        } else {
          record.velocity.set(0, 0, 0);
        }
        record.previousPosition.copy(currentPosition);
        if (!willSimulate) this.updateEmitterUniforms(record);
      }

      let auxiliaryDispatches = 0;
      if (this.domainPressureDirty) {
        this.renderer.compute(this.clearPressurePass);
        this.domainPressureDirty = false;
        auxiliaryDispatches += 1;
      }
      if (this.curlNoiseDirty) {
        // When turbulence is off, skip the curl fill dispatch — advection multiplies
        // by uTurbulence=0 anyway. Saves a full-volume compute when user parks at 0.
        if ((controls.turbulence ?? 0) > 1e-4) {
          this.renderer.compute(this.computeCurlNoisePass);
          auxiliaryDispatches += 1;
        }
        this.curlNoiseDirty = false;
      }

      const simulationCpuStart = performance.now();
      let substeps = 0;
      let simulationDispatches = 0;
      measureRuntimeScope('volume.simulation-submit', () => {
        if (willSimulate) {
          // Hitch-aware cap: a missed vsync must not run 4 substeps. Hybrid may
          // still lower the cap further; leftover time is dropped, not carried.
          const maxSubsteps = catchUpSubstepLimit(
            rawDelta,
            this.hybridBudget?.maxSubsteps ?? MAX_SIMULATION_STEPS,
          );
          const maxAccumulator = catchUpAccumulatorSeconds(maxSubsteps);
          const requestedAccumulator = this.accumulator + delta * controls.simulationSpeed;
          if (requestedAccumulator > maxAccumulator) {
            this.droppedSimulationSeconds += requestedAccumulator - maxAccumulator;
            this.overloadFrames += 1;
          }
          this.accumulator = Math.min(requestedAccumulator, maxAccumulator);
          while (this.accumulator >= SIMULATION_STEP && substeps < maxSubsteps) {
            const nextSimulationTime = this.simulationTime + SIMULATION_STEP;
            this.processEmitterTimeline(controls, nextSimulationTime);
            this.simulationTime = nextSimulationTime;
            this.applyScriptedRigidMotionAtTime(this.simulationTime);
            this.updateTemporalUniforms(this.simulationTime);
            this.updateCollisionMotionUniforms(SIMULATION_STEP);
            simulationDispatches += this.encodeSimulationStep(controls);
            this.accumulator -= SIMULATION_STEP;
            substeps += 1;
          }
        } else {
          this.accumulator = 0;
          this.updateTemporalUniforms(this.simulationTime);
          // A paused edit updates the rigid warp and commits the pose so
          // resuming never turns an edit performed while paused into an impulse.
          this.updateCollisionMotionUniforms(0, { commitPose: true });
        }
      });
      this.lastSubsteps = substeps;
      this.lastSimulationCpuMs = performance.now() - simulationCpuStart;
      const pressureIterations = this.hybridBudget?.effectivePressureIterations
        ?? evenPressureIterations(controls.pressureIterations);
      this.lastDispatches = auxiliaryDispatches + simulationDispatches;

      // CPU work while GPU compute from the last substep is still in flight on
      // the device queue — hybrid overlap: lights / emissive before render submit.
      // Paused fields and source lamps form the same held presentation state.
      // Explicit bake stepping still supplies its own non-paused controls/delta.
      const lightingDelta = controls.paused ? 0 : delta;
      this.lastDispatches += this.updateEmitterLighting(controls, lightingDelta);

      const fill = this.interactionFillLight;
      if (fill && !this.flamethrowerGesture) {
        const pose = this.interactionSustainStroke
          ? flamethrowerFillLight(this.interactionSustainStroke, this.simulationTime,
            flamethrowerStrength(this.flamethrowerGesture, this.simulationTime))
          : null;
        if (pose) {
          fill.position.set(pose.x, pose.y, pose.z);
          fill.distance = pose.distance;
          fill.intensity = pose.intensity;
        } else {
          fill.intensity = Math.max(0, fill.intensity * Math.exp(-lightingDelta * 5));
        }
      }

      // V2 is a single fixed CPU-updated instanced-quad pool. It mutates preallocated
      // typed arrays only while particles are alive and disables its draw when
      // empty. Visual time follows simulated time and freezes with Pause.
      this.updateInteractionParticles(
        controls.paused ? 0 : delta * Math.max(0, controls.simulationSpeed),
      );

      const renderCpuStart = performance.now();
      this.uRenderFrameIndex.value = (this.uRenderFrameIndex.value + 1) % 65_536;
      measureRuntimeScope('volume.render-postprocess', () => renderWithFlamethrowerShake(this));
      this.lastRenderedControls = controls;
      if (controls.paused) this.lastPausedRenderTime = timeMilliseconds;
      this.lastRenderCpuMs = performance.now() - renderCpuStart;
      this.lastFrameCpuMs = performance.now() - frameCpuStart;
      if (rawDelta > 0) {
        recordRenderedFrameInterval({
          intervalMs: rawDelta * 1000,
          frameCpuMs: this.lastFrameCpuMs,
          simulationCpuMs: this.lastSimulationCpuMs,
          renderCpuMs: this.lastRenderCpuMs,
          backend: 'volume3d',
          paused: controls.paused,
        });
      }
      pushMetricSample(this.frameCpuSamples, this.lastFrameCpuMs);
      pushMetricSample(this.simulationCpuSamples, this.lastSimulationCpuMs);
      pushMetricSample(this.renderCpuSamples, this.lastRenderCpuMs);

      this.frameCounter += 1;
      const now = performance.now();
      if (!this.finalizeGpuPassCapture()) this.scheduleGpuTimingResolve(now);
      if (now - this.fpsWindowStart >= 500) {
        this.gpuResources.observe(this.renderer.info.memory, 'ressources Three Volume3D');
        const fps = this.frameCounter * 1000 / (now - this.fpsWindowStart);
        this.frameCounter = 0;
        this.fpsWindowStart = now;
        // metrics path: structural cache + dynamic patch (less CPU than full rebuild).
        const emitterScene = this.getEmitterSceneInfo({ metrics: true });
        const selectedEmitter = emitterScene.emitters.find(
          (emitter) => emitter.id === emitterScene.selectedEmitterId,
        ) ?? emitterScene.emitters[0] ?? null;
        const selectedModel = selectedEmitter?.model ?? null;
        const metrics = {
          fps,
          frameCpuMs: this.lastFrameCpuMs,
          frameCpuP50Ms: percentile(this.frameCpuSamples, 0.5),
          frameCpuP95Ms: percentile(this.frameCpuSamples, 0.95),
          frameIntervalMs: this.frameIntervalSamples.at(-1) ?? 0,
          frameIntervalP50Ms: percentile(this.frameIntervalSamples, 0.5),
          frameIntervalP95Ms: percentile(this.frameIntervalSamples, 0.95),
          simulationCpuMs: this.lastSimulationCpuMs,
          simulationCpuP95Ms: percentile(this.simulationCpuSamples, 0.95),
          renderCpuMs: this.lastRenderCpuMs,
          renderCpuP95Ms: percentile(this.renderCpuSamples, 0.95),
          gpuTimingStatus: this.gpuTimingStatus,
          gpuComputeMs: this.lastGpuComputeMs,
          gpuComputeP50Ms: percentile(this.gpuComputeSamples, 0.5),
          gpuComputeP95Ms: percentile(this.gpuComputeSamples, 0.95),
          gpuRenderMs: this.lastGpuRenderMs,
          gpuRenderP50Ms: percentile(this.gpuRenderSamples, 0.5),
          gpuRenderP95Ms: percentile(this.gpuRenderSamples, 0.95),
          gpuTimingSamples: Math.max(
            this.gpuComputeSamples.length,
            this.gpuRenderSamples.length,
          ),
          gpuResources: this.gpuResources.snapshot(),
          substeps: this.lastSubsteps,
          dispatches: this.lastDispatches,
          simulatedSeconds: this.simulationTime,
          droppedSimulationSeconds: this.droppedSimulationSeconds,
          overloadFrames: this.overloadFrames,
          pressureIterations: Math.round(controls.pressureIterations),
          simulationQuality: controls.simulationQuality ?? 1,
          effectivePressureIterations: pressureIterations,
          raySteps: Math.round(controls.raySteps),
          effectiveRaySteps: this.lastEffectiveRaySteps,
          adaptiveRayActive: this.adaptiveRayActive,
          hybridMode: this.hybridBudget?.mode ?? 'balanced',
          hybridQualityRetention: this.hybridBudget?.qualityRetention ?? 1,
          adaptivePressureActive: this.hybridBudget?.adaptivePressureActive ?? false,
          adaptiveScaleActive: this.hybridBudget?.adaptiveScaleActive ?? false,
          adaptiveSubstepsActive: this.hybridBudget?.adaptiveSubstepsActive ?? false,
          maxSubstepsBudget: this.hybridBudget?.maxSubsteps ?? MAX_SIMULATION_STEPS,
          effectiveRenderScale: this.hybridBudget?.effectiveRenderScale ?? controls.renderScale,
          renderScale: controls.renderScale,
          grid: [this.gridX, this.gridY, this.gridZ],
          voxels: this.cellCount,
          emissionEnabled: controls.emissionEnabled,
          debugView: controls.debugView,
          sliceAxis: controls.sliceAxis,
          slicePosition: controls.slicePosition,
          suspended: this.suspended,
          canvasWidth: this.canvasWidth,
          canvasHeight: this.canvasHeight,
          pixelRatio: this.renderer.getPixelRatio?.()
            ?? Math.min(window.devicePixelRatio || 1, this.profile.maxPixelRatio),
          estimatedTextureMiB: this.profile.estimatedTextureMiB,
          estimatedWorkingSetMiB: this.profile.estimatedWorkingSetMiB,
          emitterSource: selectedModel?.source ?? 'teapot',
          emitterName: selectedModel?.name ?? '—',
          emitterPrimitiveCount: selectedModel?.primitives.length ?? 0,
          emitterSelectedPrimitiveCount: selectedModel?.selectedPrimitiveIds.length ?? 0,
          emitterTriangleCount: selectedModel?.selectedTriangles ?? 0,
          emitterSurfaceArea: selectedModel?.selectedArea ?? 0,
          emitterSampleCount: selectedEmitter?.allocatedSampleCount ?? 0,
          emitterBoundsSize: selectedEmitter?.worldBoundsSize ?? [0, 0, 0],
          emitterBoundsCenter: selectedEmitter?.worldBoundsCenter ?? [0, 0, 0],
          emissionAccumulatorMiB: this.profile.estimatedEmissionAccumulatorMiB,
          emitterCount: emitterScene.emitters.length,
          activeEmitterCount: emitterScene.activeEmitterCount,
          emittedSampleWork: this.lastEmittedSampleWork,
          activeEmitterSlots: this.lastActiveEmitterSlots,
          resolveDispatched: this.lastResolveDispatched,
          selectedEmitterId: emitterScene.selectedEmitterId,
          totalEmitterRequestedSamples: emitterScene.requestedSamples,
          combinedEmitterBoundsSize: emitterScene.combinedBoundsSize,
          combinedEmitterBoundsCenter: emitterScene.combinedBoundsCenter,
          timelineTime: emitterScene.timelineTime,
          timelineClearTriggered: emitterScene.timelineClearTriggered,
          domainWorldSize: [
            this.volumeWorldSize.x,
            this.volumeWorldSize.y,
            this.volumeWorldSize.z,
          ],
          domainCenter: [
            this.volumeCenter.x,
            this.volumeCenter.y,
            this.volumeCenter.z,
          ],
          cellWorldSize: [
            this.cellWorldSize.x,
            this.cellWorldSize.y,
            this.cellWorldSize.z,
          ],
          domainBottomY: this.domainBottomY,
          fieldMigration: this.lastFieldMigrationReport
            ? { ...this.lastFieldMigrationReport }
            : null,
          collisionMotionRequestedMode: controls.collisionMotionMode,
          collisionMotionActive: this.collisionMotionActive,
          collisionMotionMethod: this.collisionMotionActive
            ? RIGID_COLLISION_MOTION_METHOD
            : 'static-solid-field-v1',
          collisionMotionApertureMethod: this.collisionMotionActive
            ? RIGID_COLLISION_APERTURE_METHOD
            : this.collisionMetrics.faceApertureMethod,
          collisionMotionEmitterId: this.collisionMotionReference?.emitterId ?? null,
          collisionMotionReferenceRevision: this.collisionMotionReferenceRevision,
          collisionMotionLinearVelocity: this.collisionMotionLinearVelocity.toArray(),
          collisionMotionAngularVelocity: this.collisionMotionAngularVelocity.toArray(),
          collisionMotionLinearSpeed: this.collisionMotionLinearSpeed,
          collisionMotionAngularSpeed: this.collisionMotionAngularSpeed,
          collisionMotionLinearVelocityClamped: this.collisionMotionLinearVelocityClamped,
          collisionMotionAngularVelocityClamped: this.collisionMotionAngularVelocityClamped,
          collisionMotionWallCoupling: this.uCollisionWallCoupling.value,
          collisionMotionUsesWarpedSdfApertures: this.collisionMotionActive,
          collisionMotionFallbackReason: this.collisionMotionFallbackReason,
          collisionEnabled: Boolean(controls.collisionsEnabled),
          collisionStatus: this.collisionStatus,
          collisionGrid: [
            this.collisionGridX,
            this.collisionGridY,
            this.collisionGridZ,
          ],
          collisionTriangleCount: this.collisionMetrics.triangleCount,
          collisionCandidateTests: this.collisionMetrics.candidateTests,
          collisionSurfaceVoxelCount: this.collisionMetrics.surfaceVoxelCount,
          collisionInteriorVoxelCount: this.collisionMetrics.interiorVoxelCount,
          collisionSolidVoxelCount: this.collisionMetrics.solidVoxelCount,
          collisionBoundaryVoxelCount: this.collisionMetrics.boundaryVoxelCount,
          collisionNormalVoxelCount: this.collisionMetrics.normalVoxelCount,
          collisionFaceApertureRequestedMode: this.collisionMetrics.faceApertureRequestedMode,
          collisionFaceApertureMode: this.collisionMetrics.faceApertureMode,
          collisionFaceApertureMethod: this.collisionMetrics.faceApertureMethod,
          collisionFaceApertureFallbackApplied: this.collisionMetrics.faceApertureFallbackApplied,
          collisionFaceApertureFallbackReason: this.collisionMetrics.faceApertureFallbackReason,
          collisionFaceApertureSupersample: this.collisionMetrics.faceApertureSupersample,
          collisionFaceApertureCandidateTests: this.collisionMetrics.faceApertureCandidateTests,
          collisionFaceApertureVoxelCount: this.collisionMetrics.faceApertureVoxelCount,
          collisionFaceApertureSymmetryMismatchCount:
            this.collisionMetrics.faceApertureSymmetryMismatchCount,
          collisionGeometricCellVolumeMethod:
            this.collisionMetrics.geometricCellVolumeMethod,
          collisionGeometricCellVolumeReliable:
            this.collisionMetrics.geometricCellVolumeReliable,
          collisionGeometricCellVolumeTriangleCellTests:
            this.collisionMetrics.geometricCellVolumeTriangleCellTests,
          collisionGeometricCellVolumePartialCellCount:
            this.collisionMetrics.geometricCellVolumePartialCellCount,
          collisionGeometricCellVolumeInconsistentCellCount:
            this.collisionMetrics.geometricCellVolumeInconsistentCellCount,
          collisionGeometricCellVolumeClampedCellCount:
            this.collisionMetrics.geometricCellVolumeClampedCellCount,
          collisionGeometricCellVolumeMeanAxisSpread:
            this.collisionMetrics.geometricCellVolumeMeanAxisSpread,
          collisionGeometricCellVolumeMaximumAxisSpread:
            this.collisionMetrics.geometricCellVolumeMaximumAxisSpread,
          collisionGeometricCellVolumeRelativeError:
            this.collisionMetrics.geometricCellVolumeRelativeError,
          collisionGeometricCellVolumeOrientationFlipped:
            this.collisionMetrics.geometricCellVolumeOrientationFlipped,
          collisionGeometricFaceFractionMethod:
            this.collisionMetrics.geometricFaceFractionMethod,
          collisionGeometricFacePolygonBooleanMethod:
            this.collisionMetrics.geometricFacePolygonBooleanMethod,
          collisionGeometricFaceBooleanSegmentPairTests:
            this.collisionMetrics.geometricFaceBooleanSegmentPairTests,
          collisionGeometricFaceCoplanarOverlapFaceCount:
            this.collisionMetrics.geometricFaceCoplanarOverlapFaceCount,
          collisionGeometricFaceCoplanarUnionAreaSaved:
            this.collisionMetrics.geometricFaceCoplanarUnionAreaSaved,
          collisionGeometricFaceContourCoplanarOverlapArea:
            this.collisionMetrics.geometricFaceContourCoplanarOverlapArea,
          collisionGeometricFaceLegacyDifferenceFaceCount:
            this.collisionMetrics.geometricFaceLegacyDifferenceFaceCount,
          collisionGeometricFaceLegacyMaximumDifference:
            this.collisionMetrics.geometricFaceLegacyMaximumDifference,
          collisionGeometricPackedConsistencyMethod:
            this.collisionMetrics.geometricPackedConsistencyMethod,
          collisionGeometricPackedConsistencyReliable:
            this.collisionMetrics.geometricPackedConsistencyReliable,
          collisionGeometricPackedFaceMaximumError:
            this.collisionMetrics.geometricPackedFaceMaximumError,
          collisionGeometricPackedFluidMaximumError:
            this.collisionMetrics.geometricPackedFluidMaximumError,
          collisionGeometricPackedPressureOracleExecuted:
            this.collisionMetrics.geometricPackedPressureOracleExecuted,
          collisionGeometricPackedPressureOracleCellCount:
            this.collisionMetrics.geometricPackedPressureOracleCellCount,
          collisionGeometricPackedPressureOracleMaximumCells:
            this.collisionMetrics.geometricPackedPressureOracleMaximumCells,
          collisionGeometricPackedPressureResidualL2:
            this.collisionMetrics.geometricPackedPressureResidualL2,
          collisionGeometricPackedPressureResidualLInf:
            this.collisionMetrics.geometricPackedPressureResidualLInf,
          collisionGeometricPackedNegativeBoundaryMismatchCount:
            this.collisionMetrics.geometricPackedNegativeBoundaryMismatchCount,
          collisionCoarseFluidVolumeFractionMean:
            this.collisionMetrics.coarseFluidVolumeFractionMean,
          collisionFaceSampleCount: this.collisionMetrics.faceSampleCount,
          collisionFullyOpenFaceCount: this.collisionMetrics.fullyOpenFaceCount,
          collisionPartiallyOpenFaceCount: this.collisionMetrics.partiallyOpenFaceCount,
          collisionFullyClosedFaceCount: this.collisionMetrics.fullyClosedFaceCount,
          collisionMeanFaceOpenFraction: this.collisionMetrics.meanFaceOpenFraction,
          collisionMinimumNonZeroFaceOpenFraction: this.collisionMetrics.minimumNonZeroFaceOpenFraction,
          collisionMaximumPartialFaceOpenFraction: this.collisionMetrics.maximumPartialFaceOpenFraction,
          collisionSmallFluidCellCount: this.collisionMetrics.smallFluidCellCount,
          collisionApertureMinimumFluidFraction: this.uCollisionMinimumFluidFraction.value,
          collisionSmallCellStabilization: controls.collisionSmallCellStabilization,
          collisionSmallCellRedistributionStrength: controls.collisionSmallCellRedistributionStrength,
          collisionSmallCellMinimumOpenFace: controls.collisionSmallCellMinimumOpenFace,
          collisionSmallCellRedistributionMethod:
            smallCellRedistributionMethodForMode(controls.collisionSmallCellStabilization),
          collisionSourceEmitterCount: this.collisionSourceEmitterCount,
          collisionSourcePrimitiveCount: this.collisionSourcePrimitiveCount,
          collisionLeakRisk: this.collisionMetrics.leakRisk,
          collisionClosingChangedVoxelCount: this.collisionMetrics.closingChangedVoxelCount,
          collisionSourceSolidComponentCount: this.collisionMetrics.sourceSolidComponentCount,
          collisionSolidComponentCount: this.collisionMetrics.solidComponentCount,
          collisionSurfaceComponentCount: this.collisionMetrics.surfaceComponentCount,
          collisionInteriorComponentCount: this.collisionMetrics.interiorComponentCount,
          collisionLargestSolidComponentVoxelCount: this.collisionMetrics.largestSolidComponentVoxelCount,
          collisionRemovedComponentCount: this.collisionMetrics.removedComponentCount,
          collisionRemovedVoxelCount: this.collisionMetrics.removedVoxelCount,
          collisionIsolatedSurfaceVoxelCount: this.collisionMetrics.isolatedSurfaceVoxelCount,
          collisionDistanceMethod: this.collisionMetrics.distanceMethod,
          collisionMinimumCellSize: this.collisionMetrics.minimumCellSize,
          collisionDistanceBandWorld: this.collisionMetrics.distanceBandWorld,
          collisionBuildMilliseconds: this.collisionBuildMilliseconds,
          collisionExtractionMilliseconds: this.collisionExtractionMilliseconds,
          collisionHashMilliseconds: this.collisionHashMilliseconds,
          collisionCacheRestoreMilliseconds: this.collisionCacheRestoreMilliseconds,
          collisionVoxelizationMilliseconds: this.collisionVoxelizationMilliseconds,
          collisionUploadMilliseconds: this.collisionUploadMilliseconds,
          collisionCacheHit: this.collisionCacheHit,
          collisionCacheKey: this.collisionCacheKey,
          collisionCacheEntries: this.collisionCacheStats.entries,
          collisionCacheMiB: this.collisionCacheStats.bytes / (1024 * 1024),
          collisionCacheBudgetMiB: this.collisionCacheStats.byteBudget / (1024 * 1024),
          collisionCacheHits: this.collisionCacheStats.hits,
          collisionCacheMisses: this.collisionCacheStats.misses,
          collisionCacheEvictions: this.collisionCacheStats.evictions,
          collisionFieldMiB: this.profile.estimatedCollisionFieldMiB,
          collisionRevision: this.collisionRevision,
          collisionWarnings: [...this.collisionMetrics.warnings],
          capabilities: this.capabilities,
        };
        this.latestMetrics = metrics;
        this.onMetrics?.(metrics);
        this.publishEmitterInfo(emitterScene);
      }
    });
  }

  assertAlive(options = {}) {
    if (this.disposed) {
      throw new Error('VolumeFireEngine a été détruit pendant son initialisation.');
    }
    if (
      !options.allowLookComparison
      && (this.lookComparisonCaptureInProgress || this.lookComparisonEngineLock)
    ) {
      throw new Error('Une comparaison look A/B Volume3D est déjà en cours.');
    }
  }

  createLookComparisonHost() {
    const engine = this;
    let frameDriver = null;
    let ambientPresentation = null;
    let captureCanvas = null;
    let captureContext = null;
    return {
      acquireEngineLock() {
        if (
          engine.lookComparisonEngineLock
          || engine.lookComparisonCaptureInProgress
          || engine.snapshotCaptureInProgress
          || engine.deterministicFrameCaptureInProgress
          || engine.lookComparisonFaulted
        ) {
          return false;
        }
        engine.lookComparisonEngineLock = true;
        engine.lookComparisonCaptureInProgress = true;
        engine.lookComparisonInvalidated = null;
        engine.lookComparisonLiveControls = { ...engine.controlsSnapshot };
        return true;
      },
      async releaseEngineLock() {
        try {
          await frameDriver?.release();
        } catch (error) {
          engine.lookComparisonFaulted = true;
          throw error;
        } finally {
          if (captureCanvas) { captureCanvas.width = 1; captureCanvas.height = 1; }
          captureCanvas = null;
          captureContext = null;
          engine.lookComparisonFrameDriver = null;
          engine.lookComparisonEngineLock = false;
          engine.lookComparisonCaptureInProgress = false;
          engine.lookComparisonLiveControls = null;
        }
      },
      isDisposed() {
        return engine.disposed === true;
      },
      isDeviceLost() {
        return engine.gpuDeviceLost === true;
      },
      generation() {
        return engine.lookComparisonGeneration;
      },
      snapshotRestorableState() {
        ambientPresentation = engine.captureAmbientEmberPresentation();
        return {
          controls: { ...engine.controlsSnapshot },
          ambientEmbers: ambientPresentation,
          hybridPolicyOverride: engine.hybridPolicyOverride,
          hybridBudget: engine.hybridBudget ? { ...engine.hybridBudget } : null,
          lastEffectiveRaySteps: engine.lastEffectiveRaySteps,
          adaptiveRayActive: engine.adaptiveRayActive,
          lastEffectiveRenderScale: engine.lastEffectiveRenderScale,
          lastRenderScaleAppliedAt: engine.lastRenderScaleAppliedAt,
          renderFrameIndex: engine.uRenderFrameIndex.value,
          cameraPosition: engine.camera.position.clone(),
          cameraQuaternion: engine.camera.quaternion.clone(),
          fov: engine.camera.fov,
          near: engine.camera.near,
          far: engine.camera.far,
          aspect: engine.camera.aspect,
          orbitTarget: engine.orbitControls.target.clone(),
          orbitEnabled: engine.orbitControls.enabled,
          dragEnabled: engine.dragControls?.enabled ?? false,
        };
      },
      async freeze() {
        engine.lookComparisonCaptureInProgress = true;
        frameDriver = new FrozenRendererFrames(
          engine.renderer,
          () => engine.disposed || engine.gpuDeviceLost,
          () => !engine.ownsRenderer || (!engine.disposed && !engine.gpuDeviceLost),
        );
        engine.lookComparisonFrameDriver = frameDriver;
        if (engine.orbitControls) engine.orbitControls.enabled = false;
        if (engine.dragControls) engine.dragControls.enabled = false;
        engine.cameraNavigator?.blur?.();
        await frameDriver.freeze();
      },
      async waitSubmittedCommands() {
        engine.assertAlive({ allowLookComparison: true });
        await engine.device.queue.onSubmittedWorkDone();
      },
      applyLook(admission, side) {
        engine.assertAlive({ allowLookComparison: true });
        if (ambientPresentation) engine.restoreAmbientEmberPresentation(ambientPresentation);
        const look = side === 'a' ? admission.aEffective : admission.bEffective;
        const quality = admission.quality;
        const controls = {
          ...(engine.lookComparisonLiveControls ?? engine.controlsSnapshot),
          ...look.values,
          qualityPolicy: 'fixed',
          raySteps: quality.rayStepsEffective,
          renderScale: quality.renderScaleEffective,
          denoise: quality.denoiseEffective,
          denoiseStrength: quality.denoiseStrengthEffective,
          denoiseMode: quality.denoiseModeEffective,
          temporalDenoise: false,
          paused: true,
          debugView: 'beauty',
        };
        engine.hybridPolicyOverride = 'capture';
        engine.applyControls(controls, true);
        engine.uRenderFrameIndex.value = quality.seed;
      },
      render() {
        return frameDriver.render(() => {
          engine.assertAlive({ allowLookComparison: true });
          if (engine.lookComparisonInvalidated) {
            throw new Error(`Comparaison invalidée (${engine.lookComparisonInvalidated}).`);
          }
          const width = engine.canvas.width, height = engine.canvas.height;
          if (!captureCanvas) {
            // One explicit CPU image plate; no simulation texture or readback loop.
            if (width * height * 4 > 64 * 1024 * 1024) {
              throw new Error('La plaque de capture dépasse le budget de 64 Mio.');
            }
            captureCanvas = document.createElement('canvas');
            captureCanvas.width = width;
            captureCanvas.height = height;
            captureContext = captureCanvas.getContext('2d');
            if (!captureContext) throw new Error('Canvas 2D indisponible pour la comparaison.');
          }
          if (captureCanvas.width !== width || captureCanvas.height !== height) {
            throw new Error('Les dimensions du canvas ont changé pendant la comparaison.');
          }
          engine.renderPipeline.render();
          // Preserve the just-rendered WebGPU frame before presentation clears it.
          captureContext.drawImage(engine.canvas, 0, 0);
        });
      },
      async waitForQueue() {
        engine.assertAlive({ allowLookComparison: true });
        await engine.device.queue.onSubmittedWorkDone();
      },
      async encodePng() {
        engine.assertAlive({ allowLookComparison: true });
        return await new Promise((resolve) => {
          captureCanvas.toBlob((result) => resolve(result), 'image/png');
        });
      },
      restore(state) {
        if (engine.disposed || engine.gpuDeviceLost) return;
        engine.hybridPolicyOverride = state.hybridPolicyOverride ?? null;
        engine.applyControls({ ...state.controls }, true);
        if (state.hybridBudget) {
          engine.hybridBudget = { ...state.hybridBudget };
        }
        engine.lastEffectiveRaySteps = state.lastEffectiveRaySteps;
        engine.adaptiveRayActive = state.adaptiveRayActive;
        engine.lastEffectiveRenderScale = state.lastEffectiveRenderScale;
        engine.lastRenderScaleAppliedAt = state.lastRenderScaleAppliedAt;
        if (engine.volumeMaterial) {
          engine.volumeMaterial.steps = state.lastEffectiveRaySteps;
        }
        if (engine.volumeShadowMesh?.material) {
          engine.volumeShadowMesh.material.steps = Math.max(
            8,
            Math.round(state.lastEffectiveRaySteps * 0.5),
          );
        }
        engine.volumePass?.setResolutionScale?.(state.lastEffectiveRenderScale);
        engine.uDenoiseStrength.value = state.controls.denoise && state.adaptiveRayActive
          ? Math.min(1, state.controls.denoiseStrength * 1.12 + 0.03)
          : state.controls.denoiseStrength;
        engine.uRenderFrameIndex.value = state.renderFrameIndex;
        engine.camera.position.copy(state.cameraPosition);
        engine.camera.quaternion.copy(state.cameraQuaternion);
        engine.camera.fov = state.fov;
        engine.camera.near = state.near;
        engine.camera.far = state.far;
        engine.camera.aspect = state.aspect;
        engine.camera.updateProjectionMatrix();
        engine.orbitControls.target.copy(state.orbitTarget);
        engine.orbitControls.enabled = state.orbitEnabled;
        if (engine.dragControls) engine.dragControls.enabled = state.dragEnabled;
        engine.restoreAmbientEmberPresentation(state.ambientEmbers);
        engine.lastRenderedControls = null;
        engine.applyLookComparisonPendingResize();
      },
      suspendUntilRecovery(reason) {
        engine.lookComparisonFaulted = true;
        engine.onStatus?.(`Comparaison A/B interrompue : ${reason}`);
      },
      markInvalid(reason) {
        engine.lookComparisonInvalidated = reason;
        void frameDriver?.cancelFrame(new Error(`Comparaison invalidée (${reason}).`));
      },
      invalidReason() {
        return engine.lookComparisonInvalidated;
      },
      clearPreviousFrameTime() {
        engine.previousFrameTime = undefined;
      },
      async hashPng(blob) {
        return sha256Hex(blob);
      },
      simulationTimeSeconds() {
        return engine.simulationTime;
      },
      engineGeneration() {
        return engine.lookComparisonGeneration;
      },
      sceneRevision() {
        return engine.emitterSceneRevision ?? 0;
      },
      collisionRevision() {
        if (!engine.controlsSnapshot?.collisionsEnabled) {
          return { available: false, reason: 'collision-disabled' };
        }
        return { available: true, value: engine.collisionRevision };
      },
      storeMutations() {
        return 0;
      },
      simulationSteps() {
        return 0;
      },
    };
  }

  async captureLookComparisonBlobPair(input) {
    this.assertAlive();
    return runLookComparisonCapture({
      ...input,
      host: this.createLookComparisonHost(),
    });
  }

  dispose() {
    if (this.disposed) return;
    const sharedComputeNodes = this.ownsRenderer ? [] : [...new Set(Object.values(this).filter(value => value?.isComputeNode))];
    const sharedStorageAttributes = this.ownsRenderer ? [] : [...new Set(Object.values(this).flatMap(value => {
      const attribute = value?.isStorageBufferAttribute || value?.isStorageInstancedBufferAttribute ? value : value?.value;
      return attribute?.isStorageBufferAttribute || attribute?.isStorageInstancedBufferAttribute ? [attribute] : [];
    }))];
    void this.lookComparisonFrameDriver?.cancelFrame(new Error('Runtime de capture détruit.'));
    this.disposed = true;
    this.unregisterDeviceLossObserver?.();
    this.activeBakeCheckpoint?.dispose();
    this.activeAlphaCoverageCapture?.dispose();
    this.lookComparisonGeneration += 1;
    this.lookComparisonInvalidated = 'dispose';
    this.gpuTimingGeneration += 1;
    const gpuPassCapture = this.pendingGpuPassCapture ?? this.activeGpuPassCapture?.request;
    if (gpuPassCapture) {
      clearTimeout(gpuPassCapture.timeoutId);
      gpuPassCapture.reject(new Error('Capture GPU annulée : runtime détruit.'));
    }
    this.pendingGpuPassCapture = null;
    this.activeGpuPassCapture = null;
    this.emitterLoadGeneration += 1;
    this.gpuTimingPending = false;
    this.gpuTimingPendingGeneration = -1;
    this.running = false;
    // Stop the animation loop before any resource teardown so no new
    // timestamp queries are scheduled against a dying device.
    if (this.ownsRenderer) this.renderer?.setAnimationLoop(null);
    this.clearInteractionCapsuleBuffer();
    this.matchPresentation?.dispose();
    this.matchPresentation = null;
    this.matchInteraction = null;
    if (this.collisionBuildTimer !== null) {
      clearTimeout(this.collisionBuildTimer);
      this.collisionBuildTimer = null;
    }
    this.collisionBuildGeneration += 1;
    this.collisionExtractionAbortController?.abort();
    this.collisionExtractionAbortController = null;
    this.solidVoxelizer?.dispose();
    this.geometricFaceFractions?.dispose();
    this.smallCellStudy?.dispose();
    this.collisionDiagnostics?.dispose();
    this.rigidMotionCampaignGeneration += 1;
    this.stopScriptedRigidMotion({ restoreBase: false, announce: false });
    this.rigidMotionDiagnostics?.dispose();
    document.removeEventListener('visibilitychange', this.handleVisibility);
    if (this.ownsRenderer) noteFrameIntervalGap('backend-switch');
    if (this.cameraNavigator) {
      window.removeEventListener('keydown', this.cameraNavigator.handleKeyDown);
      window.removeEventListener('keyup', this.cameraNavigator.handleKeyUp);
      window.removeEventListener('blur', this.cameraNavigator.blur);
      this.cameraNavigator.blur();
      this.cameraNavigator = null;
    }
    this.resizeObserver?.disconnect();
    safeDispose(this.dragControls);
    safeDispose(this.orbitControls);
    safeDispose(this.bloomPass);
    safeDispose(this.temporalPass);
    safeDispose(this.sharpenPass);
    safeDispose(this.blurredVolumePass);
    safeDispose(this.blurredVolumePass);
    safeDispose(this.volumePass);
    safeDispose(this.scenePass);
    safeDispose(this.renderPipeline);
    disposeSceneLightCache(this);
    disposeEmissionReconstruction(this);
    safeDispose(this.commitAdvectedDyePass);
    this.woodVfxPresentation?.dispose();
    this.woodVfxPresentation = null;
    for (const record of this.emitters.values()) {
      safeDispose(record.emitPass);
      disposeObjectTree(record.root);
    }
    this.emitters.clear();
    this.emitterOrder.length = 0;
    this.selectedEmitterId = null;
    for (const material of this.materials) safeDispose(material);
    for (const geometry of this.geometries) safeDispose(geometry);
    for (const texture of this.textures) safeDispose(texture);
    if (this.environmentTarget) {
      if (this.scene) this.scene.environment = null;
      safeDispose(this.environmentTarget);
      this.environmentTarget = null;
    }
    safeDispose(this.interactionFillLight);
    this.interactionFillLight = null;
    // ComputeNode.dispose releases its pipeline/bindings in pinned r185.
    // Storage attributes have no public dispose; the backend release method is
    // checked before initialization, as for the existing scene-light cache.
    for (const node of sharedComputeNodes) safeDispose(node);
    for (const attribute of sharedStorageAttributes) {
      const backend = this.renderer?.backend;
      if (backend?.has(attribute) && backend.get(attribute).buffer) backend.destroyAttribute(attribute);
    }
    this.scene?.removeFromParent();
    this.scene?.clear();
    if (this.ownsRenderer) safeDispose(this.renderer);
  }

}

attachVolumeEmitterSceneOps(VolumeFireEngineImpl);
attachVolumeCollisionFieldOps(VolumeFireEngineImpl);
attachVolumeDiagnosticOps(VolumeFireEngineImpl);
attachVolumeRenderOps(VolumeFireEngineImpl);
attachVolumeSimulationStepOps(VolumeFireEngineImpl);
attachVolumeInteractionOps(VolumeFireEngineImpl);
attachVolumeAmbientEmberOps(VolumeFireEngineImpl);
attachVolumeMatchOps(VolumeFireEngineImpl);
attachVolumeBreathOps(VolumeFireEngineImpl);
attachVolumeBurstOps(VolumeFireEngineImpl);
attachVolumeChallengeOps(VolumeFireEngineImpl);

/** Engine instance type including prototype-attached emitter/collision/diagnostic ops. */
export type VolumeFireEngine = VolumeFireEngineImpl
  & VolumeEngineCoreHost
  & typeof volumeEmitterSceneOps
  & typeof volumeCollisionFieldOps
  & typeof volumeDiagnosticOps
  & typeof volumeRenderOps
  & typeof volumeSimulationStepOps
  & typeof volumeInteractionOps
  & typeof volumeAmbientEmberOps
  & typeof volumeMatchOps
  & typeof volumeBreathOps
  & typeof volumeBurstOps
  & typeof volumeChallengeOps;

/** Constructible runtime engine with attached modular ops. */
export const VolumeFireEngine = VolumeFireEngineImpl as unknown as {
  new (...args: ConstructorParameters<typeof VolumeFireEngineImpl>): VolumeFireEngine;
};
