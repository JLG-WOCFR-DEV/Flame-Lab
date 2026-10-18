import type { DirectionalEmitterSource } from './volume/directionalSource';
import type { VolumeRealismModelId } from './interactions/realism';
import type { SurfaceMaterialAuthorState } from './interactions/materialPresets';
import type { FloorStainSnapshot } from './interactions/floorStainModel';

export type DebugView =
  | 'beauty'
  | 'velocity'
  | 'fuel'
  | 'temperature'
  | 'oxygen'
  | 'soot'
  | 'pressure'
  | 'divergence'
  | 'obstacle'
  | 'cfl';

export const DEBUG_VIEW_INDEX: Record<DebugView, number> = {
  beauty: 0,
  velocity: 1,
  fuel: 2,
  temperature: 3,
  oxygen: 4,
  soot: 5,
  pressure: 6,
  divergence: 7,
  obstacle: 8,
  cfl: 9,
};

export type ObstacleMode = 'none' | 'disc' | 'baffle' | 'pillars';

export const OBSTACLE_MODE_INDEX: Record<ObstacleMode, number> = {
  none: 0,
  disc: 1,
  baffle: 2,
  pillars: 3,
};

export interface FlameControls {
  fuelRate: number;
  fuelWidth: number;
  sourceVelocity: number;
  sourceTemperature: number;
  /** Direct soot density written into the Planar2D scalar source. */
  sootSource: number;
  /** Strength of the temporally coherent, multi-scale smoke stirring force. */
  smokeTurbulence: number;
  buoyancy: number;
  vorticity: number;
  wind: number;
  burnRate: number;
  heatRelease: number;
  cooling: number;
  velocityDissipation: number;
  scalarDissipation: number;
  flameBrightness: number;
  smokeAbsorption: number;
  /** Directional self-shadow strength evaluated in the Planar2D compose pass. */
  smokeShadow: number;
  exposure: number;
  simulationSpeed: number;
  cflNumber: number;
  multigridCycles: number;
  preSmooth: number;
  postSmooth: number;
  coarseSmooth: number;
  obstacleMode: ObstacleMode;
  obstacleX: number;
  obstacleY: number;
  obstacleSize: number;
  obstacleAspect: number;
  obstacleAngle: number;
  obstacleRoundness: number;
  debugView: DebugView;
  paused: boolean;
}

export interface GpuResourceTelemetryEvent {
  sequence: number;
  kind: 'create' | 'destroy' | 'resize';
  reason: string;
  renderTargetDelta: number;
  textureDelta: number;
  bufferDelta: number;
  totalMiBDelta: number;
}

/** CPU-only counters sampled from Three renderer.info; never retains GPU resources. */
export interface GpuResourceTelemetrySnapshot {
  method: 'three-renderer-info-resource-telemetry-v1';
  coverage: 'three-managed';
  sampleCount: number;
  activeRenderTargets: number;
  activeTextures: number;
  activeBuffers: number;
  totalMiB: number;
  textureMiB: number;
  bufferMiB: number;
  peakTotalMiB: number;
  peakRenderTargets: number;
  observedCreates: number;
  observedDestroys: number;
  resizeRequests: number;
  recentEvents: readonly GpuResourceTelemetryEvent[];
}

export interface SimulationMetrics {
  dispatchesPerStep: number;
  /** Recent p95 compute dispatch count across rendered frames. */
  dispatchesPerFrameP95: number;
  /** Recent p95 GPU queue submissions across rendered frames. */
  submissionsPerFrameP95: number;
  substeps: number;
  substepsP95: number;
  /**
   * Legacy Planar2D compatibility alias for requested fixed-step time.
   * This is not the exact time integrated after the GPU CFL clamp.
   */
  simulatedSeconds: number;
  /** CPU-requested fixed-step time submitted to the Planar2D solver. */
  requestedSimulationSeconds?: number;
  /** Exact accumulated GPU CFL time; null while no explicit measurement exists. */
  integratedSimulationSeconds?: number | null;
  /** Identifies the intentionally conservative Planar2D clock contract. */
  simulationTimeMethod?: 'cpu-requested-fixed-step-v1';
  pressureLevels: number;
  cflReductionLevels: number;
  /** Wall-clock FPS of the Planar2D animation loop (display). */
  fps?: number;
  frameCpuMs?: number;
  frameCpuP50Ms?: number;
  frameCpuP95Ms?: number;
  /** Wall interval between rAF callbacks (true frametime, not CPU work). */
  frameIntervalMs?: number;
  frameIntervalP50Ms?: number;
  frameIntervalP95Ms?: number;
  simulationCpuMs?: number;
  simulationCpuP95Ms?: number;
  renderCpuMs?: number;
  renderCpuP95Ms?: number;
  gpuTimingStatus: GpuTimingStatus;
  gpuComputeMs: number;
  gpuComputeP50Ms: number;
  gpuComputeP95Ms: number;
  gpuRenderMs: number;
  gpuRenderP50Ms: number;
  gpuRenderP95Ms: number;
  gpuTimingSamples: number;
  overloadFrames?: number;
  droppedSimulationSeconds?: number;
  /** Ratio of rendered frames that discarded simulation time in the last metrics window. */
  recentOverloadRatio: number;
  recentDroppedSimulationSeconds: number;
  metricWindowSeconds: number;
  canvasWidth: number;
  canvasHeight: number;
  pixelRatio: number;
  /** Effective MAC width currently bound (not the would-be densify target). */
  gridResolution?: number;
  /** UV placement scale: 1 = full domain, < 1 = crop. */
  viewScale?: number;
  capabilities: GpuCapabilitySnapshot | null;
  gpuResources: GpuResourceTelemetrySnapshot;
}

export type RuntimePhase = 'initializing' | 'ready' | 'error';

export interface RuntimeStatus {
  phase: RuntimePhase;
  message: string;
}

export type BackendMode = 'planar2d' | 'volume3d';
export const VOLUME_QUALITY_VALUES = ['low', 'safe', 'balanced', 'reference', 'high'] as const;
export type VolumeQuality = (typeof VOLUME_QUALITY_VALUES)[number];
export function isVolumeQuality(value: unknown): value is VolumeQuality {
  return typeof value === 'string'
    && (VOLUME_QUALITY_VALUES as readonly string[]).includes(value);
}
export type VolumeApertureStabilizationPreset = 'precise' | 'balanced' | 'robust' | 'custom';
export type VolumeSmallCellStabilizationMode =
  | 'clamp'
  | 'redistribute-rhs'
  | 'redistribute-rhs-ownership';
