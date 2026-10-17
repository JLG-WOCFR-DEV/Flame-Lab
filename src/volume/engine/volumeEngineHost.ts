/**
 * Typed host surface for Volume3D mixin ops.
 * T5.1 typed render ops; later mixins share `VolumeEngineCoreHost`.
 * `VolumeFireEngine.ts` itself stays `@ts-nocheck` (class-field
 * declarations would change runtime under useDefineForClassFields).
 */
import type { Texture, Vector3 } from 'three';
import type * as THREE from 'three/webgpu';
import type {
  VolumeBrowserBaselineFixture,
  VolumeControls,
  VolumeDebugView,
  VolumeEmitterLifecycleState,
  VolumeEmitterModelInfo,
  VolumeEmitterSceneInfo,
  VolumeEmitterSettings,
  VolumeSceneTransformSnapshot,
  VolumeSliceAxis,
} from '../../types';
import type { VolumeQualityProfile } from '../quality';
import type { FlameVolumeMaterial } from '../render/FlameVolumetricLightingModel';
import type { SurfaceEmitterCatalog } from '../SurfaceEmitterSampler';
import type { EmitterLifecycleRuntime } from '../multiEmitter';
import type { VolumeTemporalMeanNode } from '../render/VolumeTemporalMeanNode';
import type { SurfaceMaterialAuthorState } from '../../interactions/materialPresets';

/**
 * Shared TSL stand-in. `ReturnType<typeof float>` is too narrow: r185 types
 * float/vec/pass as incompatible generics, which is unusable for this graph.
 * One alias beats scattered `any`.
 */
export type TslNode = any;

export type TslUniform = TslNode;
export type TslTexture3DNode = TslNode;
export type TslPassNode = TslNode;
export type TslBloomNode = TslNode;

/** Fields the mixin writes that the nocheck material class does not declare. */
export type FlameVolumeMaterialHost = FlameVolumeMaterial & {
  steps: number;
  offsetNode: TslNode;
  flameSampleNode: TslNode;
  flameOpticalNode: TslNode;
  flameExtinctionGainNode: TslNode | null;
  flameColorActive: boolean;
  flameDetailActive: boolean;
  flameOpticalActiveNode: TslNode;
  flameDepthRefinementNode: TslNode;
  flameBoundsMinNode: TslNode | null;
  flameBoundsMaxNode: TslNode | null;
  scatteringNode: TslNode;
  scatteringEmissiveNode: TslNode;
  flameReconstructedEmissionNode?: TslNode;
  flameCompositeMode: 'legacy' | 'transmittance';
  depthNode: TslNode | null;
};

export interface VolumeRenderEmitterRecord {
  pointLight: THREE.Light;
}

export interface VolumeRenderHost {
  uSteamActiveCount:TslNode;
  steamAppearanceSlots:import('./volumeSteamAppearance').SteamAppearanceHost['steamAppearanceSlots'];
  profile: VolumeQualityProfile;
  controlsSnapshot: VolumeControls;
  renderer: THREE.WebGPURenderer;
  studioRoom?: THREE.Mesh;
  ambientLight?: THREE.AmbientLight;
  hemiLight?: THREE.HemisphereLight;
  scene: THREE.Scene;
  renderScene?: THREE.Scene;
  camera: THREE.Camera;
  textures: Texture[];
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
  volumeCenter: Vector3;
  volumeWorldSize: Vector3;
  gridX: number;
  gridY: number;
  gridZ: number;
  keyLight: THREE.Light;
  emitters: Map<string, VolumeRenderEmitterRecord>;
  emitterSceneRevision: number;
  getVoxelCoord(index: TslNode): TslNode;
  coordToUVW(coord: TslNode): TslNode;

  flameDebugView?: 'flame' | 'vorticity' | null;
  flameA: THREE.Texture;
  uFlameEnabled: TslNode;
  uFlameOpticalActive: TslNode;
  uFlameOpacity: TslNode;
  uFlameBrightness: TslNode;
  uFlameReconstruction: TslNode;
  uFlameCameraForwardDepth: TslNode;
  flameRenderOptions?: import('../flameOptics').FlameRenderOptions;
  flameFieldReady?: boolean;
  uFlameViewRange: TslNode;
  uVorticityViewRange: TslNode;
  velocityA: THREE.Texture;
  pressureA: THREE.Texture;
  divergence: THREE.Texture;
  curlNoise: THREE.Texture;
  dyeReadNode: TslTexture3DNode;
  coarseDensityNode: TslTexture3DNode | null;
  solidFieldNode: TslTexture3DNode | null;
  solidGeometryFieldNode: TslTexture3DNode | null;
  solidApertureFieldNode: TslTexture3DNode;

  blackbodyLutTexture: THREE.DataTexture | null;
  blueNoiseTexture: THREE.DataTexture | null;
  flameDetailNoiseTexture: THREE.Data3DTexture | null;
  volumeMaterial: FlameVolumeMaterialHost | null;
  volumeMesh: THREE.Mesh | null;
  volumeShadowMesh: THREE.Mesh | null;
  renderPipeline: THREE.RenderPipeline | null;
  scenePass: TslPassNode | null;
  volumePass: TslPassNode | null;
  blurredVolumePass: TslNode | null;
  bloomPass: TslBloomNode | undefined;
  temporalPass: VolumeTemporalMeanNode | undefined;
  sharpenPass: TslNode | undefined;
  lastPostState: string;

