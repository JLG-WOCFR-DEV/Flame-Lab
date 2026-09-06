import {
  analyzePerformance,
  FRAME_BUDGET_60HZ_MS,
} from '../diagnostics/performanceAdvisor';
import type { BackendMode, SimulationMetrics, VolumeMetrics, VolumeQuality } from '../types';
import { VOLUME_QUALITY_PROFILES } from '../volume/quality';

function budgetHint(fps: number, frameCpuP95: number, overloadFrames: number): {
  level: 'ok' | 'warn' | 'bad' | 'idle';
  text: string;
} {
  if (fps <= 0 && frameCpuP95 <= 0) return { level: 'idle', text: 'en attente…' };
  if (overloadFrames > 30 || (fps > 0 && fps < 20) || frameCpuP95 > 40) {
    return { level: 'bad', text: 'surcharge' };
  }
  if ((fps > 0 && fps < 45) || frameCpuP95 > 22) {
    return { level: 'warn', text: 'limite' };
  }
  return { level: 'ok', text: 'stable' };
}

function planarGridFromResolution(resolution: number | undefined): readonly [number, number, number] {
  if (typeof resolution === 'number' && Number.isFinite(resolution) && resolution > 0) {
    const rounded = Math.round(resolution);
    return [rounded, rounded, 1];
  }
  return [0, 0, 1];
}