export type VolumeFieldMigrationMode = 'reset' | 'stretch' | 'conservative';
export type VolumeFieldTransferMode = 'reset' | 'direct' | 'stretch' | 'conservative';
export type VolumeSolidFillMode = 'shell' | 'closed';
export type VolumeCollisionSourceMode = 'all' | 'combustible' | 'selected-emitter';
export type VolumeCollisionMotionMode = 'static' | 'selected-rigid';
export type VolumeFaceApertureMode =
  | 'sdf'
  | 'geometric-supersampled'
  | 'geometric-contour'
  | 'geometric-cutcell';
export type VolumeCollisionStatus = 'disabled' | 'dirty' | 'building' | 'ready' | 'error';
export type VolumeBrowserBaselineFixture =
  | 'teapot'
  | 'closed-cube'
  | 'open-plane'
  | 'cracked-box'
  | 'fragmented-solids';
export type VolumeBrowserBaselineOutcome = 'go' | 'conditional-go' | 'no-go';
export type VolumeBrowserBaselineCheckStatus = 'pass' | 'warning' | 'fail';
export type VolumeDebugView =
  | 'beauty'
  | 'density'
  | 'temperature'
  | 'fuel'
  | 'age'
  | 'velocity'
  | 'pressure'
  | 'divergence'
  | 'curl'
  | 'solid'
  | 'solid-surface'
  | 'solid-interior'
  | 'solid-distance'
  | 'solid-normal'
  | 'solid-aperture'
  | 'solid-volume';
export type VolumeSliceAxis = 'xy' | 'xz' | 'yz';
export type GpuTimingStatus = 'unavailable' | 'warming' | 'active' | 'error';
/** Built-in combustible meshes + imported glTF. */
export type VolumeBuiltinEmitterShape =
  | 'teapot'
  | 'ground-flame'
  | 'sphere'
  | 'box'
  | 'cylinder'
  | 'cone'
  | 'torus';

export type VolumeEmitterSource = VolumeBuiltinEmitterShape | 'imported';

export interface VolumeEmitterPrimitiveInfo {
  id: string;
  label: string;
  meshName: string;
  materialName: string;
  materialIndex: number;
  groupIndex: number;
  triangleCount: number;
  area: number;
  supported: boolean;
  reason?: string;
}

export interface VolumeEmitterModelInfo {
  source: VolumeEmitterSource;
  name: string;
  fileNames: string[];
  primitives: VolumeEmitterPrimitiveInfo[];
  selectedPrimitiveIds: string[];
  totalArea: number;
  selectedArea: number;
  totalTriangles: number;
  selectedTriangles: number;
  sampleCapacity: number;
  sampleCount: number;
  unsupportedObjectCount: number;
  warnings: string[];
  boundsSize: readonly [number, number, number];
  boundsCenter: readonly [number, number, number];
}

export type VolumeEmitterLifecycleState = 'off' | 'igniting' | 'burning' | 'extinguishing';

export interface VolumeFloorFilmSource {
  method: 'finite-floor-film-source-v1';
  /** Fixed world-space floor footprint, independent of the decorative mesh transform. */
  centerXZ: readonly [number, number];
  radiiXZ: readonly [number, number];
  fuelAmount: number;
  /** Relative to the ellipse radii, bounded inside the stock. */
  ignitionOffset: readonly [number, number];
  ignitionRadius: number;
}

export interface VolumeWoodVfxSource {
  method: 'finite-wood-vfx-source-v1' | 'finite-material-vfx-source-v1';
  /** Prescribed artistic duration per selected primitive, not a measured burn rate. */
  burnSeconds: number;
  staggerSeconds: number;
  coolingSeconds: number;
}

export interface VolumeEmitterSettings {
  /** Document 11: deterministic, prescribed explosions; absent is neutral. */
  burstEvents?:import('./interactions/burstTimeline').BurstEvent[];
  directionalSource?: DirectionalEmitterSource;
  /** Missing means the historical continuous surface source. */
  floorFilmSource?: VolumeFloorFilmSource;
  woodVfxSource?: VolumeWoodVfxSource;
  /** Missing preserves the legacy downward column. Flat wick VFX only. */
  vfxSeedShape?: 'upward-disc-v1';
  smokeDensity: number;
  temperature: number;
  surfaceEmissionRate: number;
  surfaceSampleCount: number;
  motionBoost: number;
  windStrength: number;
  autoRotate: boolean;
  ignitionDuration: number;
  extinctionDuration: number;
  timelineEnabled: boolean;
  igniteAt: number;
  extinguishAt: number;
}

export interface VolumeSceneTransformSnapshot {
  position: readonly [number, number, number];
  quaternion: readonly [number, number, number, number];
  scale: readonly [number, number, number];
}

export interface VolumeEmitterInstanceInfo {
  id: string;
  slot: number;
  assetId: string | null;
  model: VolumeEmitterModelInfo;
  /** Serializable author intent; not a live thermochemical sample field. */
  material: SurfaceMaterialAuthorState;
  settings: VolumeEmitterSettings;
  lifecycle: VolumeEmitterLifecycleState;
  envelope: number;
  sampleOffset: number;
  allocatedSampleCount: number;
  worldBoundsSize: readonly [number, number, number];
  worldBoundsCenter: readonly [number, number, number];
  speed: number;
  transform: VolumeSceneTransformSnapshot;
  timelineIgniteTriggered: boolean;
  timelineExtinguishTriggered: boolean;
  /** CPU film observation only; absent for surface sources. */
  floorFilmSourceState?: 'cold' | 'active' | 'spent' | 'unavailable';
  /** Shared CPU stock inside the authored footprint, capped relative to its initial dose; not physical mass. */
  floorFilmStockFraction?: number;
  woodVfxPhase?: 'cold' | 'burning' | 'embers' | 'stopped' | 'spent' | 'unavailable';
  /** CPU prescribed reserve fraction, not a GPU measurement or physical mass. */
  woodVfxStockFraction?: number;
}

