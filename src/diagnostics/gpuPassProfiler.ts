/**
 * User-triggered WebGPU compute-group pass profiler (Three r185 timestamp queries).
 *
 * Invariants:
 * - never runs per frame — only on explicit capture;
 * - split submissions attribute cost per logical group, not a baseline FPS;
 * - group timings cover one simulation substep; frame totals cover the resolved frame;
 * - occupancy uses a dedicated timestamp id (never the simulation aggregate id).
 */

export const GPU_PASS_PROFILE_METHOD = 'three-r185-compute-group-capture-v2' as const;
export const GPU_PASS_PROFILE_SCHEMA_VERSION = 2 as const;

/** Default multi-sample count for median capture (odd → clean median). */
export const GPU_PASS_PROFILE_DEFAULT_SAMPLE_COUNT = 3 as const;
export const GPU_PASS_PROFILE_MAX_SAMPLE_COUNT = 5 as const;

export const GPU_COMPUTE_GROUP_IDS = {
  /** Aggregate / non-capture batch id (all groups in one submission). */
  simulation: 9_100_000,
  maintenance: 9_100_001,
  advection: 9_100_002,
  pressure: 9_100_003,
  projection: 9_100_004,
  emission: 9_100_005,
  /** Dedicated id — never reuse `simulation` for occupancy attribution. */
  occupancy: 9_100_006,
} as const;

export type GpuComputeGroupId = keyof typeof GPU_COMPUTE_GROUP_IDS;

export interface GpuPassTimingGroup {
  id: string;
  label: string;
  dispatches: number;
  durationMs: number;
  /** Share of sum(group.durationMs) in [0, 1]. */
  shareOfCaptured: number;
  /** durationMs / dispatches when dispatches > 0, else null. */
  msPerDispatch: number | null;
  /** Across multi-sample median reports: max − min of raw samples for this group. */
  sampleSpreadMs: number | null;
}

export interface GpuPassCaptureContext {
  quality: string;
  grid: readonly [number, number, number];
  pressureIterations: number;
  effectivePressureIterations: number;
  substepsInFrame: number;
  hybridMode: string;
  hybridQualityRetention: number;
  emissionEnabled: boolean;
  emittedSampleWork: number;
  activeEmitterSlots: number;
  raySteps: number;
  effectiveRaySteps: number;
  renderScale: number;
  effectiveRenderScale: number;
  canvasWidth: number;
  canvasHeight: number;
  pixelRatio: number;
  adapterVendor: string | null;
  adapterArchitecture: string | null;
  adapterDevice: string | null;
}

export type GpuPassCaptureMode = 'single' | 'multi-sample-median';

export type GpuPassProfileBackend = 'volume3d' | 'planar2d';
export type GpuPassTimestampSource =
  | 'three-r185-webgpu-timestamp-query'
  | 'webgpu-timestamp-query-native';

export interface GpuPassProfileReport {
  method: string;
  schemaVersion: typeof GPU_PASS_PROFILE_SCHEMA_VERSION;
  generatedAt: string;
  backend: GpuPassProfileBackend;
  timestampSource: GpuPassTimestampSource;
  captureMode: GpuPassCaptureMode;
  sampleCount: number;
  capturedSimulationTime: number;
  /** Frame-level compute pool total from Three resolve (may span multiple substeps). */
  totalComputeMs: number;
  /** Frame-level render pool total from Three resolve. */
  totalRenderMs: number;
  /** Sum of attributed group durations for the captured substep. */
  capturedGroupMs: number;
  /**
   * max(0, totalComputeMs − capturedGroupMs). Not "missing group work" —
   * other substeps, non-captured compute, and split-submit overhead.
   */
  frameResidualComputeMs: number;
  /** capturedGroupMs / totalComputeMs when total > 0, else null. */
  substepShareOfFrameCompute: number | null;
  /** Group with highest durationMs, if any. */
  bottleneckGroupId: string | null;
  groups: readonly GpuPassTimingGroup[];
  context: GpuPassCaptureContext | null;
  interpretation: {
    userTriggeredReadback: true;
    perFrameReadback: false;
    splitSubmissionPattern: boolean;
    oneSimulationSubstep: boolean;
    renderPassesAggregated: boolean;
    nativeRequestAnimationFrame: boolean;
    multiSampleMedian: boolean;
  };
  warnings: readonly string[];
}

