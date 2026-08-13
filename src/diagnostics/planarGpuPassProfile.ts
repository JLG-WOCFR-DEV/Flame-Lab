/**
 * User-triggered Planar2D GPU timestamp capture.
 *
 * Native WebGPU query-pairs + requestAnimationFrame. Not Three
 * resolveTimestampsAsync, and not a FPS baseline.
 */

import {
  buildGpuPassProfileReport,
  clampGpuPassSampleCount,
  type CaptureGpuPassProfileOptions,
  type GpuPassCaptureContext,
  type GpuPassProfileReport,
} from './gpuPassProfiler.ts';

export const PLANAR_GPU_PASS_PROFILE_METHOD = 'planar-native-raf-median-v1' as const;
export const PLANAR_GPU_PASS_DEFAULT_SAMPLE_COUNT = 5 as const;

export interface PlanarGpuPassSample {
  computeMs: number;
  dispatches: number;
  simulatedSeconds: number;
}

export function clampPlanarGpuPassSampleCount(value: unknown): number {
  return clampGpuPassSampleCount(value);
}

export function buildPlanarGpuPassProfile(input: {
  samples: readonly PlanarGpuPassSample[];
  sampleCount: number;
  gridResolution: number;
  pressureLevels: number;
  canvasWidth: number;
  canvasHeight: number;
  pixelRatio: number;
  adapterVendor?: string | null;
  adapterArchitecture?: string | null;
  adapterDevice?: string | null;
}): GpuPassProfileReport {
  const sampleCount = Math.max(1, input.samples.length);
  const computeValues = input.samples.map((sample) => sample.computeMs);
  const dispatchValues = input.samples.map((sample) => sample.dispatches);
  const last = input.samples[input.samples.length - 1];
  const medianCompute = median(computeValues);
  const medianDispatches = Math.round(median(dispatchValues));
  const spread = computeValues.length > 0
    ? Math.max(...computeValues) - Math.min(...computeValues)
    : 0;

  const context: GpuPassCaptureContext = {
    quality: 'planar2d',
    grid: [input.gridResolution, input.gridResolution, 1],
    pressureIterations: input.pressureLevels,
    effectivePressureIterations: input.pressureLevels,
    substepsInFrame: 1,
    hybridMode: 'fixed',
    hybridQualityRetention: 1,
    emissionEnabled: true,
    emittedSampleWork: 0,
    activeEmitterSlots: 0,
    raySteps: 0,
    effectiveRaySteps: 0,
    renderScale: 1,
    effectiveRenderScale: 1,
    canvasWidth: input.canvasWidth,
    canvasHeight: input.canvasHeight,
    pixelRatio: input.pixelRatio,
    adapterVendor: input.adapterVendor ?? null,
    adapterArchitecture: input.adapterArchitecture ?? null,
    adapterDevice: input.adapterDevice ?? null,
  };

  return buildGpuPassProfileReport({
    method: PLANAR_GPU_PASS_PROFILE_METHOD,
    backend: 'planar2d',
    timestampSource: 'webgpu-timestamp-query-native',
    warningPreset: 'planar2d',
    captureMode: sampleCount > 1 ? 'multi-sample-median' : 'single',
    sampleCount,
    capturedSimulationTime: last?.simulatedSeconds ?? 0,
    totalComputeMs: medianCompute,
    totalRenderMs: 0,
    groups: [{
      id: 'mac-step',
      label: 'Solveur MAC (frame rAF)',
      dispatches: medianDispatches,
      durationMs: medianCompute,
      sampleSpreadMs: sampleCount > 1 ? spread : null,
    }],
    context,
    extraWarnings: [
      'totalRenderMs = 0 : le render Three n’est pas utilisé comme baseline C5.',
    ],
    splitSubmissionPattern: false,
    oneSimulationSubstep: false,
    renderPassesAggregated: false,
    nativeRequestAnimationFrame: true,
  });
}

export function planarGpuPassSampleCountFromOptions(
  options?: CaptureGpuPassProfileOptions,
): number {
  if (options?.sampleCount == null) return PLANAR_GPU_PASS_DEFAULT_SAMPLE_COUNT;
  return clampPlanarGpuPassSampleCount(options.sampleCount);
}

function median(values: readonly number[]): number {
  const finite = values.filter((value) => Number.isFinite(value) && value >= 0);
  if (finite.length === 0) return 0;
  const sorted = [...finite].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}