export interface VolumeEmitterSceneInfo {
  emitters: VolumeEmitterInstanceInfo[];
  selectedEmitterId: string | null;
  maxEmitters: number;
  sampleCapacity: number;
  allocatedSamples: number;
  requestedSamples: number;
  activeEmitterCount: number;
  timelineTime: number;
  timelineClearTriggered: boolean;
  combinedBoundsSize: readonly [number, number, number];
  combinedBoundsCenter: readonly [number, number, number];
  warnings: string[];
}

export interface VolumeSceneHistoryInfo {
  undoCount: number;
  redoCount: number;
  maximumEntries: number;
  lastReason: string | null;
}

export type VolumeEmitterCommand =
  | { id: number; kind: 'noop' }
  | { id: number; kind: 'add-teapot' }
  | { id: number; kind: 'add-ground-flame' }
  | { id: number; kind: 'add-primitive'; shape: Exclude<VolumeBuiltinEmitterShape, 'teapot' | 'ground-flame'> }
  | { id: number; kind: 'add-import'; files: File[]; assetId: string }
  | { id: number; kind: 'remove'; emitterId: string }
  | { id: number; kind: 'duplicate'; emitterId: string }
  | { id: number; kind: 'rename'; emitterId: string; name: string }
  | { id: number; kind: 'select'; emitterId: string }
  | { id: number; kind: 'set-surfaces'; emitterId: string; primitiveIds: string[] }
  | { id: number; kind: 'update-settings'; emitterId: string; patch: Partial<VolumeEmitterSettings> }
  | { id: number; kind: 'update-material'; emitterId: string; patch: Partial<SurfaceMaterialAuthorState> }
  | { id: number; kind: 'ignite'; emitterId: string }
  | { id: number; kind: 'burst'; emitterId: string }
  | { id: number; kind: 'extinguish'; emitterId: string }
  | { id: number; kind: 'ignite-all' }
  | { id: number; kind: 'extinguish-all' }
  | { id: number; kind: 'apply-template-all'; settings: Partial<VolumeEmitterSettings> }
  | { id: number; kind: 'rewind-timeline' };

export interface VolumeSceneEmitterSnapshotV1 {
  id: string;
  slot: number;
  source: VolumeEmitterSource;
  assetId: string | null;
  name: string;
  selectedPrimitiveIds: string[];
  settings: VolumeEmitterSettings;
  lifecycle: VolumeEmitterLifecycleState;
  envelope: number;
  transform: VolumeSceneTransformSnapshot;
  timelineIgniteTriggered: boolean;
  timelineExtinguishTriggered: boolean;
}

export interface VolumeSceneEmitterSnapshot extends VolumeSceneEmitterSnapshotV1 {
  material: SurfaceMaterialAuthorState;
  /** Document 10: prescribed object reserve; never a thermal field or GPU resource. */
  materialVfxState?: import('./interactions/woodVfxSource').WoodVfxSnapshot;
}

export interface VolumeSceneDocumentV1 {
  kind: 'flame-lab-volume-scene';
  schemaVersion: 1;
  appVersion: string;
  savedAt: string;
  quality: VolumeQuality;
  fieldMigrationMode: VolumeFieldMigrationMode;
  controls: VolumeControls;
  simulationTime: number;
  timelineClearTriggered: boolean;
  selectedEmitterId: string | null;
  emitters: VolumeSceneEmitterSnapshotV1[];
}

export interface VolumeSceneRealismState {
  /** Author intent. Runtime availability is resolved separately and never serialized here. */
  requested: VolumeRealismModelId;
  /** Versioned physics contract used to interpret the requested tier. */
  modelVersion: VolumeRealismModelId;
}

export interface VolumeSceneDocumentV2 extends Omit<VolumeSceneDocumentV1, 'schemaVersion'> {
  schemaVersion: 2;
  realism: VolumeSceneRealismState;
}

export interface VolumeSceneDocumentV3 extends Omit<VolumeSceneDocumentV2, 'schemaVersion' | 'emitters'> {
  schemaVersion: 3;
  emitters: VolumeSceneEmitterSnapshot[];
}

export interface VolumeSceneDocumentV4 extends Omit<VolumeSceneDocumentV3, 'schemaVersion'> {
  schemaVersion: 4;
}

export interface VolumeSceneDocumentV5 extends Omit<VolumeSceneDocumentV4, 'schemaVersion'> {
  schemaVersion: 5;
}

export interface VolumeSceneDocumentV6 extends Omit<VolumeSceneDocumentV5, 'schemaVersion'> {
  schemaVersion: 6;
}

export interface VolumeSceneDocumentV7 extends Omit<VolumeSceneDocumentV6, 'schemaVersion'> {
  schemaVersion: 7;
}

/** Historical directional-source scene document. */
export interface VolumeSceneDocumentV8 extends Omit<VolumeSceneDocumentV7, 'schemaVersion'> {
  schemaVersion: 8;
}
/** Historical optical reconstruction document. */
export interface VolumeSceneDocumentV9 extends Omit<VolumeSceneDocumentV8, 'schemaVersion'> {
  schemaVersion: 9;
}
/** Historical document: optional portable visual object consumption. */
export interface VolumeSceneDocumentV10 extends Omit<VolumeSceneDocumentV9, 'schemaVersion'> {
  schemaVersion: 10;
}
/** Current document: optional authored visual burst events. */
export interface VolumeSceneDocumentV11 extends Omit<VolumeSceneDocumentV10, 'schemaVersion'> {
  schemaVersion: 11;
}
export type VolumeSceneDocument = VolumeSceneDocumentV11;

export interface VolumeSceneAssetSession {
  id: string;
  files: File[];
}

export interface VolumeFieldTextureSnapshot {
  grid: readonly [number, number, number];
  bytesPerRow: number;
  data: ArrayBuffer;
}

export interface VolumeFieldSnapshot {
  format: 'rgba16float';
  /** Missing on historical snapshots, where dye alpha was padding. */
  dyeLayout?: 'density-temperature-age-visual-fuel-v1';
  sourceGrid: readonly [number, number, number];
  domainWorldSize?: readonly [number, number, number];
  capturedAtSimulationTime: number;
  velocity: VolumeFieldTextureSnapshot;
  dye: VolumeFieldTextureSnapshot;
}