export interface GpuPassTimingGroupInput {
  id: string;
  label: string;
  dispatches: number;
  durationMs: number;
  sampleSpreadMs?: number | null;
}

export interface BuildGpuPassProfileReportInput {
  generatedAt?: string;
  method?: string;
  backend?: GpuPassProfileBackend;
  timestampSource?: GpuPassTimestampSource;
  captureMode?: GpuPassCaptureMode;
  sampleCount?: number;
  capturedSimulationTime: number;
  totalComputeMs: number;
  totalRenderMs: number;
  groups: readonly GpuPassTimingGroupInput[];
  context?: GpuPassCaptureContext | null;
  extraWarnings?: readonly string[];
  warningPreset?: 'volume3d' | 'planar2d';
  splitSubmissionPattern?: boolean;
  oneSimulationSubstep?: boolean;
  renderPassesAggregated?: boolean;
  nativeRequestAnimationFrame?: boolean;
}

export interface TimestampedComputeGroup<T> extends Array<T> {
  readonly isComputeNode: true;
  readonly id: number;
}

export interface ThreeTimestampBackendLike {
  getTimestampUID(group: unknown): string;
  hasTimestampQuery(uid: string): boolean;
  getTimestamp(uid: string): number;
}

export interface CapturedComputeGroup {
  id: string;
  label: string;
  dispatches: number;
  timestampUid: string;
}

export interface CaptureGpuPassProfileOptions {
  /** 1 = single shot; 3 (default multi) = median of N independent substeps. */
  sampleCount?: number;
}

/** Tags an r185 compute array so Backend.updateTimeStampUID classifies it as compute. */
export function tagTimestampedComputeGroup<T>(nodes: T[], id: number): TimestampedComputeGroup<T> {
  Object.defineProperties(nodes, {
    isComputeNode: { configurable: false, enumerable: false, value: true },
    id: { configurable: false, enumerable: false, value: id },
  });
  return nodes as TimestampedComputeGroup<T>;
}

export function getThreeTimestampBackend(renderer: unknown): ThreeTimestampBackendLike | null {
  const backend = (renderer as { backend?: Partial<ThreeTimestampBackendLike> } | null)?.backend;
  return backend
    && typeof backend.getTimestampUID === 'function'
    && typeof backend.hasTimestampQuery === 'function'
    && typeof backend.getTimestamp === 'function'
    ? backend as ThreeTimestampBackendLike
    : null;
}

export function clampGpuPassSampleCount(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return 1;
  return Math.max(1, Math.min(GPU_PASS_PROFILE_MAX_SAMPLE_COUNT, Math.round(numeric)));
}

