/**
 * Browser environment snapshot for campaign archives and agent dumps.
 * No GPU volume readback — only adapter/device metadata already available.
 */

import type { BackendMode, GpuCapabilitySnapshot, VolumeMetrics, VolumeQuality } from '../types.ts';
import { FLAME_LAB_VERSION } from '../version.ts';
import { VOLUME_QUALITY_PROFILES } from '../volume/quality.ts';

export const ENVIRONMENT_SNAPSHOT_METHOD = 'flame-lab-environment-snapshot-v1' as const;
export const ENVIRONMENT_SNAPSHOT_SCHEMA_VERSION = 1 as const;

export interface FlameLabEnvironmentSnapshot {
  schemaVersion: typeof ENVIRONMENT_SNAPSHOT_SCHEMA_VERSION;
  method: typeof ENVIRONMENT_SNAPSHOT_METHOD;
  generatedAt: string;
  applicationVersion: string;
  osHint: string;
  userAgent: string;
  language: string;
  hardwareConcurrency: number | null;
  deviceMemoryGiB: number | null;
  secureContext: boolean;
  webgpu: boolean;
  quality: VolumeQuality | string;
  qualityProfile: {
    label: string;
    grid: readonly [number, number, number];
    collisionGrid: readonly [number, number, number];
    defaultPressureIterations: number;
    defaultRaySteps: number;
    defaultRenderScale: number;
    defaultDenoise: boolean;
    defaultBloom: boolean;
    defaultSharpen: boolean;
    defaultSharpenAmount: number;
    maxPixelRatio: number;
    shadowMapSize: number;
    shadowsEnabled: boolean;
    cheapVolumeSampling: boolean;
  } | null;
  backend: BackendMode | string;
  capabilities: GpuCapabilitySnapshot | null;
  adapter: {
    vendor: string | null;
    architecture: string | null;
    device: string | null;
    description: string | null;
    isFallbackAdapter: boolean | null;
  } | null;
  runtimeHints: {
    fps: number | null;
    gpuComputeP95Ms: number | null;
    gpuTimingStatus: string | null;
    pressureIterations: number | null;
    raySteps: number | null;
    renderScale: number | null;
    droppedSimulationSeconds: number | null;
  };
  metrics: VolumeMetrics | null;
}

function qualityProfileSlice(quality: string) {
  if (quality !== 'safe' && quality !== 'balanced' && quality !== 'reference' && quality !== 'high') {
    return null;
  }
  const profile = VOLUME_QUALITY_PROFILES[quality];
  return {
    label: profile.label,
    grid: profile.grid,
    collisionGrid: profile.collisionGrid,
    defaultPressureIterations: profile.defaultPressureIterations,
    defaultRaySteps: profile.defaultRaySteps,
    defaultRenderScale: profile.defaultRenderScale,
    defaultDenoise: profile.defaultDenoise,
    defaultBloom: profile.defaultBloom,
    defaultSharpen: profile.defaultSharpen,
    defaultSharpenAmount: profile.defaultSharpenAmount,
    maxPixelRatio: profile.maxPixelRatio,
    shadowMapSize: profile.shadowMapSize,
    shadowsEnabled: profile.shadowsEnabled,
    cheapVolumeSampling: profile.cheapVolumeSampling,
  };
}

export function createEnvironmentSnapshot(input: {
  quality: VolumeQuality | string;
  backend: BackendMode | string;
  metrics?: VolumeMetrics | null;
  applicationVersion?: string;
}): FlameLabEnvironmentSnapshot {
  const metrics = input.metrics ?? null;
  const capabilities = metrics?.capabilities ?? null;
  return {
    schemaVersion: ENVIRONMENT_SNAPSHOT_SCHEMA_VERSION,
    method: ENVIRONMENT_SNAPSHOT_METHOD,
    generatedAt: new Date().toISOString(),
    applicationVersion: input.applicationVersion ?? FLAME_LAB_VERSION,
    osHint: typeof navigator !== 'undefined' ? navigator.platform : '',
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    language: typeof navigator !== 'undefined' ? navigator.language : '',
    hardwareConcurrency: typeof navigator !== 'undefined'
      ? (navigator.hardwareConcurrency ?? null)
      : null,
    deviceMemoryGiB: typeof navigator !== 'undefined'
      ? ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null)
      : null,
    secureContext: typeof window !== 'undefined' ? window.isSecureContext : false,
    webgpu: typeof navigator !== 'undefined' && typeof navigator.gpu !== 'undefined',
    quality: input.quality,
    qualityProfile: qualityProfileSlice(String(input.quality)),
    backend: input.backend,
    capabilities,
    adapter: capabilities
      ? {
        vendor: capabilities.adapterVendor ?? null,
        architecture: capabilities.adapterArchitecture ?? null,
        device: capabilities.adapterDevice ?? null,
        description: capabilities.adapterDescription ?? null,
        isFallbackAdapter: capabilities.adapterIsFallback ?? null,
      }
      : null,
    runtimeHints: {
      fps: metrics && Number.isFinite(metrics.fps) ? metrics.fps : null,
      gpuComputeP95Ms: metrics && Number.isFinite(metrics.gpuComputeP95Ms)
        ? metrics.gpuComputeP95Ms
        : null,
      gpuTimingStatus: metrics?.gpuTimingStatus ?? null,
      pressureIterations: metrics && Number.isFinite(metrics.pressureIterations)
        ? metrics.pressureIterations
        : null,
      raySteps: metrics && Number.isFinite(metrics.raySteps) ? metrics.raySteps : null,
      renderScale: metrics && Number.isFinite(metrics.renderScale) ? metrics.renderScale : null,
      droppedSimulationSeconds: metrics && Number.isFinite(metrics.droppedSimulationSeconds)
        ? metrics.droppedSimulationSeconds
        : null,
    },
    metrics,
  };
}
