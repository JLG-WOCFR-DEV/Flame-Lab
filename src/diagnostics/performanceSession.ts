import type { BackendMode, GpuTimingStatus, VolumeQuality } from '../types';
import {
  MAX_RUNTIME_EVENTS,
  MAX_RUNTIME_TIMING_SAMPLES,
  summarizeRuntimeTimings,
  type RuntimeEvent,
  type RuntimeTimingSample,
  type RuntimeTimingSummary,
} from './runtimeProfiler.ts';
import type { FrameIntervalSessionSnapshot } from './frameIntervalSession.ts';

export const PERFORMANCE_SESSION_METHOD = 'flame-lab-performance-session-v1' as const;
export const PERFORMANCE_SESSION_SCHEMA_VERSION = 1 as const;
export const DEFAULT_PERFORMANCE_SESSION_MAX_SAMPLES = 600;
export const MAX_PERFORMANCE_SESSION_MARKERS = 160;
export const PERFORMANCE_FRAME_BUDGET_MS = 1000 / 60;

export interface PerformanceSessionSampleInput {
  backend: BackendMode;
  quality: VolumeQuality | null;
  phase: string | null;
  fps: number;
  frameCpuMs: number;
  frameCpuP95Ms: number;
  frameIntervalMs?: number;
  frameIntervalP95Ms?: number;
  simulationCpuMs: number;
  simulationCpuP95Ms: number;
  renderCpuMs: number;
  renderCpuP95Ms: number;
  gpuTimingStatus: GpuTimingStatus;
  gpuComputeMs: number;
  gpuComputeP95Ms: number;
  gpuRenderMs: number;
  gpuRenderP95Ms: number;
  substeps: number;
  dispatches: number;
  overloadFrames: number;
  droppedSimulationSeconds: number;
  simulatedSeconds: number;
  pressureIterations: number;
  effectivePressureIterations: number;
  raySteps: number;
  effectiveRaySteps: number;
  renderScale: number;
  effectiveRenderScale: number;
}

export interface PerformanceSessionSample extends PerformanceSessionSampleInput {
  index: number;
  capturedAt: string;
  elapsedMs: number;
}

export type PerformanceSessionMarkerKind =
  | 'manual'
  | 'backend'
  | 'quality'
  | 'phase'
  | 'budget';

export interface PerformanceSessionMarker {
  capturedAt: string;
  elapsedMs: number;
  kind: PerformanceSessionMarkerKind;
  label: string;
  sampleIndex: number;
}

export interface PerformanceSessionCounterDeltas {
  overloadFrames: number;
  droppedSimulationSeconds: number;
}

export interface PerformanceSessionDraft {
  method: typeof PERFORMANCE_SESSION_METHOD;
  schemaVersion: typeof PERFORMANCE_SESSION_SCHEMA_VERSION;
  startedAt: string;
  startedAtMs: number;
  maxSamples: number;
  totalSampleCount: number;
  droppedSampleCount: number;
  samples: readonly PerformanceSessionSample[];
  markers: readonly PerformanceSessionMarker[];
  counterDeltas: PerformanceSessionCounterDeltas;
}

export interface PerformanceMetricSummary {
  sampleCount: number;
  min: number;
  p05: number;
  p50: number;
  p95: number;
  max: number;
  mean: number;
}

export interface PerformanceSessionContext {
  capturedAt: string;
  applicationVersion: string;
  userAgent: string;
  adapterKey: string | null;
  adapterLabel: string | null;
  backend: BackendMode;
  quality: VolumeQuality | null;
  gridKey: string;
  viewportKey: string | null;
  scenarioKey: string | null;
  scenarioLabel: string;
}

export type PerformanceSessionContextInput = Omit<PerformanceSessionContext, 'capturedAt'>;