  uVolumeCenter: TslNode;
  uVolumeWorldSize: TslNode;
  uVolumeEdgeSoftness: TslNode;
  uVolumeDiagonal: TslNode;
  uCoarseEmptyThreshold: TslNode;
  uEmptySpaceDensityDetail: TslNode;
  uEmptySpaceDensityScatter: TslNode;
  uEmptySpaceDensityEmissive: TslNode;
  uRenderFrameIndex: TslNode;
  uTemporalJitter: TslUniform;
  uKeyLightPosition: TslNode;
  uShadowAbsorption: TslNode;
  uShadowAmbient: TslNode;
  uMultiScattering: TslNode;
  uPowderStrength: TslNode;
  uAsymmetry: TslNode;
  uFireEndColor: TslNode;
  uFireMidColor: TslNode;
  uFireStartColor: TslNode;
  uFireBlackbodyTemperature: TslNode;
  uFireBlackbodyMix: TslNode;
  uFireIntensity: TslNode;
  uVolumeEmissionGain: TslNode;
  uFlameDetail: TslUniform;
  uTime: TslUniform;
  uEmissionGamma: TslUniform;
  uFlameBlueStrength: TslUniform;
  uFlameBlueColor: TslUniform;
  uSootStrength: TslUniform;
  uSootAbsorption: TslUniform;
  uFireGlowSpread: TslNode;
  uSaturation: TslNode;
  uFireHue: TslNode;
  uDenoiseStrength: TslUniform;
  uSlicePosition: TslNode;
  uCollisionCurrentToReference: TslNode;
  uCollisionReferenceToCurrent: TslNode;
  uCollisionMotionEnabled: TslNode;
  uDiagnosticGain: TslNode;
  uToneContrast: TslNode;
  uToneLift: TslNode;
}

export type VolumeRenderOpsCtor = { prototype: object };

export type { VolumeControls, VolumeDebugView, VolumeSliceAxis };

/** Loose TSL / compute-pass / client stand-in (same rationale as TslNode). */
export type EngineAny = any;

export type VolumePrimitiveEmitterShape = 'sphere' | 'box' | 'cylinder' | 'cone' | 'torus';

export interface VolumeEmitterWindSlot {
  floorBurstEllipse?:{value:{set:(x:number,z:number,rx:number,rz:number)=>void}};
  floorBurstGain?:{value:number};
  centerRadius: { value: { set: (x: number, y: number, z: number, w: number) => void } };
  velocityStrength: { value: { set: (x: number, y: number, z: number, w: number) => void } };
  emissionInject?: { value?: { set: (x: number, y: number, z: number) => void } };
  surfaceLocalSeed?: { value: number };
  activity: { value: number };
}

export interface VolumeEmitterRecord {
  id: string;
  slot: number;
  assetId: string | null;
  sourceFiles: File[];
  root: THREE.Object3D;
  catalog: SurfaceEmitterCatalog & { selectedArea?: number };
  info: VolumeEmitterModelInfo | null;
  selectedPrimitiveIds: string[];
  material: SurfaceMaterialAuthorState;
  settings: VolumeEmitterSettings;
  woodVfxState?: import('../../interactions/woodVfxSource').WoodVfxState | null;
  lifecycle: VolumeEmitterLifecycleState;
  envelope: number;
  state?: VolumeEmitterLifecycleState;
  sampleOffset: number;
  allocatedSampleCount: number;
  requestedSampleCount: number;
  localCenter: THREE.Vector3;
  localSize: THREE.Vector3;
  worldCenter: THREE.Vector3;
  worldBounds: THREE.Box3;
  worldBoundsSize: THREE.Vector3;
  worldBoundsCenter: THREE.Vector3;
  emissionLocalBounds: THREE.Box3;
  emissionWorldBounds: THREE.Box3;
  emissionWorldCenter: THREE.Vector3;
  emissionWorldSize: THREE.Vector3;
  emissionRadius: number;
  previousPosition: THREE.Vector3;
  velocity: THREE.Vector3;
  speed: number;
  radius: number;
  matrixWorldCache: Float32Array;
  spatialMetadataReady: boolean;
  timelineIgniteTriggered: boolean;
  timelineExtinguishTriggered: boolean;
  emissiveMaterials: THREE.Material[];
  pointLight: THREE.Light & { position: THREE.Vector3; layers: { enable: (layer: number) => void } };
  emitPass: EngineAny;
  uMatrix?: TslNode;
  uSampleOffset?: TslNode;
  uSampleCount?: TslNode;
  uDensity?: TslNode;
  uTemperature?: TslNode;
  uArea?: TslNode;
  uEmissionRate?: TslNode;
  uEnvelope?: TslNode;
  uSpeed?: TslNode;
  uMotionBoost?: TslNode;
  uWoodEmissionGains?: TslNode;
  uWoodDoseScale?: TslNode;
}