export interface VolumeFieldMigrationReport {
  mode: VolumeFieldTransferMode;
  algorithm: string;
  sourceGrid: readonly [number, number, number];
  targetGrid: readonly [number, number, number];
  sourceWorldSize: readonly [number, number, number];
  targetWorldSize: readonly [number, number, number];
  sourceSmokeMass: number;
  targetSmokeMassBeforeCorrection: number;
  targetSmokeMassAfterCorrection: number;
  relativeSmokeMassErrorBefore: number;
  relativeSmokeMassErrorAfter: number;
  sourceDensityMin: number;
  sourceDensityMax: number;
  targetDensityMin: number;
  targetDensityMax: number;
  sourceTemperatureMin: number;
  sourceTemperatureMax: number;
  targetTemperatureMin: number;
  targetTemperatureMax: number;
  sourceVelocityMax: number;
  targetVelocityMax: number;
  boundedVelocitySamples: number;
  boundedTemperatureSamples: number;
  densityRedistributionIterations: number;
}

export interface SceneAssetOrphanInfo {
  id: string;
  createdAt: string;
  fileCount: number;
  byteLength: number;
  inMemory: boolean;
  persisted: boolean;
}

export interface SceneAssetGarbageCollectionReport {
  available: boolean;
  analyzedAt: string;
  persistentAssetIds: string[];
  referencedAssetIds: string[];
  orphanedAssetIds: string[];
  deletedAssetIds: string[];
  failedAssetIds: string[];
  persistentBytes: number;
  orphanedBytes: number;
  deletedBytes: number;
  orphans: SceneAssetOrphanInfo[];
}

export interface VolumeCameraPose {
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  fov: number;
  freeFly: boolean;
}

export interface VolumeSceneSessionSnapshot {
  document: VolumeSceneDocument;
  assets: VolumeSceneAssetSession[];
  fields?: VolumeFieldSnapshot;
  /** Session-only CPU floor film. Not written into `.flame-scene` bundles. */
  visualFloorStain?: FloorStainSnapshot;
  /** Session-only view preserved across engine/profile reconstruction, outside the bundle. */
  cameraPose?: VolumeCameraPose;
  /** Explicit CPU session checkpoint; portable bundles contain only the author recipe. */
  woodVfx?: { emitterId:string; state:import('./interactions/woodVfxSource').WoodVfxSnapshot }[];
}

export interface VolumeSceneRestoreRequest {
  id: number;
  targetQuality: VolumeQuality;
  snapshot: VolumeSceneSessionSnapshot;
}

