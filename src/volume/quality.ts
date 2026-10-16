import type { VolumeQuality } from '../types';

// 6 vector RGBA16F fields (velocity ×2, dye ×2, MacCormack scratch, curl)
// + 6 scalar r32float fields (divergence, pressure ×2, flame ×2, source). r16float is not
// storage-capable in core WebGPU; r32float is. Rollback of the scalar
// format is VOLUME_SCALAR_STORAGE_FORMAT = 'rgba16float'.
export const VOLUME_STORAGE_TEXTURE_COUNT = 12;
export const VOLUME_VECTOR_STORAGE_COUNT = 6;
export const VOLUME_SCALAR_STORAGE_COUNT = 6;
export const VOLUME_VECTOR_BYTES_PER_VOXEL = 8;
export const VOLUME_SCALAR_BYTES_PER_VOXEL = 4;
export const VOLUME_SCALAR_STORAGE_FORMAT = 'r32float' as const;
export const EMISSION_ACCUMULATOR_BYTES_PER_VOXEL = 8;
export const SURFACE_SAMPLE_BYTES = 32;
export const COLLISION_FIELD_BYTES_PER_VOXEL = 12; // RGBA8 occupancy/SDF + RGBA8 normals + RGBA8 shared +X/+Y/+Z apertures/fluid fraction

/**
 * Product roles (macOS 0.6.6-alpha.3+):
 * - interactive: real-time editing / agent smoke (target ~60 Hz on Apple Silicon)
 * - validation: wall-physics GO under calibrated Metal thresholds
 * - fidelity: higher cost, non-interactive reference
 */
export type VolumeQualityRole = 'interactive' | 'validation' | 'fidelity';

export interface VolumeQualityProfile {
  label: string;
  /** Short UI/docs hint for when to pick this profile. */
  role: VolumeQualityRole;
  roleHint: string;
  grid: readonly [number, number, number];
  collisionGrid: readonly [number, number, number];
  defaultPressureIterations: number;
  defaultRaySteps: number;
  defaultRenderScale: number;
  defaultSurfaceSamples: number;
  maxSurfaceSamples: number;
  /** Interactive Safe turns denoise off by default (user can re-enable). */
  defaultDenoise: boolean;
  /** Temporal volume mean for newly selected editing profiles, not migrated scenes. */
  defaultTemporalDenoise: boolean;
  /** Whether the profile enables the optional bloom post-pass by default. */
  defaultBloom: boolean;
  /** Whether the profile enables the optional RCAS post-pass by default. */
  defaultSharpen: boolean;
  defaultSharpenAmount: number;
  /** Cap devicePixelRatio for the volume canvas. */
  maxPixelRatio: number;
  /** Spot-light shadow map edge length (lower for interactive). */
  shadowMapSize: number;
  /**
   * Spot + volumetric cast shadows. Interactive Safe disables them: the
   * volume shadow caster raymarches again into the shadow map and dominated
   * local GPU-render samples.
   */
  shadowsEnabled: boolean;
  /**
   * Use the interactive one-tap in-scatter shadow and simpler transmission.
   * Detailed density/emission sampling remains shared across visible terms.
   */
  cheapVolumeSampling: boolean;
  /**
   * Studio floor MeshStandardNodeMaterial sampling 3D dye. Off on Économe so
   * weak adapters never compile that extra TSL graph.
   */
  studioFloorFilm: boolean;
  /** RoomEnvironment PMREM. Off on Économe — bake cost and extra GPU memory. */
  environmentIbl: boolean;
  /** Bounded spark/droplet InstancedMesh. Off on Économe — resolve still runs. */
  interactionParticles: boolean;
  /** Authored catch-up cap before hitch/hybrid clamps (1 on Économe). */
  maxSimulationSubsteps: number;
  estimatedTextureMiB: number;
  estimatedEmissionAccumulatorMiB: number;
  estimatedSurfaceBufferMiB: number;
  estimatedCollisionFieldMiB: number;
  estimatedWorkingSetMiB: number;
}