export interface VolumeCreateEmitterRecordOptions {
  root: THREE.Object3D;
  catalog: SurfaceEmitterCatalog;
  emissiveMaterials?: THREE.Material[];
  settings?: VolumeEmitterSettings;
  select?: boolean;
  id?: string | null;
  slot?: number | null;
  assetId?: string | null;
  sourceFiles?: File[];
  selectedPrimitiveIds?: string[] | null;
  material?: SurfaceMaterialAuthorState;
  lifecycle?: VolumeEmitterLifecycleState;
  envelope?: number;
  transform?: VolumeSceneTransformSnapshot | {
    position: number[];
    quaternion: number[];
    scale: number[];
  } | null;
  timelineIgniteTriggered?: boolean;
  timelineExtinguishTriggered?: boolean;
  deferFinalize?: boolean;
}

export interface VolumeImportEmitterOptions {
  name?: string;
  assetId?: string;
  select?: boolean;
  id?: string | null;
  slot?: number | null;
  selectedPrimitiveIds?: string[] | null;
  material?: SurfaceMaterialAuthorState;
  settings?: VolumeEmitterSettings;
  lifecycle?: VolumeEmitterLifecycleState;
  envelope?: number;
  transform?: VolumeCreateEmitterRecordOptions['transform'];
  timelineIgniteTriggered?: boolean;
  timelineExtinguishTriggered?: boolean;
  deferFinalize?: boolean;
  announce?: boolean;
}

export interface VolumeEmitterAnnounceOptions {
  select?: boolean;
  announce?: boolean;
}

/**
 * Shared engine surface for remaining mixins. Fields used by render ops
 * stay on `VolumeRenderHost`; this host adds scene / collision / diagnostic
 * members plus a typed call surface for sibling methods.
 */