export interface VolumeControls {
  /** Versioned, bounded authored VFX forces; empty in migrated legacy scenes. */
  flowForces?: import('./volume/authoredFlowForces').AuthoredFlowForce[];
  emissionEnabled: boolean;
  paused: boolean;
  /** Auto adapts rendering to recent load; fixed preserves authored budgets. */
  qualityPolicy: 'auto' | 'fixed';
  /** Opt-in: allow Auto to reduce pressure iterations and simulation substeps. */
  adaptiveSimulationQuality: boolean;
  /**
   * Manual fluid-solve fidelity in [0.25, 1].
   * 1 = full authored pressure / substep budgets.
   * Lower values approximate the simulation to free GPU for raymarch / look.
   */
  simulationQuality: number;
  /**
   * Soft-follow the selected emitter with the orbit pivot (keeps camera offset).
   * Disabled while free-fly is active.
   */
  cameraFollowEmitter: boolean;
  /**
   * Look-at while following: flame base (default) or plume tip.
   * Dead-zone and size-based damping live in the camera helper, not here.
   */
  cameraFollowAnchor: 'base' | 'tip';
  /**
   * Volumetric cast shadows. 'auto' follows the quality profile (Safe/Balanced
   * off, Cinéma on). 'on' / 'off' override without rebuilding the profile.
   * Opt-in: omitted scenes stay on 'auto'. Not a shadow-step slider.
   */
  volumeShadows: 'auto' | 'off' | 'on';
  simulationSpeed: number;
  smokeDensity: number;
  temperature: number;
  motionBoost: number;
  windStrength: number;
  buoyancy: number;
  smokeWeight: number;
  turbulence: number;
  turbulenceDecay: number;
  turbulenceFrequency: number;
  /**
   * Dynamic vorticity confinement (Fedkiw). 0 = off = rollback (no extra
   * dispatch). When > 1e-4, applies ε·h·(N×ω) to the post-advection
   * velocity before divergence (+2 dispatches per substep). Coexists with
   * `turbulence` (slow large-scale curl noise); this control adds sharp
   * small-scale swirl. Experimental.
   */
  vorticityConfinement: number;
  velocityDamping: number;
  smokeLifespan: number;
  fireLifespan: number;
  pressureIterations: number;
  /**
   * Dye advection scheme. 'semi-lagrangian' is the historical first-order
   * path; 'maccormack' adds a neighborhood-clamped second-order correction
   * (+2 dispatches per substep, experimental). Rollback = semi-lagrangian.
   */
  advectionScheme: 'semi-lagrangian' | 'maccormack';
  raySteps: number;
  renderScale: number;
  denoise: boolean;
  denoiseStrength: number;
  /** Spatial denoise kernel: Gaussian (soft) or bilateral (edge-preserving). */
  denoiseMode: 'gaussian' | 'bilateral';
  /** Experimental world-space RGB emission reconstruction, default off. */
  emissionReconstruction: boolean;
  /**
   * Temporal mean of the volume RGBA before opaque-scene composition.
   * Camera/projection/viewport/scene changes invalidate history. No reprojection.
   */
  temporalDenoise: boolean;
  /** History weight in [0.5, 0.95]. Higher smooths more and lags moving flames. */
  temporalDenoiseDamp: number;
  /** Contrast-adaptive sharpen (RCAS) after composite. */
  sharpen: boolean;
  /** UI 0–1 → RCAS strength (1 = strong, 0 = off amount). */
  sharpenAmount: number;
  /**
   * Filmic contrast/lift on top of ACES (0 = soft, 0.5 = identity, 1 = punch).
   * Look-only: does not change Beer–Lambert or the fluid solve.
   */
  toneLut: number;
  /** Output colour curve; ACES preserves historical scenes. */
  toneMapper: 'aces' | 'agx';
  bloom: boolean;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  /**
   * Beauty composite of scene + volume passes. 'legacy' is the historical
   * max/add plate; 'transmittance' attenuates the scene by the volume's
   * Beer–Lambert transmittance (exported in the pass alpha) then adds the
   * pre-integrated volume radiance. Legacy stays the rollback path.
   */
  compositeMode: 'legacy' | 'transmittance';
  fireIntensity: number;
  /** Visual emission multiplier for small sources; one preserves historical light. */
  volumeEmissionGain: number;
  /** Artistic indirect studio fill; one preserves historical lighting. */
  studioAmbient: number;
  /** Ambient visual particles; zero preserves historical scenes. */
  embers: number;
  /** Presentation shell only; saved scenes without it retain scale 1. */
  studioScale: number;
  /** Transparent clear for the volume-only pass; historical scenes retain false. */
  isolateVolumeBackground: boolean;
  /** Look-only sampled detail; zero preserves the historical shader. */
  flameDetail: number;
  /** Artistic emission contrast; 1 preserves the historical response. */
  emissionGamma: number;
  /** Young-gas blue tint and dark cone; 0 preserves historical colours. */
  flameBlueStrength: number;
  /** Artistic dark smoke/albedo and absorption; 0 is the historical medium. */
  sootStrength: number;
  glowSpread: number;
  shadowAbsorption: number;
  shadowAmbient: number;
  asymmetry: number;
  powderStrength: number;
  multiScattering: number;
  saturation: number;
  fireHue: number;
  /** Fire colour source: artistic 3-stop ramp or physical blackbody LUT. */
  fireColorMode: 'ramp' | 'blackbody';
  /** Peak flame temperature (kelvin) mapped onto the blackbody LUT. */
  blackbodyTemperatureK: number;
  fireStartColor: string;
  fireMidColor: string;
  fireEndColor: string;
  exposure: number;
  teapotEmissive: number;
  pointLightIntensity: number;
  /** Artistic simulation-time light animation; 0 is the historical lamp. */
  flickerAmount: number;
  keyLightIntensity: number;
  debugView: VolumeDebugView;
  sliceAxis: VolumeSliceAxis;
  slicePosition: number;
  diagnosticGain: number;
  diagnosticGrid: boolean;
  surfaceSampleCount: number;
  surfaceEmissionRate: number;
  surfaceJitter: number;
  surfaceNormalOffset: number;
  autoRotateEmitter: boolean;
  collisionsEnabled: boolean;
  collisionSourceMode: VolumeCollisionSourceMode;
  collisionFillMode: VolumeSolidFillMode;
  collisionShellThickness: number;
  collisionClosingIterations: number;
  collisionMinimumComponentVoxels: number;
  collisionDistanceBand: number;
  collisionFaceApertureMode: VolumeFaceApertureMode;
  collisionFaceApertureSupersample: number;
  collisionSlip: number;
  collisionPushOut: number;
  collisionMinimumFluidFraction: number;
  collisionSmallCellStabilization: VolumeSmallCellStabilizationMode;
  collisionSmallCellRedistributionStrength: number;
  collisionSmallCellMinimumOpenFace: number;
  collisionMotionMode: VolumeCollisionMotionMode;
  collisionWallCoupling: number;
  collisionMaximumLinearSpeed: number;
  collisionMaximumAngularSpeed: number;
  domainWidth: number;
  /** Allow a smaller authored VFX domain. Missing historical values remain false. */
  miniatureDomain: boolean;
  domainHeight: number;
  domainDepth: number;
  domainCenterX: number;
  domainCenterZ: number;
  domainBottomOffset: number;
  showDomainBounds: boolean;
  showFloorGrid: boolean;
  /** World-space RGB axes at the domain floor centre. Display only. */
  showWorldAxes: boolean;
  /** Solid emitter meshes in the beauty viewport (emission keeps running when hidden). */
  showEmitterMeshes: boolean;
  /** Edge wireframes so pose / floor contact is readable. */
  showEmitterWireframe: boolean;
  timelineEnabled: boolean;
  timelineClearEnabled: boolean;
  timelineClearAt: number;
}


export interface GpuCapabilitySnapshot {
  maxTextureDimension3D: number;
  maxStorageTexturesPerShaderStage: number;
  maxSampledTexturesPerShaderStage: number;
  maxComputeWorkgroupsPerDimension: number;
  timestampQuery: boolean;
  shaderF16: boolean;
  coreFeaturesAndLimits: boolean;
  /** Adapter identity for agent env dumps (WebGPU AdapterInfo). */
  adapterVendor: string | null;
  adapterArchitecture: string | null;
  adapterDevice: string | null;
  adapterDescription: string | null;
  adapterIsFallback: boolean | null;
}


export interface VolumeSmokeInspectionRegion {
  label: string;
  minimum: readonly [number, number, number];
  maximum: readonly [number, number, number];
}

export interface VolumeSmokeDistribution {
  schemaVersion: 1;
  method: 'voxel-smoke-box-height-profile-v1';
  region: VolumeSmokeInspectionRegion;
  intersectsDomain: boolean;
  integratedSmokeDensity: number;
  integratedSmokeDensityInRegion: number;
  integratedSmokeDensityAbove: number;
  integratedSmokeDensityBelow: number;
  integratedSmokeDensityBeside: number;
  bands: Array<{
    minimumY: number;
    maximumY: number;
    integratedSmokeDensity: number;
    fractionOfRegion: number;
  }>;
}

export interface VolumeCollisionBoundaryDiagnostics {
  schemaVersion: 1 | 2;
  generatedAt: string;
  capturedAtSimulationTime: number;
  collisionRevision: number;
  simulationGrid: readonly [number, number, number];
  collisionGrid: readonly [number, number, number];
  domainWorldSize: readonly [number, number, number];
  sampleStride: readonly [number, number, number];
  sampledCellCount: number;
  interfaceSampleCount: number;
  interfaceAreaEstimate: number;
  inwardNormalFluxEstimate: number;
  outwardNormalFluxEstimate: number;
  netNormalFluxEstimate: number;
  meanInwardNormalVelocity: number;
  rmsNormalVelocity: number;
  maximumInwardNormalVelocity: number;
  penetrationVelocityThreshold: number;
  penetrationSampleCount: number;
  penetrationSampleRatio: number;
  integratedSmokeDensity: number;
  integratedSmokeDensityInsideSolid: number;
  smokeInsideSolidRatio: number;
  /** v2 optional CPU box profile of the same explicit dye readback; v1 remains readable. */
  smokeDistribution?: VolumeSmokeDistribution;
  integratedTemperatureInsideSolid: number;
  velocityInsideSolidRms: number;
  divergenceFluidL1: number;
  divergenceFluidL2: number;
  divergenceFluidLInf: number;
  divergenceInterfaceL1: number;
  divergenceInterfaceL2: number;
  divergenceInterfaceLInf: number;
  nonFiniteVelocityComponentCount: number;
  nonFiniteDyeComponentCount: number;
  nonFiniteDivergenceSampleCount: number;
  elapsedMilliseconds: number;
  warnings: string[];
}