export interface PerformanceSessionReport {
  method: typeof PERFORMANCE_SESSION_METHOD;
  schemaVersion: typeof PERFORMANCE_SESSION_SCHEMA_VERSION;
  generatedAt: string;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  totalSampleCount: number;
  retainedSampleCount: number;
  droppedSampleCount: number;
  frameBudgetMs: number;
  backends: BackendMode[];
  qualities: VolumeQuality[];
  context: PerformanceSessionContext | null;
  statistics: {
    fps: PerformanceMetricSummary;
    frameCpuMs: PerformanceMetricSummary;
    frameCpuP95Ms: PerformanceMetricSummary;
    simulationCpuP95Ms: PerformanceMetricSummary;
    renderCpuP95Ms: PerformanceMetricSummary;
    gpuComputeP95Ms: PerformanceMetricSummary;
    gpuRenderP95Ms: PerformanceMetricSummary;
  };
  incidents: {
    fpsUnder45Samples: number;
    frameCpuOverBudgetSamples: number;
    gpuComputeOverBudgetSamples: number;
    gpuRenderOverBudgetSamples: number;
    gpuTimingUnavailableSamples: number;
    overloadFramesDelta: number;
    droppedSimulationSecondsDelta: number;
  };
  markers: readonly PerformanceSessionMarker[];
  runtimeEvents: readonly RuntimeEvent[];
  timingSamples: readonly RuntimeTimingSample[];
  timingSummaries: readonly RuntimeTimingSummary[];
  samples: readonly PerformanceSessionSample[];
  warnings: string[];
  frameIntervals: FrameIntervalSessionSnapshot | null;
}

export interface PerformanceSessionRuntimeContext {
  runtimeEvents?: readonly RuntimeEvent[];
  timingSamples?: readonly RuntimeTimingSample[];
  context?: PerformanceSessionContext | null;
  frameIntervals?: FrameIntervalSessionSnapshot | null;
}

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function nonNegative(value: number): number {
  return Math.max(0, finite(value));
}

function sanitizeContext(
  context: PerformanceSessionContext | null | undefined,
): PerformanceSessionContext | null {
  if (!context) return null;
  const capturedAt = Number.isFinite(Date.parse(context.capturedAt))
    ? new Date(context.capturedAt).toISOString()
    : new Date().toISOString();
  return {
    capturedAt,
    applicationVersion: String(context.applicationVersion).slice(0, 40),
    userAgent: String(context.userAgent).slice(0, 320),
    adapterKey: context.adapterKey ? String(context.adapterKey).slice(0, 320) : null,
    adapterLabel: context.adapterLabel ? String(context.adapterLabel).slice(0, 200) : null,
    backend: context.backend,
    quality: context.quality,
    gridKey: String(context.gridKey).slice(0, 80),
    viewportKey: context.viewportKey ? String(context.viewportKey).slice(0, 80) : null,
    scenarioKey: context.scenarioKey ? String(context.scenarioKey).slice(0, 120) : null,
    scenarioLabel: String(context.scenarioLabel).slice(0, 160),
  };
}

function sanitizeSample(input: PerformanceSessionSampleInput): PerformanceSessionSampleInput {
  return {
    ...input,
    phase: input.phase ? String(input.phase).slice(0, 80) : null,
    fps: nonNegative(input.fps),
    frameCpuMs: nonNegative(input.frameCpuMs),
    frameCpuP95Ms: nonNegative(input.frameCpuP95Ms),
    frameIntervalMs: nonNegative(input.frameIntervalMs ?? 0),
    frameIntervalP95Ms: nonNegative(input.frameIntervalP95Ms ?? 0),
    simulationCpuMs: nonNegative(input.simulationCpuMs),
    simulationCpuP95Ms: nonNegative(input.simulationCpuP95Ms),
    renderCpuMs: nonNegative(input.renderCpuMs),
    renderCpuP95Ms: nonNegative(input.renderCpuP95Ms),
    gpuComputeMs: nonNegative(input.gpuComputeMs),
    gpuComputeP95Ms: nonNegative(input.gpuComputeP95Ms),
    gpuRenderMs: nonNegative(input.gpuRenderMs),
    gpuRenderP95Ms: nonNegative(input.gpuRenderP95Ms),
    substeps: nonNegative(input.substeps),
    dispatches: nonNegative(input.dispatches),
    overloadFrames: nonNegative(input.overloadFrames),
    droppedSimulationSeconds: nonNegative(input.droppedSimulationSeconds),
    simulatedSeconds: nonNegative(input.simulatedSeconds),
    pressureIterations: nonNegative(input.pressureIterations),
    effectivePressureIterations: nonNegative(input.effectivePressureIterations),
    raySteps: nonNegative(input.raySteps),
    effectiveRaySteps: nonNegative(input.effectiveRaySteps),
    renderScale: nonNegative(input.renderScale),
    effectiveRenderScale: nonNegative(input.effectiveRenderScale),
  };
}