export interface VolumeEngineCoreHost extends VolumeRenderHost {
  quality: string;
  disposed: boolean;
  canvas: HTMLCanvasElement;
  device: GPUDevice;
  onStatus?: ((message: string) => void) | null;
  onEmitterInfo?: ((info: VolumeEmitterSceneInfo) => void) | null;
  simulationTime: number;
  accumulator: number;
  previousFrameTime: number | undefined;
  domainBottomY: number;
  domainMinimum: THREE.Vector3;
  domainMaximum: THREE.Vector3;
  domainPressureDirty: boolean;
  curlNoiseDirty: boolean;
  computeCurlNoisePass: EngineAny;
  domainMetricKey: string;
  snapshotPromise: Promise<unknown> | null;
  snapshotCaptureInProgress: boolean;
  deterministicFrameCaptureInProgress: boolean;
  lookComparisonCaptureInProgress: boolean;
  lookComparisonEngineLock: boolean;
  lookComparisonInvalidated: string | null;
  lookComparisonPendingResize: { width: number; height: number } | null;
  lookComparisonGeneration: number;
  lookComparisonFaulted: boolean;
  gpuDeviceLost: boolean;
  dragControls: EngineAny;
  interactionRaycaster: THREE.Raycaster;
  interactionPointerNdc: THREE.Vector2;
  interactionPickTargets: THREE.Object3D[];
  interactionPickIntersections: THREE.Intersection[];
  interactionPickSeen: Set<THREE.Object3D>;
  interactionPickOwnerByObject: Map<THREE.Object3D, string>;
  interactionPickNormal: THREE.Vector3;
  interactionPickDirection: THREE.Vector3;
  interactionPickUp: THREE.Vector3;
  interactionPickBox: THREE.Box3;
  interactionPickPlane: THREE.Plane;
  interactionPickPoint: THREE.Vector3;
  interactionPickBoxPoint: THREE.Vector3;
  interactiveMaterialsEnabled: boolean;
  breathSerial:number;
  burstProcessedTick:number;
  challengeRun:import('../../challenges/challengeModel').ChallengeRun|null;
  challengeSerial:number;
  prepareChallenge(id:import('../../challenges/challengeModel').ChallengeId):boolean;
  beginChallenge():boolean;
  getChallengeState():import('../../challenges/challengeModel').ChallengeRun|null|undefined;
  advanceChallengeStep():void;
  bakeCaptureInProgress?:boolean;
  burstPreparation?:Promise<boolean>|null;
  burstPreparedPool?:import('../../interactions/interactionParticlePool').InteractionParticlePoolModel|null;
  prepareBurstInteraction():Promise<boolean>;
  burstAvailability(id:string):import('./volumeBurstOps').BurstAvailability;
  triggerBurst(id:string):VolumeEmitterSceneInfo;
  advanceBurstStep():void;
  breathPreparation?:Promise<boolean>|null;
  prepareBreathInteraction():Promise<boolean>;
  pickBreathTarget(x:number,y:number,anchor?:readonly [number,number,number]):import('../../interactions/interactionStroke').VolumeInteractionHit|null;
  queueBreathImpulse(input:import('../../interactions/breathGesture').BreathImpulseRequest):import('../../interactions/breathGesture').BreathOutcome;
  queueSelectionBreath(settings:import('../../interactions/interactionStroke').VolumeInteractionSettings):import('../../interactions/breathGesture').BreathOutcome;
  waterSteam?: import('../../interactions/waterSteam').WaterSteamState | null;
  fuelReactionActive: boolean;
  combustFuelPass: EngineAny;
  commitAdvectedDyePass: EngineAny;
  interactionStrokeQueue: import('../../interactions/interactionStroke').InteractionStrokeV1[];
  interactionSustainStroke: import('../../interactions/interactionStroke').InteractionStrokeV1 | null;
  matchInteraction: import('../../interactions/matchProximity').MatchInteractionState | null;
  matchPresentation: import('../MatchFlamePresentation').MatchFlamePresentation | null;
  matchPreparation: Promise<boolean> | null;
  flamethrowerGesture: import('../../interactions/flamethrowerGesture').FlamethrowerGesture | null;
  interactionSustainParticleAt: number;
  interactionCapsuleAttribute: THREE.StorageBufferAttribute | null;
  interactionCapsuleStorage: EngineAny;
  interactionResolvePass: EngineAny;
  interactionVelocityInjectPass: EngineAny;
  interactionVelocityCommitPass: EngineAny;
  interactionVelocityPending: boolean;
  uInteractionCapsuleCount: TslNode | null;
  createInteractionResolvePass: ((capsules: EngineAny, count: TslNode, directional?: boolean) => EngineAny) | null;
  createInteractionVelocityPasses: ((
    capsules: EngineAny,
    count: TslNode,
  ) => { inject: EngineAny; commit: EngineAny }) | null;
  interactionCapsuleCount: number;
  interactionCapsuleDeferredPointCount: number;
  interactionCapsuleUploadRevision: number;
  interactionCapsuleAllocationCount: number;
  interactionCapsuleReleaseCount: number;
  interactionCapsuleDispatchCount: number;
  interactionCapsuleAppliedPointCount: number;
  ambientEmberStates: Map<string, import('../../interactions/ambientEmbers').AmbientEmberState>;
  interactionParticlePool: import('../../interactions/interactionParticlePool').InteractionParticlePoolModel | null;
  interactionParticleGeometry: THREE.BufferGeometry | null;
  interactionParticleMaterial: THREE.MeshBasicMaterial | null;
  interactionParticleTexture: THREE.DataTexture | null;
  interactionParticleMesh: THREE.InstancedMesh | null;
  interactionParticleMatrix: THREE.Matrix4 | null;
  interactionParticlePosition: THREE.Vector3 | null;
  interactionParticleScale: THREE.Vector3 | null;
  interactionParticleSpawnedCount: number;
  interactionParticleRecycledCount: number;
  interactionParticleAllocationCount: number;
  interactionParticleReleaseCount: number;
  interactionWarmupStatus: 'idle' | 'warming' | 'ready' | 'error';
  interactionWarmupCount: number;
  interactionWarmupGeneration: number;
  interactionWarmupPromise: Promise<import('./volumeInteractionOps').VolumeInteractionCapsuleState> | null;
  floorStain: import('../../interactions/floorStainModel').FloorStainModel | null;
  interactionFillLight: THREE.PointLight | null;
  floorStainTexture: THREE.DataTexture | null;
  floorFilmPresentation: import('../floorFilmPresentation').FloorFilmPresentation | null;
  woodVfxPresentation?: import('../woodVfxPresentation').WoodVfxPresentation | null;
  floorFilmEmissionData: Uint8Array | null;
  floorFilmEmissionTexture: THREE.DataTexture | null;
  floorFilmResolvePass: EngineAny;
  floorFilmInteractionResolvePass: EngineAny;
  createFloorFilmResolvePass: ((film: THREE.DataTexture, capsules?: EngineAny, count?: TslNode | null, directional?: boolean) => EngineAny) | null;
  floor: THREE.Mesh | null;
  surfaceSampleCapacity: number;
  totalSurfaceSampleCount: number;
  totalRequestedSurfaceSamples: number;
  nextEmitterSerial: number;
  emitterLoadGeneration: number;
  emitterOrder: string[];
  selectedEmitterId: string | null;
  emitters: Map<string, VolumeEmitterRecord>;
  emitterSceneRevision: number;
  emitterSceneWarnings: string[];
  combinedEmitterBounds: THREE.Box3;
  combinedEmitterSize: THREE.Vector3;
  combinedEmitterCenter: THREE.Vector3;
  timelineClearTriggered: boolean;
  timelineClearDispatchPending: boolean;
  lastEmitterInfoPublishKey: string;
  metricsEmitterSceneCache: VolumeEmitterSceneInfo | null;
  metricsEmitterSceneCacheRevision: number;
  surfacePositionAttribute: { array: Float32Array; needsUpdate: boolean } | null;
  surfaceNormalAttribute: { array: Float32Array; needsUpdate: boolean } | null;
  emitterWindSlots: VolumeEmitterWindSlot[];
  scriptedRigidMotion: EngineAny;
  rigidMotionCampaignGeneration: number;