export interface VolumeCollisionRebuildSample {
  index: number;
  cacheHit: boolean;
  totalMilliseconds: number;
  extractionMilliseconds: number;
  hashMilliseconds: number;
  cacheRestoreMilliseconds: number;
  voxelizationMilliseconds: number;
  uploadMilliseconds: number;
  collisionRevision: number;
  solidVoxelCount: number;
  triangleCount: number;
  leakRisk: string;
}

export interface VolumeCollisionRebuildStressReport {
  requestedIterations: number;
  completedIterations: number;
  coldCache: boolean;
  cacheHits: number;
  cacheMisses: number;
  revisionStart: number;
  revisionEnd: number;
  totalElapsedMilliseconds: number;
  totalMillisecondsMinimum: number;
  totalMillisecondsP50: number;
  totalMillisecondsP95: number;
  totalMillisecondsMaximum: number;
  extractionMillisecondsP50: number;
  voxelizationMillisecondsP50: number;
  cacheRestoreMillisecondsP50: number;
  samples: VolumeCollisionRebuildSample[];
  warnings: string[];
}


export interface VolumeBrowserBaselineOptions {
  fixture: VolumeBrowserBaselineFixture;
  rebuildIterations: number;
  warmupSeconds: number;
  soakSeconds: number;
  coldCache: boolean;
  preserveSceneFields: boolean;
}

export interface VolumeBrowserBaselineRuntimeSample {
  wallSeconds: number;
  simulatedSeconds: number;
  fps: number;
  frameCpuMs: number;
  frameCpuP95Ms: number;
  simulationCpuMs: number;
  simulationCpuP95Ms: number;
  renderCpuMs: number;
  renderCpuP95Ms: number;
  gpuTimingStatus: GpuTimingStatus;
  gpuComputeMs: number;
  gpuComputeP95Ms: number;
  gpuRenderMs: number;
  gpuRenderP95Ms: number;
  droppedSimulationSeconds: number;
  overloadFrames: number;
  collisionStatus: VolumeCollisionStatus;
  collisionRevision: number;
  collisionSolidVoxelCount: number;
}

export interface VolumeBrowserBaselineRuntimeSummary {
  sampleCount: number;
  requestedSoakSeconds: number;
  completedSoakSeconds: number;
  simulationSecondsAdvanced: number;
  fpsMinimum: number;
  fpsP50: number;
  fpsP95: number;
  frameCpuP95Maximum: number;
  simulationCpuP95Maximum: number;
  renderCpuP95Maximum: number;
  gpuTimingAvailable: boolean;
  gpuComputeP95Maximum: number;
  gpuRenderP95Maximum: number;
  droppedSimulationSecondsDelta: number;
  overloadFramesDelta: number;
  collisionReadySampleCount: number;
  collisionRevisionMinimum: number;
  collisionRevisionMaximum: number;
  collisionSolidVoxelMinimum: number;
  collisionSolidVoxelMaximum: number;
}

export interface VolumeBrowserBaselineCheck {
  id: string;
  label: string;
  status: VolumeBrowserBaselineCheckStatus;
  measured: number | string | boolean | null;
  expected: string;
  detail: string;
}

export interface VolumeBrowserBaselineReport {
  schemaVersion: 1;
  generatedAt: string;
  startedAt: string;
  finishedAt: string;
  applicationVersion: string;
  quality: VolumeQuality;
  fixture: VolumeBrowserBaselineFixture;
  options: VolumeBrowserBaselineOptions;
  environment: {
    secureContext: boolean;
    userAgent: string;
    language: string;
    hardwareConcurrency: number | null;
    deviceMemoryGiB: number | null;
    capabilities: GpuCapabilitySnapshot | null;
    viewport: {
      width: number;
      height: number;
      pixelRatio: number;
    };
  };
  collision: VolumeCollisionValidationReport | null;
  runtime: VolumeBrowserBaselineRuntimeSummary;
  capture: {
    available: boolean;
    mimeType: string | null;
    byteLength: number;
    sha256: string | null;
  };
  restoration: {
    attempted: boolean;
    succeeded: boolean;
    preservedFieldsRequested: boolean;
    message: string;
  };
  runtimeIssues: string[];
  checks: VolumeBrowserBaselineCheck[];
  outcome: VolumeBrowserBaselineOutcome;
  warnings: string[];
  errors: string[];
  interpretation: {
    userTriggered: true;
    perFrameReadback: false;
    collisionFluxIsSampledEstimate: true;
    cutCellConservationProof: false;
    performanceThresholdsCalibrated: false;
    physicalCombustion: false;
  };
}

export interface VolumeBrowserBaselineArtifact {
  report: VolumeBrowserBaselineReport;
  capture: Blob | null;
  captureFileName: string | null;
}

export interface VolumeApertureCalibrationOptions {
  fixture: VolumeBrowserBaselineFixture;
  minimumFluidFractions: number[];
  warmupSeconds: number;
  soakSeconds: number;
  preserveSceneFields: boolean;
}