interface VolumeQualityRenderDefaults {
  defaultDenoise: boolean;
  defaultTemporalDenoise: boolean;
  defaultBloom: boolean;
  defaultSharpen: boolean;
  defaultSharpenAmount: number;
  maxPixelRatio: number;
  shadowMapSize: number;
  shadowsEnabled: boolean;
  cheapVolumeSampling: boolean;
  studioFloorFilm: boolean;
  environmentIbl: boolean;
  interactionParticles: boolean;
  maxSimulationSubsteps: number;
}

function bytesToMiB(bytes: number): number {
  return bytes / (1024 * 1024);
}

function estimateTextureMiB(x: number, y: number, z: number): number {
  const scalarBytes = VOLUME_SCALAR_STORAGE_FORMAT === 'r32float'
    ? VOLUME_SCALAR_BYTES_PER_VOXEL
    : VOLUME_VECTOR_BYTES_PER_VOXEL;
  const bytesPerVoxel = VOLUME_VECTOR_STORAGE_COUNT * VOLUME_VECTOR_BYTES_PER_VOXEL
    + VOLUME_SCALAR_STORAGE_COUNT * scalarBytes;
  return bytesToMiB(x * y * z * bytesPerVoxel);
}

function profile(
  label: string,
  role: VolumeQualityRole,
  roleHint: string,
  grid: readonly [number, number, number],
  collisionGrid: readonly [number, number, number],
  defaultPressureIterations: number,
  defaultRaySteps: number,
  defaultRenderScale: number,
  defaultSurfaceSamples: number,
  maxSurfaceSamples: number,
  renderDefaults: VolumeQualityRenderDefaults,
): VolumeQualityProfile {
  const voxels = grid[0] * grid[1] * grid[2];
  const estimatedTextureMiB = estimateTextureMiB(...grid);
  const estimatedEmissionAccumulatorMiB = bytesToMiB(
    voxels * EMISSION_ACCUMULATOR_BYTES_PER_VOXEL,
  );
  const estimatedSurfaceBufferMiB = bytesToMiB(maxSurfaceSamples * SURFACE_SAMPLE_BYTES);
  const estimatedCollisionFieldMiB = bytesToMiB(
    collisionGrid[0] * collisionGrid[1] * collisionGrid[2] * COLLISION_FIELD_BYTES_PER_VOXEL,
  );
  return {
    label,
    role,
    roleHint,
    grid,
    collisionGrid,
    defaultPressureIterations,
    defaultRaySteps,
    defaultRenderScale,
    defaultSurfaceSamples,
    maxSurfaceSamples,
    defaultDenoise: renderDefaults.defaultDenoise,
    defaultTemporalDenoise: renderDefaults.defaultTemporalDenoise,
    defaultBloom: renderDefaults.defaultBloom,
    defaultSharpen: renderDefaults.defaultSharpen,
    defaultSharpenAmount: renderDefaults.defaultSharpenAmount,
    maxPixelRatio: renderDefaults.maxPixelRatio,
    shadowMapSize: renderDefaults.shadowMapSize,
    shadowsEnabled: renderDefaults.shadowsEnabled,
    cheapVolumeSampling: renderDefaults.cheapVolumeSampling,
    studioFloorFilm: renderDefaults.studioFloorFilm,
    environmentIbl: renderDefaults.environmentIbl,
    interactionParticles: renderDefaults.interactionParticles,
    maxSimulationSubsteps: renderDefaults.maxSimulationSubsteps,
    estimatedTextureMiB,
    estimatedEmissionAccumulatorMiB,
    estimatedSurfaceBufferMiB,
    estimatedCollisionFieldMiB,
    estimatedWorkingSetMiB:
      estimatedTextureMiB * 1.65
      + estimatedEmissionAccumulatorMiB
      + estimatedSurfaceBufferMiB
      + estimatedCollisionFieldMiB,
  };
}

