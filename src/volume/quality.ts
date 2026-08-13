import type { VolumeQuality } from '../types';

// 6 vector RGBA16F fields (velocity ×2, dye ×2, MacCormack scratch, curl)
// + 3 scalar r32float fields (divergence, pressure ×2). r16float is not
// storage-capable in core WebGPU; r32float is. Rollback of the scalar
// format is VOLUME_SCALAR_STORAGE_FORMAT = 'rgba16float'.
export const VOLUME_STORAGE_TEXTURE_COUNT = 9;
export const VOLUME_VECTOR_STORAGE_COUNT = 6;
export const VOLUME_SCALAR_STORAGE_COUNT = 3;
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
  /** Bloom stays on for look; strength remains user-controlled. */
  defaultBloom: boolean;
  /** Performance (safe) turns RCAS on by default to restore micro-contrast at low scale. */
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
   * Skip per-step snoise + velocity warp in the volume raymarch (and use one
   * in-scatter shadow tap). Interactive only — fidelity keeps the full look.
   */
  cheapVolumeSampling: boolean;
  estimatedTextureMiB: number;
  estimatedEmissionAccumulatorMiB: number;
  estimatedSurfaceBufferMiB: number;
  estimatedCollisionFieldMiB: number;
  estimatedWorkingSetMiB: number;
}

interface VolumeQualityRenderDefaults {
  defaultDenoise: boolean;
  defaultBloom: boolean;
  defaultSharpen: boolean;
  defaultSharpenAmount: number;
  maxPixelRatio: number;
  shadowMapSize: number;
  shadowsEnabled: boolean;
  cheapVolumeSampling: boolean;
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
    defaultBloom: renderDefaults.defaultBloom,
    defaultSharpen: renderDefaults.defaultSharpen,
    defaultSharpenAmount: renderDefaults.defaultSharpenAmount,
    maxPixelRatio: renderDefaults.maxPixelRatio,
    shadowMapSize: renderDefaults.shadowMapSize,
    shadowsEnabled: renderDefaults.shadowsEnabled,
    cheapVolumeSampling: renderDefaults.cheapVolumeSampling,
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
  // Soft bloom is cheap relative to raymarch and restores fire glow after
  // shadows/cheap-sampling cuts. Denoise stays off (full-screen blur).
  defaultBloom: true,
  // Low renderScale needs RCAS so silhouettes do not read as soap.
  defaultSharpen: true,
  defaultSharpenAmount: 0.5,
  maxPixelRatio: 1.5,
  shadowMapSize: 512,
  shadowsEnabled: false,
  // Full volume sampling again: cheap path left only a flat emissive disk
  // (no rising plume) on Safe interactive — keep shadows off for perf.
  cheapVolumeSampling: false,
};

const VALIDATION_RENDER: VolumeQualityRenderDefaults = {
  // Soft Gaussian on the volume pass hides residual ray grain after dither.
  defaultDenoise: true,
  defaultBloom: true,
  defaultSharpen: false,
  defaultSharpenAmount: 0.35,
  maxPixelRatio: 2,
  shadowMapSize: 1024,
  shadowsEnabled: true,
  cheapVolumeSampling: false,
};

const FIDELITY_RENDER: VolumeQualityRenderDefaults = {
  defaultDenoise: true,
  defaultBloom: true,
  defaultSharpen: false,
  defaultSharpenAmount: 0.35,
  maxPixelRatio: 2,
  shadowMapSize: 1024,
  shadowsEnabled: true,
  cheapVolumeSampling: false,
};

/** Default for new interactive sessions / agent smoke (macOS product decision). */
export const VOLUME_INTERACTIVE_QUALITY: VolumeQuality = 'safe';
/** Default for wall-physics calibration under macos-metal thresholds. */
export const VOLUME_VALIDATION_QUALITY: VolumeQuality = 'balanced';

/**
 * Visual/performance tiers (not pure physics accuracy):
 * - Performance (safe): interactive 60 Hz, look-first, cheaper numerics
 * - Équilibré (balanced): validation + better volume body
 * - Référence / High: fidelity / max cost
 */
export const VOLUME_QUALITY_PROFILES: Record<VolumeQuality, VolumeQualityProfile> = {
  safe: profile(
    'Performance · 60 Hz',
    'interactive',
    'Look d’abord · ombres off · physique simplifiée · laptops / intégration',
    [64, 64, 128],
    [40, 40, 80],
    2,
    // Prefer denser raymarch; tune cost primarily via renderScale (not steps).
    36,
    // Slightly lower scale than before so higher steps stay interactive.
    0.52,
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
    40,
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
    36,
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
    42,
    0.85,
    16_384,
    32_768,
    FIDELITY_RENDER,
  ),
};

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