export function medianFinite(values: readonly number[]): number {
  const finite = values.filter((value) => Number.isFinite(value));
  if (finite.length === 0) return 0;
  const sorted = [...finite].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function enrichGpuPassTimingGroups(
  groups: readonly GpuPassTimingGroupInput[],
): GpuPassTimingGroup[] {
  const total = groups.reduce(
    (sum, group) => sum + (Number.isFinite(group.durationMs) ? Math.max(0, group.durationMs) : 0),
    0,
  );
  return groups.map((group) => {
    const durationMs = Number.isFinite(group.durationMs) ? Math.max(0, group.durationMs) : 0;
    const dispatches = Math.max(0, Math.round(group.dispatches));
    return {
      id: group.id,
      label: group.label,
      dispatches,
      durationMs,
      shareOfCaptured: total > 0 ? durationMs / total : 0,
      msPerDispatch: dispatches > 0 ? durationMs / dispatches : null,
      sampleSpreadMs: group.sampleSpreadMs ?? null,
    };
  });
}

export function buildGpuPassProfileReport(
  input: BuildGpuPassProfileReportInput,
): GpuPassProfileReport {
  const groups = enrichGpuPassTimingGroups(input.groups);
  const capturedGroupMs = groups.reduce((sum, group) => sum + group.durationMs, 0);
  const totalComputeMs = Number.isFinite(input.totalComputeMs)
    ? Math.max(0, input.totalComputeMs)
    : 0;
  const totalRenderMs = Number.isFinite(input.totalRenderMs)
    ? Math.max(0, input.totalRenderMs)
    : 0;
  const frameResidualComputeMs = Math.max(0, totalComputeMs - capturedGroupMs);
  const substepShareOfFrameCompute = totalComputeMs > 0
    ? Math.min(1, capturedGroupMs / totalComputeMs)
    : null;

  let bottleneckGroupId: string | null = null;
  let bottleneckMs = -1;
  for (const group of groups) {
    if (group.durationMs > bottleneckMs) {
      bottleneckMs = group.durationMs;
      bottleneckGroupId = group.id;
    }
  }

  const captureMode = input.captureMode ?? 'single';
  const sampleCount = clampGpuPassSampleCount(input.sampleCount ?? 1);
  const multiSampleMedian = captureMode === 'multi-sample-median' || sampleCount > 1;

  const planarPreset = input.warningPreset === 'planar2d' || input.backend === 'planar2d';
  const warnings = planarPreset
    ? [
      'Planar2D : timestamps WebGPU natifs (query-pairs). Ce n’est pas resolveTimestampsAsync Three, ni une baseline FPS.',
      'Chaque échantillon est une frame requestAnimationFrame. Readback uniquement sur action utilisateur.',
      ...(multiSampleMedian
        ? ['Médiane multi-échantillon : N frames rAF indépendantes.']
        : []),
      ...(input.extraWarnings ?? []),
    ]
    : [
      'La capture fractionne un seul sous-pas en soumissions distinctes : les durées servent à l’attribution, pas à une baseline FPS.',
      'Le total compute couvre la frame résolue ; les groupes détaillés couvrent un seul sous-pas de simulation.',
      'frameResidualComputeMs = max(0, totalCompute − groupes) inclut d’autres sous-pas, compute hors capture et overhead de split — pas un « trou » de groupes manquants.',
      'Raymarch, ombre, débruitage et bloom restent agrégés : r185 ne publie pas leurs labels via PostProcessing.',
      ...(multiSampleMedian
        ? ['Médiane multi-échantillon : chaque échantillon est un sous-pas indépendant (soumissions split).']
        : []),
      ...(input.extraWarnings ?? []),
    ];

  return {
    method: input.method ?? GPU_PASS_PROFILE_METHOD,
    schemaVersion: GPU_PASS_PROFILE_SCHEMA_VERSION,
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    backend: input.backend ?? 'volume3d',
    timestampSource: input.timestampSource ?? 'three-r185-webgpu-timestamp-query',
    captureMode: multiSampleMedian ? 'multi-sample-median' : 'single',
    sampleCount: multiSampleMedian ? Math.max(2, sampleCount) : 1,
    capturedSimulationTime: input.capturedSimulationTime,
    totalComputeMs,
    totalRenderMs,
    capturedGroupMs,
    frameResidualComputeMs,
    substepShareOfFrameCompute,
    bottleneckGroupId,
    groups,
    context: input.context ?? null,
    interpretation: {
      userTriggeredReadback: true,
      perFrameReadback: false,
      splitSubmissionPattern: input.splitSubmissionPattern ?? !planarPreset,
      oneSimulationSubstep: input.oneSimulationSubstep ?? !planarPreset,
      renderPassesAggregated: input.renderPassesAggregated ?? !planarPreset,
      nativeRequestAnimationFrame: input.nativeRequestAnimationFrame ?? planarPreset,
      multiSampleMedian,
    },
    warnings,
  };
}

/**
 * Median-aggregate independent single-shot reports into one multi-sample report.
 * Group ids present in any sample are kept; missing samples contribute 0 for that id.
 */
export function aggregateGpuPassProfileSamples(
  samples: readonly GpuPassProfileReport[],
): GpuPassProfileReport {
  if (samples.length === 0) {
    return buildGpuPassProfileReport({
      captureMode: 'multi-sample-median',
      sampleCount: 0,
      capturedSimulationTime: 0,
      totalComputeMs: 0,
      totalRenderMs: 0,
      groups: [],
      extraWarnings: ['Aucun échantillon GPU à agréger.'],
    });
  }
  if (samples.length === 1) {
    const only = samples[0]!;
    return {
      ...only,
      captureMode: 'single',
      sampleCount: 1,
      interpretation: { ...only.interpretation, multiSampleMedian: false },
    };
  }

  const groupOrder: string[] = [];
  const labels = new Map<string, string>();
  for (const sample of samples) {
    for (const group of sample.groups) {
      if (!labels.has(group.id)) {
        labels.set(group.id, group.label);
        groupOrder.push(group.id);
      }
    }
  }

  const groups: GpuPassTimingGroupInput[] = groupOrder.map((id) => {
    const durations = samples.map(
      (sample) => sample.groups.find((group) => group.id === id)?.durationMs ?? 0,
    );
    const dispatches = samples.map(
      (sample) => sample.groups.find((group) => group.id === id)?.dispatches ?? 0,
    );
    const finiteDurations = durations.filter((value) => Number.isFinite(value));
    const spread = finiteDurations.length > 0
      ? Math.max(...finiteDurations) - Math.min(...finiteDurations)
      : 0;
    return {
      id,
      label: labels.get(id) ?? id,
      dispatches: Math.round(medianFinite(dispatches)),
      durationMs: medianFinite(durations),
      sampleSpreadMs: spread,
    };
  });

  const last = samples[samples.length - 1]!;
  const extraWarnings = [
    ...new Set(samples.flatMap((sample) => sample.warnings.filter(
      (warning) => !warning.startsWith('La capture fractionne')
        && !warning.startsWith('Le total compute')
        && !warning.startsWith('frameResidual')
        && !warning.startsWith('Raymarch')
        && !warning.startsWith('Médiane multi'),
    ))),
  ];

  return buildGpuPassProfileReport({
    generatedAt: new Date().toISOString(),
    method: last.method,
    backend: last.backend,
    timestampSource: last.timestampSource,
    captureMode: 'multi-sample-median',
    sampleCount: samples.length,
    capturedSimulationTime: last.capturedSimulationTime,
    totalComputeMs: medianFinite(samples.map((sample) => sample.totalComputeMs)),
    totalRenderMs: medianFinite(samples.map((sample) => sample.totalRenderMs)),
    groups,
    context: last.context,
    extraWarnings,
    warningPreset: last.backend === 'planar2d' ? 'planar2d' : 'volume3d',
    splitSubmissionPattern: last.interpretation.splitSubmissionPattern,
    oneSimulationSubstep: last.interpretation.oneSimulationSubstep,
    renderPassesAggregated: last.interpretation.renderPassesAggregated,
    nativeRequestAnimationFrame: last.interpretation.nativeRequestAnimationFrame,
  });
}

export function readCapturedComputeGroups(
  backend: ThreeTimestampBackendLike,
  groups: readonly CapturedComputeGroup[],
): { groups: GpuPassTimingGroupInput[]; warnings: string[] } {
  const timings: GpuPassTimingGroupInput[] = [];
  const warnings: string[] = [];
  for (const group of groups) {
    if (!backend.hasTimestampQuery(group.timestampUid)) {
      warnings.push(`Timestamp indisponible pour ${group.label}.`);
      continue;
    }
    const durationMs = backend.getTimestamp(group.timestampUid);
    if (!Number.isFinite(durationMs) || durationMs < 0) {
      warnings.push(`Timestamp invalide pour ${group.label}.`);
      continue;
    }
    timings.push({
      id: group.id,
      label: group.label,
      dispatches: Math.max(0, Math.round(group.dispatches)),
      durationMs,
    });
  }
  return { groups: timings, warnings };
}

export function formatGpuPassProfileExport(report: GpuPassProfileReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

export function gpuPassProfileFileName(report: GpuPassProfileReport, now = new Date()): string {
  const stamp = now.toISOString().replaceAll(':', '-').replace(/\.\d{3}Z$/, 'Z');
  const mode = report.captureMode === 'multi-sample-median'
    ? `median${report.sampleCount}`
    : 'single';
  return `flame-lab-gpu-pass-${mode}-${stamp}.json`;
}