  collisionStatus: string;
  collisionRevision: number;
  collisionMetrics: EngineAny;
  collisionBuildTimer: ReturnType<typeof setTimeout> | null;
  collisionMotionFallbackReason: string | null;
  collisionExtractionAbortController: AbortController | null;
  collisionGridX: number;
  collisionGridY: number;
  collisionGridZ: number;
  collisionBuildGeneration: number;
  collisionBuildMilliseconds: number;
  collisionExtractionMilliseconds: number;
  collisionHashMilliseconds: number;
  collisionVoxelizationMilliseconds: number;
  collisionUploadMilliseconds: number;
  collisionCacheHit: boolean;
  collisionCacheRestoreMilliseconds: number;
  collisionCacheStats: EngineAny;
  collisionCacheKey: string | null;
  collisionCacheBudgetMiB: number;
  collisionDirtyReason: string | null;
  collisionBuildPromise: Promise<unknown> | null;
  collisionBuildKey: string | null;
  collisionValidationPromise: Promise<unknown> | null;
  lastCollisionValidationReport: EngineAny;
  lastCollisionTriangleSoup: EngineAny;
  collisionVoxelCount: number;
  collisionSourceEmitterCount: number;
  collisionSourcePrimitiveCount: number;
  solidVoxelizer: EngineAny;
  solidFieldData: EngineAny;
  solidGeometryData: EngineAny;
  solidApertureData: EngineAny;
  solidField: EngineAny;
  solidGeometryField: EngineAny;
  solidApertureField: EngineAny;
  collisionMotionActive: boolean;
  collisionMotionReference: EngineAny;
  collisionMotionReferenceRevision: number;
  collisionMotionPreviousPose: EngineAny;
  collisionMotionMethod: string | null;
  collisionMotionLinearVelocity: EngineAny;
  collisionMotionAngularVelocity: EngineAny;
  collisionMotionLinearSpeed: number;
  collisionMotionAngularSpeed: number;
  collisionMotionLinearVelocityClamped: boolean;
  collisionMotionAngularVelocityClamped: boolean;
  collisionMotionCurrentMatrix: EngineAny;
  collisionMotionCurrentInverse: EngineAny;
  collisionMotionCurrentToReference: EngineAny;
  collisionMotionReferenceToCurrent: EngineAny;
  collisionMotionTemporaryPosition: EngineAny;
  collisionMotionTemporaryQuaternion: EngineAny;
  collisionMotionTemporaryScale: EngineAny;
  collisionMotionTemporaryCenter: EngineAny;
  uCollisionMotionEnabled: TslNode;
  uCollisionWallLinearVelocity: TslNode;
  uCollisionWallAngularVelocity: TslNode;
  uCollisionWallCenter: TslNode;
  uCollisionWallCoupling: TslNode;
  uCollisionsEnabled: TslNode;
  uCollisionMinimumCellSize: TslNode;
  uCollisionDistanceBandWorld: TslNode;
  uCollisionSmallCellOwnershipEnabled: TslNode;
  uCollisionSmallCellRedistributionEnabled: TslNode;
  uCollisionSmallCellRedistributionStrength: TslNode;
  geometricFaceFractions: EngineAny;
  smallCellStudy: EngineAny;
  collisionDiagnostics: EngineAny;
  rigidMotionDiagnostics: EngineAny;
  geometricApertureReferencePromise: Promise<unknown> | null;
  lastGeometricApertureReferenceReport: EngineAny;
  smallCellStudyPromise: Promise<unknown> | null;
  lastSmallCellStudyReport: EngineAny;
  smallCellGpuRhsDiagnosticPromise: Promise<unknown> | null;
  lastSmallCellGpuRhsDiagnosticReport: EngineAny;
  lastOwnershipCsrDiagnosticReport: EngineAny;
  smallCellGpuRhsDiagnosticGeneration: number;
  pressureConvergenceDiagnosticPromise: Promise<unknown> | null;
  lastPressureConvergenceDiagnosticReport: EngineAny;
  pressureConvergenceDiagnosticGeneration: number;
  rigidMotionDiagnosticPromise: Promise<unknown> | null;
  lastRigidMotionDiagnosticReport: EngineAny;
  rigidMotionDiagnosticGeneration: number;
  rigidMotionCampaignPromise: Promise<unknown> | null;
  ownershipCsrStatus: string;
  divergenceRawPass: EngineAny;
  divergenceFinalizePass: EngineAny;
  diagnosticRawRhsBoostPass: EngineAny;
  diagnosticVelocityImpulsePass: EngineAny;
  dyeReadNode: TslTexture3DNode;
  pressureB: EngineAny;
  flameOptions?: import('./volumeFlameOps').FlameRuntimeOptions;
  flameRenderOptions?: import('../flameOptics').FlameRenderOptions;
  flameFieldReady?: boolean;
  clearFlamePass?: EngineAny;
  advectFlamePass?: EngineAny;
  finalizeFlamePass?: EngineAny;
  flameOutputsPass?: EngineAny;
  flameOutputsFinalizePass?: EngineAny;
  flamePostEmissionFusionEnabled?: boolean;
  flameBoundsFusionEnabled?: boolean;
  advectDyeFlameBoundsPass?: EngineAny;
  flameShredPass?: EngineAny;
  flameShredCommitPass?: EngineAny;
  flameExpansionPass?: EngineAny;
  flameExpansionCommitPass?: EngineAny;
  clearFlameBoundsPass?: EngineAny;
  reduceFlameBoundsPass?: EngineAny;
  finalizeFlameBoundsPass?: EngineAny;
  advectVelocityPass: EngineAny;
  advectVelocityForcePass?: EngineAny;
  advectVelocityDirectionalPass?: EngineAny;
  advectVelocityForceDirectionalPass?: EngineAny;
  resolveDirectionalEmissionPass?: EngineAny;
  interactionDirectionalResolvePass?: EngineAny;
  floorFilmDirectionalResolvePass?: EngineAny;
  floorFilmInteractionDirectionalResolvePass?: EngineAny;
  directionalSourceSlots: import('./volumeDirectionalSourceOps').DirectionalSourceHost['directionalSourceSlots'];
  uDirectionalSourceActiveCount: TslNode;
  directionalOriginScratch: THREE.Vector3;
  directionalDirectionScratch: THREE.Vector3;
  resolveEmissionPass: EngineAny;
  jacobiAB: EngineAny;
  jacobiBA: EngineAny;
  authoredFlowForces: import('../authoredFlowForces').AuthoredFlowForce[];
  transientFlowForces?: import('../transientFlowForce').TransientFlowForce[];
  authoredFlowForceSlots: import('./volumeFlowForceOps').FlowForceHost['authoredFlowForceSlots'];
  uFlowForceActiveCount: EngineAny;
  uDt: { value: number };
  uFloorFilmLift: { value: number };
  uTurbulence: { value: number };
  simulationBatches: {
    maintenance: EngineAny[];
    advection: EngineAny[];
    pressure: EngineAny[];
    projection: EngineAny[];
    emission: EngineAny[];
    occupancy: EngineAny[];
    flat: EngineAny[];
  };
  simulationLogicalGroups: Array<{
    id: string;
    label: string;
    timestampId: number;
    nodes: EngineAny[];
  }>;
  clearPrimaryPass: EngineAny;
  clearPressurePass: EngineAny;
  clearEmissionPass: EngineAny;
  vorticityConfinePass: EngineAny;
  vorticityCommitPass: EngineAny;
  projectPass: EngineAny;
  advectDyePass: EngineAny;
  maccormackCorrectDyePass: EngineAny;
  maccormackCommitDyePass: EngineAny;
  downsampleCoarseDensityPass: EngineAny;
  pendingGpuPassCapture: EngineAny;
  activeGpuPassCapture: EngineAny;
  hybridBudget: EngineAny;
  lastEmittedSampleWork: number;
  lastActiveEmitterSlots: number;
  lastResolveDispatched: boolean;