function clampSampleLimit(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_PERFORMANCE_SESSION_MAX_SAMPLES;
  return Math.max(2, Math.min(3_600, Math.round(value ?? 0)));
}

function marker(
  session: PerformanceSessionDraft,
  nowMs: number,
  kind: PerformanceSessionMarkerKind,
  label: string,
  sampleIndex: number,
): PerformanceSessionMarker {
  return {
    capturedAt: new Date(nowMs).toISOString(),
    elapsedMs: Math.max(0, nowMs - session.startedAtMs),
    kind,
    label: label.trim().slice(0, 120),
    sampleIndex,
  };
}

function appendMarkers(
  current: readonly PerformanceSessionMarker[],
  additions: readonly PerformanceSessionMarker[],
): readonly PerformanceSessionMarker[] {
  if (additions.length === 0) return current;
  return [...current, ...additions].slice(-MAX_PERFORMANCE_SESSION_MARKERS);
}

function formatBudget(sample: PerformanceSessionSampleInput): string {
  if (sample.backend === 'planar2d') {
    return `Budget 2D · ${sample.dispatches.toFixed(0)} dispatches`;
  }
  return `Budget 3D · ray ${sample.effectiveRaySteps.toFixed(0)}`
    + ` · pression ${sample.effectivePressureIterations.toFixed(0)}`
    + ` · scale ${sample.effectiveRenderScale.toFixed(3)}`;
}

function budgetChanged(
  previous: PerformanceSessionSample,
  next: PerformanceSessionSampleInput,
): boolean {
  if (previous.backend !== next.backend) return false;
  if (next.backend === 'planar2d') return previous.dispatches !== next.dispatches;
  return previous.effectiveRaySteps !== next.effectiveRaySteps
    || previous.effectivePressureIterations !== next.effectivePressureIterations
    || Math.abs(previous.effectiveRenderScale - next.effectiveRenderScale) >= 1 / 64;
}

export function createPerformanceSession(options: {
  nowMs?: number;
  maxSamples?: number;
} = {}): PerformanceSessionDraft {
  const nowMs = finite(options.nowMs ?? Date.now(), Date.now());
  return {
    method: PERFORMANCE_SESSION_METHOD,
    schemaVersion: PERFORMANCE_SESSION_SCHEMA_VERSION,
    startedAt: new Date(nowMs).toISOString(),
    startedAtMs: nowMs,
    maxSamples: clampSampleLimit(options.maxSamples),
    totalSampleCount: 0,
    droppedSampleCount: 0,
    samples: [],
    markers: [],
    counterDeltas: { overloadFrames: 0, droppedSimulationSeconds: 0 },
  };
}