/** Machine-readable snapshot for agents / console (no GPU readback). */
export function createPerformanceSnapshot(input: {
  backend: BackendMode;
  quality?: VolumeQuality;
  volumeMetrics?: VolumeMetrics | null;
  planarMetrics?: SimulationMetrics | null;
  phase?: string;
  message?: string;
}) {
  const isVolume = input.backend === 'volume3d';
  const vm = input.volumeMetrics;
  const pm = input.planarMetrics;
  const profile = VOLUME_QUALITY_PROFILES[input.quality ?? 'safe'];
  const fps = isVolume ? (vm?.fps ?? 0) : (pm?.fps ?? 0);
  const frameCpuMs = isVolume ? (vm?.frameCpuMs ?? 0) : (pm?.frameCpuMs ?? 0);
  const frameCpuP95Ms = isVolume ? (vm?.frameCpuP95Ms ?? 0) : (pm?.frameCpuP95Ms ?? 0);
  const frameIntervalMs = isVolume ? (vm?.frameIntervalMs ?? 0) : (pm?.frameIntervalMs ?? 0);
  const frameIntervalP50Ms = isVolume
    ? (vm?.frameIntervalP50Ms ?? 0)
    : (pm?.frameIntervalP50Ms ?? 0);
  const frameIntervalP95Ms = isVolume
    ? (vm?.frameIntervalP95Ms ?? 0)
    : (pm?.frameIntervalP95Ms ?? 0);
  const overloadFrames = isVolume ? (vm?.overloadFrames ?? 0) : (pm?.overloadFrames ?? 0);
  const health = budgetHint(fps, frameCpuP95Ms, overloadFrames);
  const advice = analyzePerformance({
    backend: input.backend,
    quality: input.quality,
    fps,
    frameCpuMs,
    frameCpuP95Ms,
    frameIntervalMs,
    frameIntervalP95Ms,
    simulationCpuMs: isVolume ? (vm?.simulationCpuMs ?? 0) : (pm?.simulationCpuMs ?? 0),
    renderCpuMs: isVolume ? (vm?.renderCpuMs ?? 0) : (pm?.renderCpuMs ?? 0),
    gpuTimingStatus: isVolume
      ? (vm?.gpuTimingStatus ?? 'unavailable')
      : (pm?.gpuTimingStatus ?? 'unavailable'),
    gpuComputeMs: isVolume ? (vm?.gpuComputeMs ?? 0) : (pm?.gpuComputeMs ?? 0),
    gpuComputeP95Ms: isVolume
      ? (vm?.gpuComputeP95Ms ?? 0)
      : (pm?.gpuComputeP95Ms ?? 0),
    gpuRenderMs: isVolume ? (vm?.gpuRenderMs ?? 0) : (pm?.gpuRenderMs ?? 0),
    gpuRenderP95Ms: isVolume
      ? (vm?.gpuRenderP95Ms ?? 0)
      : (pm?.gpuRenderP95Ms ?? 0),
    overloadFrames,
    droppedSimulationSeconds: isVolume
      ? (vm?.droppedSimulationSeconds ?? 0)
      : (pm?.droppedSimulationSeconds ?? 0),
    substeps: isVolume ? (vm?.substeps ?? 0) : (pm?.substeps ?? 0),
    dispatches: isVolume ? (vm?.dispatches ?? 0) : (pm?.dispatchesPerStep ?? 0),
    pressureIterations: vm?.pressureIterations ?? 0,
    effectivePressureIterations: vm?.effectivePressureIterations ?? vm?.pressureIterations ?? 0,
    raySteps: vm?.raySteps ?? 0,
    effectiveRaySteps: vm?.effectiveRaySteps ?? vm?.raySteps ?? 0,
    adaptiveRayActive: vm?.adaptiveRayActive ?? false,
    hybridMode: vm?.hybridMode ?? 'balanced',
    renderScale: vm?.renderScale ?? 1,
    effectiveRenderScale: vm?.effectiveRenderScale ?? vm?.renderScale ?? 1,
    emissionEnabled: vm?.emissionEnabled ?? true,
    activeEmitterCount: vm?.activeEmitterCount ?? 0,
    emittedSampleWork: vm?.emittedSampleWork ?? 0,
    resolveDispatched: vm?.resolveDispatched ?? false,
  });

  return {
    method: 'flame-lab-performance-snapshot-v2' as const,
    generatedAt: new Date().toISOString(),
    backend: input.backend,
    quality: input.quality ?? null,
    phase: input.phase ?? null,
    message: input.message ?? null,
    health: advice.severity === 'idle' ? health.level : advice.severity,
    healthLabel: health.text,
    advice,
    bottleneck: advice.bottleneck,
    frameBudgetMs: FRAME_BUDGET_60HZ_MS,
    frameBudgetRatio: frameCpuMs > 0 ? frameCpuMs / FRAME_BUDGET_60HZ_MS : 0,
    fps,
    frameCpuMs,
    frameCpuP50Ms: isVolume ? (vm?.frameCpuP50Ms ?? 0) : (pm?.frameCpuP50Ms ?? 0),
    frameCpuP95Ms,
    frameIntervalMs,
    frameIntervalP50Ms,
    frameIntervalP95Ms,
    simulationCpuMs: isVolume ? (vm?.simulationCpuMs ?? 0) : (pm?.simulationCpuMs ?? 0),
    simulationCpuP95Ms: isVolume ? (vm?.simulationCpuP95Ms ?? 0) : (pm?.simulationCpuP95Ms ?? 0),
    renderCpuMs: isVolume ? (vm?.renderCpuMs ?? 0) : (pm?.renderCpuMs ?? 0),
    renderCpuP95Ms: isVolume ? (vm?.renderCpuP95Ms ?? 0) : (pm?.renderCpuP95Ms ?? 0),
    gpuTimingStatus: isVolume
      ? (vm?.gpuTimingStatus ?? 'unavailable')
      : (pm?.gpuTimingStatus ?? 'unavailable'),
    gpuComputeMs: isVolume ? (vm?.gpuComputeMs ?? 0) : (pm?.gpuComputeMs ?? 0),
    gpuComputeP50Ms: isVolume
      ? (vm?.gpuComputeP50Ms ?? 0)
      : (pm?.gpuComputeP50Ms ?? 0),
    gpuComputeP95Ms: isVolume
      ? (vm?.gpuComputeP95Ms ?? 0)
      : (pm?.gpuComputeP95Ms ?? 0),
    gpuRenderMs: isVolume ? (vm?.gpuRenderMs ?? 0) : (pm?.gpuRenderMs ?? 0),
    gpuRenderP50Ms: isVolume
      ? (vm?.gpuRenderP50Ms ?? 0)
      : (pm?.gpuRenderP50Ms ?? 0),
    gpuRenderP95Ms: isVolume
      ? (vm?.gpuRenderP95Ms ?? 0)
      : (pm?.gpuRenderP95Ms ?? 0),
    gpuTimingSamples: isVolume
      ? (vm?.gpuTimingSamples ?? 0)
      : (pm?.gpuTimingSamples ?? 0),
    substeps: isVolume ? (vm?.substeps ?? 0) : (pm?.substeps ?? 0),
    substepsP95: isVolume ? 0 : (pm?.substepsP95 ?? 0),
    dispatches: isVolume ? (vm?.dispatches ?? 0) : (pm?.dispatchesPerStep ?? 0),
    dispatchesPerFrameP95: isVolume ? 0 : (pm?.dispatchesPerFrameP95 ?? 0),
    submissionsPerFrameP95: isVolume ? 0 : (pm?.submissionsPerFrameP95 ?? 0),
    overloadFrames,
    droppedSimulationSeconds: isVolume
      ? (vm?.droppedSimulationSeconds ?? 0)
      : (pm?.droppedSimulationSeconds ?? 0),
    recentOverloadRatio: isVolume ? 0 : (pm?.recentOverloadRatio ?? 0),
    recentDroppedSimulationSeconds: isVolume
      ? 0
      : (pm?.recentDroppedSimulationSeconds ?? 0),
    metricWindowSeconds: isVolume ? 0 : (pm?.metricWindowSeconds ?? 0),
    simulatedSeconds: isVolume ? (vm?.simulatedSeconds ?? 0) : (pm?.simulatedSeconds ?? 0),
    pressureIterations: vm?.pressureIterations ?? 0,
    effectivePressureIterations: vm?.effectivePressureIterations ?? vm?.pressureIterations ?? 0,
    pressureLevels: pm?.pressureLevels ?? 0,
    cflReductionLevels: pm?.cflReductionLevels ?? 0,
    raySteps: vm?.raySteps ?? 0,
    effectiveRaySteps: vm?.effectiveRaySteps ?? vm?.raySteps ?? 0,
    adaptiveRayActive: vm?.adaptiveRayActive ?? false,
    hybridMode: vm?.hybridMode ?? 'balanced',
    hybridQualityRetention: vm?.hybridQualityRetention ?? 1,
    adaptivePressureActive: vm?.adaptivePressureActive ?? false,
    adaptiveScaleActive: vm?.adaptiveScaleActive ?? false,
    adaptiveSubstepsActive: vm?.adaptiveSubstepsActive ?? false,
    maxSubstepsBudget: vm?.maxSubstepsBudget ?? 4,
    effectiveRenderScale: vm?.effectiveRenderScale ?? vm?.renderScale ?? 1,
    renderScale: vm?.renderScale ?? 1,
    grid: isVolume ? (vm?.grid ?? profile.grid) : planarGridFromResolution(pm?.gridResolution),
    canvasWidth: isVolume ? (vm?.canvasWidth ?? 0) : (pm?.canvasWidth ?? 0),
    canvasHeight: isVolume ? (vm?.canvasHeight ?? 0) : (pm?.canvasHeight ?? 0),
    pixelRatio: isVolume ? (vm?.pixelRatio ?? 0) : (pm?.pixelRatio ?? 0),
    gpuResources: isVolume ? (vm?.gpuResources ?? null) : (pm?.gpuResources ?? null),
    estimatedWorkingSetMiB: vm?.estimatedWorkingSetMiB ?? 0,
    activeEmitterCount: vm?.activeEmitterCount ?? 0,
    emissionEnabled: vm?.emissionEnabled ?? true,
    emittedSampleWork: vm?.emittedSampleWork ?? 0,
    activeEmitterSlots: vm?.activeEmitterSlots ?? 0,
    resolveDispatched: vm?.resolveDispatched ?? false,
    qualityProfile: isVolume
      ? {
        label: profile.label,
        role: profile.role,
        defaultRaySteps: profile.defaultRaySteps,
        defaultRenderScale: profile.defaultRenderScale,
        defaultPressureIterations: profile.defaultPressureIterations,
        defaultDenoise: profile.defaultDenoise,
        defaultBloom: profile.defaultBloom,
        defaultSharpen: profile.defaultSharpen,
        defaultSharpenAmount: profile.defaultSharpenAmount,
        maxPixelRatio: profile.maxPixelRatio,
        shadowMapSize: profile.shadowMapSize,
        shadowsEnabled: profile.shadowsEnabled,
        cheapVolumeSampling: profile.cheapVolumeSampling,
        defaultSurfaceSamples: profile.defaultSurfaceSamples,
      }
      : null,
    adapter: vm?.capabilities
      ? {
        vendor: vm.capabilities.adapterVendor ?? null,
        architecture: vm.capabilities.adapterArchitecture ?? null,
        device: vm.capabilities.adapterDevice ?? null,
        isFallback: vm.capabilities.adapterIsFallback ?? null,
      }
      : null,
    notes: [
      'No additional GPU readback — values were already published by the runtime.',
      'GPU ms require timestamp-query support and a short warmup.',
      'Planar2D GPU timestamps are resolved asynchronously at low frequency when supported.',
      'frameBudgetMs is a 60 Hz display target, not a product SLA.',
      'frameIntervalMs is the rAF wall interval (true frametime), distinct from frameCpuMs.',
      'advice.bottleneck is a heuristic for the captured window only.',
      'qualityProfile reflects compile-time / boot defaults for the active quality.',
      'gpuResources covers Three-managed resources only and retains no GPU object.',
    ],
  };
}

export type PerformanceSnapshot = ReturnType<typeof createPerformanceSnapshot>;