  assertAlive(options?: { allowLookComparison?: boolean }): void;
  getControls(): VolumeControls;
  applyControls(...args: EngineAny[]): EngineAny;
  getImportedEmitterTargetSize(): number;
  createEmitterPass(record: VolumeEmitterRecord): void;
  clampEmitterRecordToDomain(record: VolumeEmitterRecord): boolean;
  rebuildDragControls(): void;
  markCollisionDirty(reason?: string, delay?: number): void;
  reset(options?: { rewindTimeline?: boolean }): void;
  getNativeTexture(...args: EngineAny[]): EngineAny;
  readNativeTexture3D(...args: EngineAny[]): Promise<EngineAny>;
  waitForSimulationAdvance(...args: EngineAny[]): Promise<EngineAny>;
  getLatestMetricsSnapshot(...args: EngineAny[]): EngineAny;
  captureFrameBlob(...args: EngineAny[]): Promise<EngineAny>;
  encodeSimulationStep(controls: VolumeControls): number;
  updateTemporalUniforms(...args: EngineAny[]): EngineAny;
  rebuildOwnershipCsrGpuBuffers(...args: EngineAny[]): EngineAny;
  clearOwnershipCsrGpuBuffers(...args: EngineAny[]): EngineAny;
  getCollisionCacheStatus(...args: EngineAny[]): EngineAny;
  isSelectedRigidCollisionRecord(...args: EngineAny[]): boolean;
  pickInteractionTarget(clientX: number, clientY: number): import('../../interactions/interactionStroke').VolumeInteractionHit | null;
  projectInteractionPreview(hit: import('../../interactions/interactionStroke').VolumeInteractionHit, radius: number): import('../../interactions/interactionPreview').InteractionPreviewProjection | null;
  getInteractionSelectionPoint(emitterId: string, radius: number): readonly [number, number, number] | null;
  resetSceneInteractionFeedback(): import('./volumeInteractionOps').VolumeInteractionCapsuleState;
  getInteractionCapsuleState(): import('./volumeInteractionOps').VolumeInteractionCapsuleState;
  clearInteractionCapsuleBuffer(): import('./volumeInteractionOps').VolumeInteractionCapsuleState;
  prepareInteractiveMaterials(): Promise<import('./volumeInteractionOps').VolumeInteractionCapsuleState>;
  prepareMatchSource(): Promise<boolean>;
  getMatchPlaneBounds(): {minimum:number; maximum:number; initial:number};
  pickMatchPlane(clientX:number,clientY:number,height:number): import('../../interactions/interactionStroke').VolumeInteractionHit | null;
  setMatchSource(point:readonly [number,number,number] | null,radius?:number): boolean;
  advanceMatchSource(delta:number): void;
  updateMatchPresentation(): void;
  resetMatchSource(): void;
  clearInteractionParticlePool(): import('./volumeInteractionOps').VolumeInteractionCapsuleState;
  discardInteractionCapsules(): import('./volumeInteractionOps').VolumeInteractionCapsuleState;
  consumeInteractionCapsules(): import('./volumeInteractionOps').VolumeInteractionCapsuleState;
  resetInteractionParticles(): import('./volumeInteractionOps').VolumeInteractionCapsuleState;
  configureAmbientEmbers(controls: VolumeControls): void;
  advanceAmbientEmbers(deltaSeconds: number, controls: VolumeControls): void;
  captureAmbientEmberPresentation(): import('./volumeAmbientEmberOps').AmbientEmberPresentation;
  restoreAmbientEmberPresentation(saved: import('./volumeAmbientEmberOps').AmbientEmberPresentation): void;
  updateInteractionParticles(deltaSeconds: number): import('./volumeInteractionOps').VolumeInteractionCapsuleState;
  advanceVisualFloorFilm(deltaSeconds: number): void;
  prepareFloorFilmGasEmission(): boolean;
  emitInteractionParticles(
    stroke: import('../../interactions/interactionStroke').InteractionStrokeV1,
  ): import('./volumeInteractionOps').VolumeInteractionCapsuleState;
  setInteractiveMaterialsEnabled(enabled: boolean): import('./volumeInteractionOps').VolumeInteractionCapsuleState;
  queueInteractionStroke(
    stroke: import('../../interactions/interactionStroke').InteractionStrokeV1,
  ): import('./volumeInteractionOps').VolumeInteractionCapsuleState & {
    outcome: import('./volumeInteractionOps').QueueInteractionStrokeOutcome;
  };
  releaseInteractionSustain(options?: { immediate?: boolean }): import('./volumeInteractionOps').VolumeInteractionCapsuleState;
  prepareWaterSteamStep(dt:number):void;