export interface VolumeApertureCalibrationContext {
  controlProfile: 'closed-all-static-clamp-v3';
  grid: readonly [number, number, number];
  collisionGrid: readonly [number, number, number];
  domainWorldSize: readonly [number, number, number];
  domainCenter: readonly [number, number, number];
  pressureIterations: number;
  emission: {
    smokeDensity: number;
    temperature: number;
    surfaceEmissionRate: number;
    surfaceSampleCount: number;
    surfaceJitter: number;
    surfaceNormalOffset: number;
    motionBoost: number;
    windStrength: number;
  };
  flow: {
    buoyancy: number;
    smokeWeight: number;
    turbulence: number;
    turbulenceDecay: number;
    turbulenceFrequency: number;
    velocityDamping: number;
    smokeLifespan: number;
    fireLifespan: number;
  };
  collision: {
    sourceMode: 'all';
    fillMode: 'closed';
    shellThickness: number;
    closingIterations: 0;
    minimumComponentVoxels: 0;
    distanceBand: number;
    faceApertureMode: VolumeFaceApertureMode;
    faceApertureSupersample: number;
    slip: number;
    pushOut: number;
    smallCellStabilization: 'clamp';
    smallCellRedistributionStrength: number;
    smallCellMinimumOpenFace: number;
  };
}

export interface VolumeApertureCalibrationSample {
  minimumFluidFraction: number;
  preset: VolumeApertureStabilizationPreset;
  collisionRevision: number;
  pressureIterations: number;
  smallFluidCellCount: number;
  partialFluidCellCount: number;
  penetrationSampleRatio: number;
  meanInwardNormalVelocity: number;
  maximumInwardNormalVelocity: number;
  inwardNormalFluxEstimate: number;
  smokeInsideSolidRatio: number;
  divergenceInterfaceL1: number;
  divergenceInterfaceL2: number;
  divergenceInterfaceLInf: number;
  fpsP50: number;
  simulationCpuP95Maximum: number;
  gpuTimingAvailable: boolean;
  gpuComputeP95Maximum: number;
  droppedSimulationSecondsDelta: number;
  overloadFramesDelta: number;
  runtimeSampleCount: number;
  warnings: string[];
}

export interface VolumeApertureCalibrationReport {
  schemaVersion: 1;
  generatedAt: string;
  startedAt: string;
  finishedAt: string;
  applicationVersion: string;
  quality: VolumeQuality;
  fixture: VolumeBrowserBaselineFixture;
  options: VolumeApertureCalibrationOptions;
  environment: VolumeBrowserBaselineReport['environment'];
  context: VolumeApertureCalibrationContext;
  samples: VolumeApertureCalibrationSample[];
  recommendedMinimumFluidFraction: number | null;
  recommendationStrategy: string;
  recommendationReason: string;
  restoration: {
    attempted: boolean;
    succeeded: boolean;
    preservedFieldsRequested: boolean;
    message: string;
  };
  warnings: string[];
  errors: string[];
  interpretation: {
    userTriggered: true;
    perFrameReadback: false;
    thresholdsAreProvisional: true;
    recommendationIsHeuristic: true;
    collisionFluxIsSampledEstimate: true;
    exactGeometricCutCells: false;
    physicalCombustion: false;
  };
}

export interface VolumeApertureCalibrationArtifact {
  report: VolumeApertureCalibrationReport;
}

export interface VolumeCollisionValidationReport {
  schemaVersion: 1 | 2;
  generatedAt: string;
  applicationVersion: string;
  quality: VolumeQuality;
  collisionRevision: number;
  boundary: VolumeCollisionBoundaryDiagnostics;
  rebuild: VolumeCollisionRebuildStressReport;
  interpretation: {
    userTriggeredReadback: true;
    perFrameReadback: false;
    fluxIsSampledEstimate: true;
    interfaceIsSdfReconstruction: true;
    cutCellConservation: false;
    physicalCombustion: false;
  };
}