const INTERACTIVE_RENDER: VolumeQualityRenderDefaults = {
  defaultDenoise: false,
  defaultTemporalDenoise: true,
  // Bounded emission already supplies a readable glow. Keep the optional
  // bloom pass off on Performance; look presets can enable it explicitly.
  defaultBloom: false,
  // Stable midpoint sampling already keeps the interactive silhouette legible;
  // RCAS would accentuate ray-step contours and add a full-screen pass.
  defaultSharpen: false,
  defaultSharpenAmount: 0.5,
  maxPixelRatio: 1.5,
  shadowMapSize: 512,
  shadowsEnabled: false,
  // Interactive keeps detailed shared sampling, with a single internal
  // shadow tap and simplified transmission.
  cheapVolumeSampling: true,
  studioFloorFilm: true,
  environmentIbl: true,
  interactionParticles: true,
  maxSimulationSubsteps: 4,
};

const LOW_RENDER: VolumeQualityRenderDefaults = {
  defaultDenoise: false,
  defaultTemporalDenoise: false,
  defaultBloom: false,
  defaultSharpen: false,
  defaultSharpenAmount: 0.5,
  maxPixelRatio: 1,
  shadowMapSize: 256,
  shadowsEnabled: false,
  cheapVolumeSampling: true,
  studioFloorFilm: false,
  environmentIbl: false,
  interactionParticles: false,
  maxSimulationSubsteps: 1,
};

const VALIDATION_RENDER: VolumeQualityRenderDefaults = {
  // Soft Gaussian on the volume pass hides residual ray grain after dither.
  defaultDenoise: true,
  defaultTemporalDenoise: true,
  defaultBloom: true,
  defaultSharpen: false,
  defaultSharpenAmount: 0.35,
  maxPixelRatio: 2,
  shadowMapSize: 1024,
  // Full volumetric shadow casting raymarches the volume a second time and
  // made the Balanced editing profile miss even a 30 Hz frame budget on
  // macOS/Metal. Validation numerics do not depend on this render-only pass.
  shadowsEnabled: false,
  cheapVolumeSampling: false,
  studioFloorFilm: true,
  environmentIbl: true,
  interactionParticles: true,
  maxSimulationSubsteps: 4,
};

const FIDELITY_RENDER: VolumeQualityRenderDefaults = {
  defaultDenoise: true,
  defaultTemporalDenoise: false,
  defaultBloom: true,
  defaultSharpen: false,
  defaultSharpenAmount: 0.35,
  maxPixelRatio: 2,
  shadowMapSize: 1024,
  shadowsEnabled: true,
  cheapVolumeSampling: false,
  studioFloorFilm: true,
  environmentIbl: true,
  interactionParticles: true,
  maxSimulationSubsteps: 4,
};

/** Survival profile for fallback adapters / weak integrated GPUs. */
export const VOLUME_SURVIVAL_QUALITY: VolumeQuality = 'low';
/** Default for new interactive sessions / agent smoke (macOS product decision). */
export const VOLUME_INTERACTIVE_QUALITY: VolumeQuality = 'safe';
/** Default for wall-physics calibration under macos-metal thresholds. */
export const VOLUME_VALIDATION_QUALITY: VolumeQuality = 'balanced';

/**
 * Visual/performance tiers (not pure physics accuracy):
 * - Économe (low): survival grid, no IBL/TSL floor film/particles; CPU albedo stain remains
 * - Performance (safe): interactive 60 Hz, look-first, cheaper numerics
 * - Équilibré (balanced): validation + better volume body
 * - Référence / High: fidelity / max cost
 */