  allocateEmitterSlot(): number;
  createEmitterId(): string;
  createAssetId(): string;
  createEmitterSurfaceMaterial(label?: string): THREE.MeshStandardMaterial;
  attachEmitterWireframe(mesh: THREE.Mesh, color?: number): THREE.LineSegments | null;
  createTeapotModel(name: string): VolumeEmitterModelBundle;
  createGroundFlameModel(name?: string): VolumeEmitterModelBundle;
  createPrimitiveModel(shape: VolumePrimitiveEmitterShape, name: string): VolumeEmitterModelBundle;
  addPrimitiveEmitter(
    shape: VolumePrimitiveEmitterShape,
    options?: VolumeEmitterAnnounceOptions,
  ): VolumeEmitterSceneInfo | null;
  snapEmitterRootToGround(record: VolumeEmitterRecord): boolean;
  syncEmitterPresentation(): void;
  normalizeImportedEmitter(loadedRoot: THREE.Object3D, modelName: string): THREE.Group;
  getDefaultEmitterPosition(index: number): THREE.Vector3;
  createEmitterRecord(options: VolumeCreateEmitterRecordOptions): VolumeEmitterSceneInfo | null;
  addTeapotEmitter(options?: VolumeEmitterAnnounceOptions): VolumeEmitterSceneInfo | null;
  addGroundFlameEmitter(options?: VolumeEmitterAnnounceOptions): VolumeEmitterSceneInfo | null;
  addBuiltinCollisionFixture(
    fixture: VolumeBrowserBaselineFixture,
    options?: { replace?: boolean; announce?: boolean },
  ): VolumeEmitterSceneInfo | null;
  importEmitterFiles(
    files: File[],
    options?: VolumeImportEmitterOptions,
  ): Promise<VolumeEmitterSceneInfo | null>;
  clearEmitterScene(options?: { announce?: boolean }): VolumeEmitterSceneInfo;
  sanitizeEmitterName(name: unknown, fallback?: string): string;
  createUniqueEmitterName(sourceName: string): string;
  renameEmitter(emitterId: string, name: string): VolumeEmitterSceneInfo;
  setEmitterWorldTransform(input?: {
    emitterId?: string | null;
    position?: readonly [number, number, number];
    scale?: readonly [number, number, number];
    quaternion?: readonly [number, number, number, number];
  }): boolean;
  duplicateEmitter(emitterId: string): Promise<VolumeEmitterSceneInfo>;
  removeEmitter(emitterId: string): VolumeEmitterSceneInfo;
  selectEmitter(emitterId: string): VolumeEmitterSceneInfo;
  setEmitterSelection(emitterId: string, selectedPrimitiveIds: string[]): VolumeEmitterSceneInfo;
  updateEmitterSettings(
    emitterId: string,
    patch: Partial<VolumeEmitterSettings>,
  ): VolumeEmitterSceneInfo;
  updateEmitterMaterial(
    emitterId: string,
    patch: Partial<SurfaceMaterialAuthorState>,
  ): VolumeEmitterSceneInfo;
  getEmitterLifecycleRuntime(record: VolumeEmitterRecord): EmitterLifecycleRuntime;
  applyEmitterLifecycleRuntime(
    record: VolumeEmitterRecord,
    runtime: EmitterLifecycleRuntime,
  ): void;
  igniteEmitter(emitterId: string): VolumeEmitterSceneInfo;
  extinguishEmitter(emitterId: string): VolumeEmitterSceneInfo;
  igniteAllEmitters(): VolumeEmitterSceneInfo;
  extinguishAllEmitters(): VolumeEmitterSceneInfo;
  applyEmitterTemplateToAll(settings: Partial<VolumeEmitterSettings>): VolumeEmitterSceneInfo;
  rewindTimeline(): VolumeEmitterSceneInfo;
  repackEmitterSamples(): void;
  hashEmitterId(id: string): number;
  cloneEmitterModelInfo(info: VolumeEmitterModelInfo): VolumeEmitterModelInfo;
  getEmitterSceneInfo(options?: { metrics?: boolean }): VolumeEmitterSceneInfo;
  refreshEmitterSceneInfoDynamic(cached: VolumeEmitterSceneInfo): VolumeEmitterSceneInfo;
  bumpEmitterSceneRevision(): void;
  emitEmitterInfo(): void;
  publishEmitterInfo(info: VolumeEmitterSceneInfo): boolean;
  updateEmitterSpatialMetadata(
    record: VolumeEmitterRecord,
    options?: { force?: boolean },
  ): void;
  updateEmitterUniforms(record: VolumeEmitterRecord,time?:number): void;
  updateAllEmitterUniforms(time?: number): void;
  processEmitterTimeline(controls: VolumeControls, nextTime: number): void;
  resetEmitterTimelineState(): void;
  prepareAuthoredFloorFilms(): void;
  getFloorFilmDomain(): import('../../interactions/floorStainModel').FloorStainDomain;
  igniteAuthoredFloorFilm(record: VolumeEmitterRecord): void;
  stopAuthoredFloorFilm(record: VolumeEmitterRecord): void;
  observeAuthoredFloorFilm(record: VolumeEmitterRecord): 'cold' | 'active' | 'spent' | 'unavailable' | undefined;
  stopScriptedRigidMotion(options?: { restoreBase?: boolean; announce?: boolean }): void;