export function appendPerformanceSessionSample(
  session: PerformanceSessionDraft,
  input: PerformanceSessionSampleInput,
  nowMs = Date.now(),
): PerformanceSessionDraft {
  const safeNowMs = Math.max(session.startedAtMs, finite(nowMs, session.startedAtMs));
  const sanitized = sanitizeSample(input);
  const previous = session.samples.at(-1);
  const index = session.totalSampleCount;
  const nextSample: PerformanceSessionSample = {
    ...sanitized,
    index,
    capturedAt: new Date(safeNowMs).toISOString(),
    elapsedMs: safeNowMs - session.startedAtMs,
  };
  const automaticMarkers: PerformanceSessionMarker[] = [];

  if (previous) {
    if (previous.backend !== sanitized.backend) {
      automaticMarkers.push(marker(
        session,
        safeNowMs,
        'backend',
        `${previous.backend} → ${sanitized.backend}`,
        index,
      ));
    }
    if (previous.quality !== sanitized.quality) {
      automaticMarkers.push(marker(
        session,
        safeNowMs,
        'quality',
        `${previous.quality ?? 'aucun profil'} → ${sanitized.quality ?? 'aucun profil'}`,
        index,
      ));
    }
    if (previous.phase !== sanitized.phase) {
      automaticMarkers.push(marker(
        session,
        safeNowMs,
        'phase',
        `${previous.phase ?? 'inconnue'} → ${sanitized.phase ?? 'inconnue'}`,
        index,
      ));
    }
    if (budgetChanged(previous, sanitized)) {
      automaticMarkers.push(marker(session, safeNowMs, 'budget', formatBudget(sanitized), index));
    }
  }

  const samples = [...session.samples, nextSample];
  const overflow = Math.max(0, samples.length - session.maxSamples);
  const sameBackend = previous?.backend === sanitized.backend;
  return {
    ...session,
    totalSampleCount: session.totalSampleCount + 1,
    droppedSampleCount: session.droppedSampleCount + overflow,
    samples: overflow > 0 ? samples.slice(overflow) : samples,
    markers: appendMarkers(session.markers, automaticMarkers),
    counterDeltas: {
      overloadFrames: session.counterDeltas.overloadFrames + (
        sameBackend ? Math.max(0, sanitized.overloadFrames - previous.overloadFrames) : 0
      ),
      droppedSimulationSeconds: session.counterDeltas.droppedSimulationSeconds + (
        sameBackend
          ? Math.max(0, sanitized.droppedSimulationSeconds - previous.droppedSimulationSeconds)
          : 0
      ),
    },
  };
}

export function addPerformanceSessionMarker(
  session: PerformanceSessionDraft,
  label?: string,
  nowMs = Date.now(),
): PerformanceSessionDraft {
  const safeNowMs = Math.max(session.startedAtMs, finite(nowMs, session.startedAtMs));
  const manualCount = session.markers.filter(({ kind }) => kind === 'manual').length + 1;
  const nextMarker = marker(
    session,
    safeNowMs,
    'manual',
    label?.trim() || `Repère ${manualCount}`,
    Math.max(0, session.totalSampleCount - 1),
  );
  return { ...session, markers: appendMarkers(session.markers, [nextMarker]) };
}