export const VOLUME_QUALITY_PROFILES: Record<VolumeQuality, VolumeQualityProfile> = {
  low: profile(
    'Économe · survie',
    'interactive',
    'Petite grille · pas d’IBL ni film TSL au sol · taches CPU · machines limitées / repli',
    [40, 40, 80],
    [24, 24, 48],
    2,
    16,
    0.28,
    512,
    1_024,
    LOW_RENDER,
  ),
  safe: profile(
    'Performance · 60 Hz',
    'interactive',
    'Look d’abord · ombres off · physique simplifiée · laptops / intégration',
    [64, 64, 128],
    [40, 40, 80],
    2,
    // Spatial jitter (SAFE_SPATIAL_JITTER of a step) breaks raymarch bands
    // without a full-step dither. Do not raise this budget to hide grain.
    40,
    // Calibrated on macOS/Electron: keeps median GPU render within the 60 Hz
    // budget. A TSL jitter-amplitude change still requires a fresh campaign.
    0.42,
    2_048,
    4_096,
    INTERACTIVE_RENDER,
  ),
  balanced: profile(
    'Équilibré · qualité',
    'validation',
    'Meilleur corps de volume · denoise · ~25–40 FPS · validation paroi',
    [80, 80, 160],
    [48, 48, 96],
    4,
    // Keep steps high; scale is the main interactive lever.
    56,
    0.7,
    4_096,
    8_192,
    VALIDATION_RENDER,
  ),
  reference: profile(
    'Référence · fidélité',
    'fidelity',
    'Coût élevé · non interactif · parité amont Three.js',
    [100, 100, 200],
    [64, 64, 128],
    2,
    64,
    0.72,
    8_192,
    16_384,
    FIDELITY_RENDER,
  ),
  high: profile(
    'Cinéma · max',
    'fidelity',
    'Coût maximal · prévis / capture · pas le mode édition',
    [128, 128, 256],
    [80, 80, 160],
    4,
    80,
    0.85,
    16_384,
    32_768,
    FIDELITY_RENDER,
  ),
};

export function hybridSubstepCapForProfile(
  profile: VolumeQualityProfile,
  absoluteMax = 4,
): number {
  const authored = Number.isFinite(profile.maxSimulationSubsteps)
    ? Math.round(profile.maxSimulationSubsteps)
    : absoluteMax;
  return Math.max(1, Math.min(absoluteMax, authored));
}

/**
 * Heuristic for SwiftShader / WARP / llvmpipe — not a capability probe.
 */
export function describesSoftwareWebGpuAdapter(
  vendor?: string | null,
  device?: string | null,
  description?: string | null,
): boolean {
  const haystack = `${vendor ?? ''} ${device ?? ''} ${description ?? ''}`.toLowerCase();
  return /swiftshader|llvmpipe|softpipe|microsoft basic render|\bwarp\b|cpu rasterizer/.test(
    haystack,
  );
}

/**
 * Auto-select Économe only for the default Fluide profile on a clearly weak
 * host. Explicit URL/campaign quality and any non-safe choice stay put.
 */
export function shouldPreferLowQuality(input: {
  quality: VolumeQuality;
  adapterIsFallback: boolean | null;
  qualityPinnedByQuery?: boolean;
  deviceMemoryGiB?: number | null;
  adapterVendor?: string | null;
  adapterDevice?: string | null;
  adapterDescription?: string | null;
}): boolean {
  if (input.qualityPinnedByQuery) return false;
  if (input.quality !== 'safe') return false;
  if (input.adapterIsFallback === true) return true;
  if (
    describesSoftwareWebGpuAdapter(
      input.adapterVendor,
      input.adapterDevice,
      input.adapterDescription,
    )
  ) {
    return true;
  }
  const memory = input.deviceMemoryGiB;
  return typeof memory === 'number' && Number.isFinite(memory) && memory > 0 && memory <= 2;
}

export function assertVolumeProfileSupported(
  limits: GPUSupportedLimits,
  profile: VolumeQualityProfile,
): void {
  const largestDimension = Math.max(...profile.grid, ...profile.collisionGrid);
  if (largestDimension > limits.maxTextureDimension3D) {
    throw new Error(
      `Profil ${profile.label} non supporté : dimension 3D ${largestDimension}, `
      + `limite GPU ${limits.maxTextureDimension3D}.`,
    );
  }
}