  captureCollisionDiagnosticInput(): Promise<EngineAny>;
  summarizeCollisionApertureThreshold(minimumFluidFraction?: number): EngineAny;
  assertStaticCollisionDiagnosticFrame(label?: string): void;
  measureCollisionBoundaryDiagnostics(): Promise<EngineAny>;
  runCollisionValidationSuite(...args: EngineAny[]): Promise<EngineAny>;
  getLastCollisionValidationReport(): EngineAny;
  getEmitterRigidCollisionPose(record: VolumeEmitterRecord): EngineAny;
  resetCollisionMotionState(reason?: string | null): void;
  captureCollisionMotionReference(): boolean;
  updateCollisionMotionUniforms(
    deltaSeconds?: number,
    options?: { commitPose?: boolean },
  ): void;
  syncCollisionUniform(): void;
  resetSolidField(status?: string): void;
  getCollisionBuildKey(): string;
  rebuildCollisionForRigidReference(options?: { reason?: string }): Promise<EngineAny>;
  buildCollisionTriangleSoup(signal?: AbortSignal): Promise<EngineAny>;
  rebuildCollisionField(options?: { force?: boolean }): Promise<EngineAny>;

  captureRigidMotionDiagnosticInput(): Promise<EngineAny>;
  measureRigidMotionBoundaryDiagnostics(): Promise<EngineAny>;
  getLatestRigidMotionBoundaryDiagnosticReport(): EngineAny;
  getEmitterTransformSnapshot(record: VolumeEmitterRecord): EngineAny;
  beginScriptedRigidMotion(options?: EngineAny): EngineAny;
  applyScriptedRigidMotionAtTime(simulationTime: number): EngineAny;
  getScriptedRigidMotionState(): EngineAny;
  runRigidMotionTrajectoryCampaign(options?: EngineAny): Promise<EngineAny>;
  runSmallCellConservationStudy(options?: EngineAny): Promise<EngineAny>;
  getLatestSmallCellStudyReport(): EngineAny;
  runSmallCellOwnershipCsrDiagnostic(): Promise<EngineAny>;
  getLatestOwnershipCsrDiagnosticReport(): EngineAny;
  seedUnprojectedVelocityForDiagnostics(options?: EngineAny): EngineAny;
  boostDiagnosticRawRhs(): Promise<EngineAny>;
  runSmallCellGpuRhsDiagnostic(): Promise<EngineAny>;
  getLatestSmallCellGpuRhsDiagnosticReport(): EngineAny;
  runPressureConvergenceDiagnostic(...args: EngineAny[]): Promise<EngineAny>;
  getLatestPressureConvergenceDiagnosticReport(): EngineAny;
  runGeometricApertureReference(): Promise<EngineAny>;
  getLatestGeometricApertureReferenceReport(): EngineAny;
  syncSmallCellStabilizationUniforms(): void;
}

export interface VolumeEmitterModelBundle {
  root: THREE.Object3D;
  catalog: SurfaceEmitterCatalog;
  emissiveMaterials: THREE.Material[];
}