function percentile(sorted: readonly number[], ratio: number): number {
  if (sorted.length === 0) return 0;
  const position = (sorted.length - 1) * ratio;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  const weight = position - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

function summarize(values: readonly number[]): PerformanceMetricSummary {
  const sorted = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  const sum = sorted.reduce((total, value) => total + value, 0);
  return {
    sampleCount: sorted.length,
    min: sorted[0] ?? 0,
    p05: percentile(sorted, 0.05),
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    max: sorted.at(-1) ?? 0,
    mean: sorted.length > 0 ? sum / sorted.length : 0,
  };
}

export function finishPerformanceSession(
  session: PerformanceSessionDraft,
  nowMs = Date.now(),
  runtimeContext: PerformanceSessionRuntimeContext = {},
): PerformanceSessionReport {
  const safeNowMs = Math.max(session.startedAtMs, finite(nowMs, session.startedAtMs));
  const samples = session.samples;
  const runtimeEvents = (runtimeContext.runtimeEvents ?? [])
    .filter(({ capturedAtMs }) => capturedAtMs >= session.startedAtMs && capturedAtMs <= safeNowMs)
    .slice(-MAX_RUNTIME_EVENTS);
  const timingSamples = (runtimeContext.timingSamples ?? [])
    .filter(({ capturedAtMs }) => capturedAtMs >= session.startedAtMs && capturedAtMs <= safeNowMs)
    .slice(-MAX_RUNTIME_TIMING_SAMPLES);
  const backends = [...new Set(samples.map(({ backend }) => backend))];
  const qualities = [...new Set(samples.flatMap(({ quality }) => quality ? [quality] : []))];
  const warnings: string[] = [];
  if (samples.length === 0) warnings.push('Aucune fenêtre métrique capturée.');
  if (session.droppedSampleCount > 0) {
    warnings.push(`${session.droppedSampleCount} ancienne(s) fenêtre(s) retirée(s) du buffer borné.`);
  }
  if (backends.length > 1) warnings.push('La session couvre plusieurs backends.');
  if (qualities.length > 1) warnings.push('La session couvre plusieurs profils qualité.');
  if (timingSamples.length === 0) {
    warnings.push('Aucun scope CPU capturé (boucle de rendu inactive ou onglet suspendu).');
  }
  if (samples.length > 0 && samples.every(({ gpuTimingStatus }) => gpuTimingStatus !== 'active')) {
    warnings.push('Aucun timestamp GPU actif dans les fenêtres retenues.');
  }
  const frameIntervals = runtimeContext.frameIntervals ?? null;
  if (!frameIntervals) {
    warnings.push('Aucun intervalle rAF exact : la gate de fluidité ne peut pas être certifiée.');
  } else if (!frameIntervals.exactGateEligible) {
    warnings.push(`Intervalles rAF incomplets (${frameIntervals.completeness}) : pas une gate exacte.`);
  }

  return {
    method: PERFORMANCE_SESSION_METHOD,
    schemaVersion: PERFORMANCE_SESSION_SCHEMA_VERSION,
    generatedAt: new Date(safeNowMs).toISOString(),
    startedAt: session.startedAt,
    endedAt: new Date(safeNowMs).toISOString(),
    durationMs: safeNowMs - session.startedAtMs,
    totalSampleCount: session.totalSampleCount,
    retainedSampleCount: samples.length,
    droppedSampleCount: session.droppedSampleCount,
    frameBudgetMs: PERFORMANCE_FRAME_BUDGET_MS,
    backends,
    qualities,
    context: sanitizeContext(runtimeContext.context),
    statistics: {
      fps: summarize(samples.map(({ fps }) => fps)),
      frameCpuMs: summarize(samples.map(({ frameCpuMs }) => frameCpuMs)),
      frameCpuP95Ms: summarize(samples.map(({ frameCpuP95Ms }) => frameCpuP95Ms)),
      simulationCpuP95Ms: summarize(samples.map(({ simulationCpuP95Ms }) => simulationCpuP95Ms)),
      renderCpuP95Ms: summarize(samples.map(({ renderCpuP95Ms }) => renderCpuP95Ms)),
      gpuComputeP95Ms: summarize(samples.map(({ gpuComputeP95Ms }) => gpuComputeP95Ms)),
      gpuRenderP95Ms: summarize(samples.map(({ gpuRenderP95Ms }) => gpuRenderP95Ms)),
    },
    incidents: {
      fpsUnder45Samples: samples.filter(({ fps }) => fps > 0 && fps < 45).length,
      frameCpuOverBudgetSamples: samples.filter(({ frameCpuMs }) => frameCpuMs > PERFORMANCE_FRAME_BUDGET_MS).length,
      gpuComputeOverBudgetSamples: samples.filter(({ gpuComputeP95Ms }) => gpuComputeP95Ms > PERFORMANCE_FRAME_BUDGET_MS).length,
      gpuRenderOverBudgetSamples: samples.filter(({ gpuRenderP95Ms }) => gpuRenderP95Ms > PERFORMANCE_FRAME_BUDGET_MS).length,
      gpuTimingUnavailableSamples: samples.filter(({ gpuTimingStatus }) => gpuTimingStatus !== 'active').length,
      overloadFramesDelta: session.counterDeltas.overloadFrames,
      droppedSimulationSecondsDelta: session.counterDeltas.droppedSimulationSeconds,
    },
    markers: session.markers,
    runtimeEvents,
    timingSamples,
    timingSummaries: summarizeRuntimeTimings(timingSamples),
    samples,
    warnings,
    frameIntervals,
  };
}