export interface VolumeMetrics {
  fps: number;
  frameCpuMs: number;
  frameCpuP50Ms: number;
  frameCpuP95Ms: number;
  /** Wall interval between rAF callbacks (true frametime, not CPU work). */
  frameIntervalMs?: number;
  frameIntervalP50Ms?: number;
  frameIntervalP95Ms?: number;
  simulationCpuMs: number;
  simulationCpuP95Ms: number;
  renderCpuMs: number;
  renderCpuP95Ms: number;
  gpuTimingStatus: GpuTimingStatus;
  gpuComputeMs: number;
  gpuComputeP50Ms: number;
  gpuComputeP95Ms: number;
  gpuRenderMs: number;
  gpuRenderP50Ms: number;
  gpuRenderP95Ms: number;
  gpuTimingSamples: number;
  gpuResources: GpuResourceTelemetrySnapshot;
  substeps: number;
  dispatches: number;
  simulatedSeconds: number;
  droppedSimulationSeconds: number;
  overloadFrames: number;
  pressureIterations: number;
  /**
   * Manual simulation fidelity (0.25–1) that caps pressure / substeps before
   * hybrid auto-throttle.
   */
  simulationQuality: number;
  /** Jacobi iterations actually dispatched after hybrid throttle. */
  effectivePressureIterations: number;
  raySteps: number;
  /** Steps actually used after soft adaptive throttle (≤ raySteps). */
  effectiveRaySteps: number;
  /** True when any hybrid lever is active this window. */
  adaptiveRayActive: boolean;
  /** hybridBudget mode: balanced | gpu-render | gpu-compute | cpu-sim | overload */
  hybridMode: string;
  hybridQualityRetention: number;
  adaptivePressureActive: boolean;
  adaptiveScaleActive: boolean;
  adaptiveSubstepsActive: boolean;
  maxSubstepsBudget: number;
  effectiveRenderScale: number;
  renderScale: number;
  grid: readonly [number, number, number];
  voxels: number;
  emissionEnabled: boolean;
  debugView: VolumeDebugView;
  sliceAxis: VolumeSliceAxis;
  slicePosition: number;
  suspended: boolean;
  canvasWidth: number;
  canvasHeight: number;
  pixelRatio: number;
  estimatedTextureMiB: number;
  estimatedWorkingSetMiB: number;
  capabilities: GpuCapabilitySnapshot | null;
  emitterSource: VolumeEmitterSource;
  emitterName: string;
  emitterPrimitiveCount: number;
  emitterSelectedPrimitiveCount: number;
  emitterTriangleCount: number;
  emitterSurfaceArea: number;
  emitterSampleCount: number;
  emitterBoundsSize: readonly [number, number, number];
  emitterBoundsCenter: readonly [number, number, number];
  emissionAccumulatorMiB: number;
  emitterCount: number;
  activeEmitterCount: number;
  /** Surface atomic work units dispatched last sim substep (sum of sample counts). */
  emittedSampleWork: number;
  /** Emitters with envelope > 0 that published slot uniforms last substep. */
  activeEmitterSlots: number;
  /** Whether resolve-surface-emission ran last substep (slot seed and/or atomics). */
  resolveDispatched: boolean;
  selectedEmitterId: string | null;
  totalEmitterRequestedSamples: number;
  combinedEmitterBoundsSize: readonly [number, number, number];
  combinedEmitterBoundsCenter: readonly [number, number, number];
  timelineTime: number;
  timelineClearTriggered: boolean;
  domainWorldSize: readonly [number, number, number];
  domainCenter: readonly [number, number, number];
  cellWorldSize: readonly [number, number, number];
  domainBottomY: number;
  fieldMigration: VolumeFieldMigrationReport | null;
  collisionEnabled: boolean;
  collisionStatus: VolumeCollisionStatus;
  collisionGrid: readonly [number, number, number];
  collisionTriangleCount: number;
  collisionCandidateTests: number;
  collisionSurfaceVoxelCount: number;
  collisionInteriorVoxelCount: number;
  collisionSolidVoxelCount: number;
  collisionBoundaryVoxelCount: number;
  collisionNormalVoxelCount: number;
  collisionFaceApertureRequestedMode: VolumeFaceApertureMode;
  collisionFaceApertureMode: VolumeFaceApertureMode;
  collisionFaceApertureMethod: string;
  collisionFaceApertureFallbackApplied: boolean;
  collisionFaceApertureFallbackReason: string | null;
  collisionFaceApertureSupersample: number;
  collisionFaceApertureCandidateTests: number;
  collisionFaceApertureVoxelCount: number;
  collisionFaceApertureSymmetryMismatchCount: number;
  collisionGeometricCellVolumeMethod: string;
  collisionGeometricCellVolumeReliable: boolean;
  collisionGeometricCellVolumeTriangleCellTests: number;
  collisionGeometricCellVolumePartialCellCount: number;
  collisionGeometricCellVolumeInconsistentCellCount: number;
  collisionGeometricCellVolumeClampedCellCount: number;
  collisionGeometricCellVolumeMeanAxisSpread: number;
  collisionGeometricCellVolumeMaximumAxisSpread: number;
  collisionGeometricCellVolumeRelativeError: number | null;
  collisionGeometricCellVolumeOrientationFlipped: boolean;
  collisionGeometricFaceFractionMethod: string;
  collisionGeometricFacePolygonBooleanMethod: string;
  collisionGeometricFaceBooleanSegmentPairTests: number;
  collisionGeometricFaceCoplanarOverlapFaceCount: number;
  collisionGeometricFaceCoplanarUnionAreaSaved: number;
  collisionGeometricFaceContourCoplanarOverlapArea: number;
  collisionGeometricFaceLegacyDifferenceFaceCount: number;
  collisionGeometricFaceLegacyMaximumDifference: number;
  collisionGeometricPackedConsistencyMethod: string;
  collisionGeometricPackedConsistencyReliable: boolean;
  collisionGeometricPackedFaceMaximumError: number;
  collisionGeometricPackedFluidMaximumError: number;
  collisionGeometricPackedPressureOracleExecuted: boolean;
  collisionGeometricPackedPressureOracleCellCount: number;
  collisionGeometricPackedPressureOracleMaximumCells: number;
  collisionGeometricPackedPressureResidualL2: number;
  collisionGeometricPackedPressureResidualLInf: number;
  collisionGeometricPackedNegativeBoundaryMismatchCount: number;
  collisionCoarseFluidVolumeFractionMean: number;
  collisionFaceSampleCount: number;
  collisionFullyOpenFaceCount: number;
  collisionPartiallyOpenFaceCount: number;
  collisionFullyClosedFaceCount: number;
  collisionMeanFaceOpenFraction: number;
  collisionMinimumNonZeroFaceOpenFraction: number;
  collisionMaximumPartialFaceOpenFraction: number;
  collisionSmallFluidCellCount: number;
  collisionApertureMinimumFluidFraction: number;
  collisionSmallCellStabilization: VolumeSmallCellStabilizationMode;
  collisionSmallCellRedistributionStrength: number;
  collisionSmallCellMinimumOpenFace: number;
  collisionSmallCellRedistributionMethod: string;
  collisionMotionRequestedMode: VolumeCollisionMotionMode;
  collisionMotionActive: boolean;
  collisionMotionMethod: string;
  collisionMotionApertureMethod: string;
  collisionMotionEmitterId: string | null;
  collisionMotionReferenceRevision: number;
  collisionMotionLinearVelocity: readonly [number, number, number];
  collisionMotionAngularVelocity: readonly [number, number, number];
  collisionMotionLinearSpeed: number;
  collisionMotionAngularSpeed: number;
  collisionMotionLinearVelocityClamped: boolean;
  collisionMotionAngularVelocityClamped: boolean;
  collisionMotionWallCoupling: number;
  collisionMotionUsesWarpedSdfApertures: boolean;
  collisionMotionFallbackReason: string | null;
  collisionSourceEmitterCount: number;
  collisionSourcePrimitiveCount: number;
  collisionLeakRisk: string;
  collisionClosingChangedVoxelCount: number;
  collisionSourceSolidComponentCount: number;
  collisionSolidComponentCount: number;
  collisionSurfaceComponentCount: number;
  collisionInteriorComponentCount: number;
  collisionLargestSolidComponentVoxelCount: number;
  collisionRemovedComponentCount: number;
  collisionRemovedVoxelCount: number;
  collisionIsolatedSurfaceVoxelCount: number;
  collisionDistanceMethod: string;
  collisionMinimumCellSize: number;
  collisionDistanceBandWorld: number;
  collisionBuildMilliseconds: number;
  collisionExtractionMilliseconds: number;
  collisionHashMilliseconds: number;
  collisionCacheRestoreMilliseconds: number;
  collisionVoxelizationMilliseconds: number;
  collisionUploadMilliseconds: number;
  collisionCacheHit: boolean;
  collisionCacheKey: string;
  collisionCacheEntries: number;
  collisionCacheMiB: number;
  collisionCacheBudgetMiB: number;
  collisionCacheHits: number;
  collisionCacheMisses: number;
  collisionCacheEvictions: number;
  collisionFieldMiB: number;
  collisionRevision: number;
  collisionWarnings: string[];
}
