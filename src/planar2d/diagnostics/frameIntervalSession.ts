import type { BackendMode } from '../types';

export const EXACT_RAF_INTERVALS_METHOD = 'exact-raf-intervals-v1' as const;
export const SAMPLED_HUD_WINDOWS_METHOD = 'sampled-hud-windows-v2' as const;
export const FRAME_INTERVAL_CLOCK = 'performance-now-raf-callback-v1' as const;
export const FRAME_INTERVAL_PRESENTATION_CLAIM =
  'raf-callback-interval-not-display-present' as const;
export const DEFAULT_FRAME_INTERVAL_CAPACITY = 18_000;
export const MAX_FRAME_INTERVAL_CAPACITY = 36_000;
export const FRAME_INTERVAL_BUDGET_MS = 1000 / 60;

export type FrameIntervalCompleteness =
  | 'complete'
  | 'overflow'
  | 'hidden-gap'
  | 'backend-switch'
  | 'incomplete';

export type FrameIntervalGapReason =
  | 'hidden'
  | 'resume'
  | 'backend-switch'
  | 'overflow'
  | 'session-stop'
  | 'first-sample-skipped';

export interface FrameIntervalRecordInput {
  intervalMs: number;
  frameCpuMs?: number;
  simulationCpuMs?: number;
  renderCpuMs?: number;
  backend: BackendMode;
  paused?: boolean;
}

export interface FrameIntervalPhaseMarker {
  name: string;
  atMs: number;
  sampleIndex: number;
}

export interface FrameIntervalGapMarker {
  reason: FrameIntervalGapReason;
  atMs: number;
  sampleIndex: number;
}

export interface FrameIntervalMetricSummary {
  sampleCount: number;
  min: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  mean: number;
  overBudgetRatio: number;
}

export interface FrameIntervalSessionSnapshot {
  method: typeof EXACT_RAF_INTERVALS_METHOD;
  clock: typeof FRAME_INTERVAL_CLOCK;
  presentationClaim: typeof FRAME_INTERVAL_PRESENTATION_CLAIM;
  startedAt: string;
  startedAtMs: number;
  endedAt: string | null;
  endedAtMs: number | null;
  durationMs: number;
  capacity: number;
  recordedCount: number;
  overflowCount: number;
  skippedFirstAfterResumeCount: number;
  completeness: FrameIntervalCompleteness;
  exactGateEligible: boolean;
  backends: BackendMode[];
  phases: readonly FrameIntervalPhaseMarker[];
  gaps: readonly FrameIntervalGapMarker[];
  statistics: {
    intervalMs: FrameIntervalMetricSummary;
    frameCpuMs: FrameIntervalMetricSummary;
    simulationCpuMs: FrameIntervalMetricSummary;
    renderCpuMs: FrameIntervalMetricSummary;
  };
  intervalsMs: readonly number[];
  frameCpuMs: readonly number[];
  simulationCpuMs: readonly number[];
  renderCpuMs: readonly number[];
}

interface FrameIntervalSessionState {
  startedAtMs: number;
  endedAtMs: number | null;
  capacity: number;
  recordedCount: number;
  overflowCount: number;
  skippedFirstAfterResumeCount: number;
  skipNext: boolean;
  recording: boolean;
  hiddenGap: boolean;
  backendSwitch: boolean;
  backends: Set<BackendMode>;
  phases: FrameIntervalPhaseMarker[];
  gaps: FrameIntervalGapMarker[];
  intervalMs: Float64Array;
  frameCpuMs: Float64Array;
  simulationCpuMs: Float64Array;
  renderCpuMs: Float64Array;
}

const MAX_MARKERS = 64;

let session: FrameIntervalSessionState | null = null;

function nowMs(explicit?: number): number {
  if (Number.isFinite(explicit)) return Math.max(0, explicit as number);
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function clampCapacity(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_FRAME_INTERVAL_CAPACITY;
  return Math.max(32, Math.min(MAX_FRAME_INTERVAL_CAPACITY, Math.round(value as number)));
}

function finiteNonNegative(value: number | undefined): number {
  return Number.isFinite(value) && (value as number) >= 0 ? (value as number) : 0;
}

function pushMarker<T>(list: T[], marker: T): void {
  list.push(marker);
  if (list.length > MAX_MARKERS) list.shift();
}

function percentile(sorted: readonly number[], ratio: number): number {
  if (sorted.length === 0) return 0;
  const position = (sorted.length - 1) * Math.max(0, Math.min(1, ratio));
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower] ?? 0;
  const weight = position - lower;
  return (sorted[lower] ?? 0) * (1 - weight) + (sorted[upper] ?? 0) * weight;
}

function copyPrefix(buffer: Float64Array, count: number): number[] {
  const length = Math.max(0, Math.min(buffer.length, count));
  const values: number[] = [];
  for (let index = 0; index < length; index += 1) {
    const value = buffer[index];
    if (Number.isFinite(value) && value >= 0) values.push(value);
  }
  return values;
}

export function summarizeFrameIntervalValues(
  values: readonly number[],
  budgetMs = FRAME_INTERVAL_BUDGET_MS,
): FrameIntervalMetricSummary {
  const finite = values.filter((value) => Number.isFinite(value) && value >= 0);
  const sorted = finite.slice().sort((left, right) => left - right);
  const sum = sorted.reduce((total, value) => total + value, 0);
  const overBudget = sorted.filter((value) => value > budgetMs).length;
  return {
    sampleCount: sorted.length,
    min: sorted[0] ?? 0,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted.at(-1) ?? 0,
    mean: sorted.length > 0 ? sum / sorted.length : 0,
    overBudgetRatio: sorted.length > 0 ? overBudget / sorted.length : 0,
  };
}

function completenessOf(state: FrameIntervalSessionState, ended: boolean): FrameIntervalCompleteness {
  if (state.overflowCount > 0) return 'overflow';
  if (state.hiddenGap) return 'hidden-gap';
  if (state.backendSwitch || state.backends.size > 1) return 'backend-switch';
  if (!ended || state.recordedCount === 0) return 'incomplete';
  return 'complete';
}

function snapshotOf(
  state: FrameIntervalSessionState,
  endedAtMs: number | null,
  ended: boolean,
): FrameIntervalSessionSnapshot {
  const intervalsMs = copyPrefix(state.intervalMs, state.recordedCount);
  const frameCpuMs = copyPrefix(state.frameCpuMs, state.recordedCount);
  const simulationCpuMs = copyPrefix(state.simulationCpuMs, state.recordedCount);
  const renderCpuMs = copyPrefix(state.renderCpuMs, state.recordedCount);
  const completeness = completenessOf(state, ended);
  const safeEndedAtMs = endedAtMs ?? nowMs();
  return {
    method: EXACT_RAF_INTERVALS_METHOD,
    clock: FRAME_INTERVAL_CLOCK,
    presentationClaim: FRAME_INTERVAL_PRESENTATION_CLAIM,
    startedAt: new Date(state.startedAtMs).toISOString(),
    startedAtMs: state.startedAtMs,
    endedAt: ended ? new Date(safeEndedAtMs).toISOString() : null,
    endedAtMs: ended ? safeEndedAtMs : null,
    durationMs: Math.max(0, (ended ? safeEndedAtMs : nowMs()) - state.startedAtMs),
    capacity: state.capacity,
    recordedCount: state.recordedCount,
    overflowCount: state.overflowCount,
    skippedFirstAfterResumeCount: state.skippedFirstAfterResumeCount,
    completeness,
    exactGateEligible: completeness === 'complete',
    backends: [...state.backends],
    phases: [...state.phases],
    gaps: [...state.gaps],
    statistics: {
      intervalMs: summarizeFrameIntervalValues(intervalsMs),
      frameCpuMs: summarizeFrameIntervalValues(frameCpuMs),
      simulationCpuMs: summarizeFrameIntervalValues(simulationCpuMs),
      renderCpuMs: summarizeFrameIntervalValues(renderCpuMs),
    },
    intervalsMs,
    frameCpuMs,
    simulationCpuMs,
    renderCpuMs,
  };
}

export function isFrameIntervalSessionActive(): boolean {
  return session !== null;
}

export function isFrameIntervalSessionRecording(): boolean {
  return session !== null && session.recording;
}

export function beginFrameIntervalSession(options: {
  nowMs?: number;
  capacity?: number;
  phase?: string;
  skipFirst?: boolean;
} = {}): void {
  const startedAtMs = nowMs(options.nowMs);
  const capacity = clampCapacity(options.capacity);
  session = {
    startedAtMs,
    endedAtMs: null,
    capacity,
    recordedCount: 0,
    overflowCount: 0,
    skippedFirstAfterResumeCount: 0,
    skipNext: options.skipFirst !== false,
    recording: true,
    hiddenGap: false,
    backendSwitch: false,
    backends: new Set(),
    phases: [],
    gaps: [],
    intervalMs: new Float64Array(capacity),
    frameCpuMs: new Float64Array(capacity),
    simulationCpuMs: new Float64Array(capacity),
    renderCpuMs: new Float64Array(capacity),
  };
  const phase = options.phase?.trim().slice(0, 80) || 'measure';
  session.phases.push({ name: phase, atMs: startedAtMs, sampleIndex: 0 });
}

export function setFrameIntervalPhase(name: string, explicitNowMs?: number): void {
  if (!session || !session.recording) return;
  const trimmed = name.trim().slice(0, 80);
  if (!trimmed) return;
  const previous = session.phases.at(-1);
  if (previous?.name === trimmed) return;
  pushMarker(session.phases, {
    name: trimmed,
    atMs: nowMs(explicitNowMs),
    sampleIndex: session.recordedCount,
  });
}

export function noteFrameIntervalGap(
  reason: FrameIntervalGapReason,
  explicitNowMs?: number,
): void {
  if (!session) return;
  pushMarker(session.gaps, {
    reason,
    atMs: nowMs(explicitNowMs),
    sampleIndex: session.recordedCount,
  });
  session.skipNext = true;
  if (reason === 'hidden') {
    session.hiddenGap = true;
    session.recording = false;
  }
  if (reason === 'backend-switch') {
    session.backendSwitch = true;
    session.recording = false;
  }
  if (reason === 'overflow') session.recording = false;
}

export function resumeFrameIntervalRecording(explicitNowMs?: number): void {
  if (!session || session.overflowCount > 0) return;
  if (session.recording) {
    session.skipNext = true;
    return;
  }
  session.recording = true;
  session.skipNext = true;
  pushMarker(session.gaps, {
    reason: 'resume',
    atMs: nowMs(explicitNowMs),
    sampleIndex: session.recordedCount,
  });
}

export function recordRenderedFrameInterval(input: FrameIntervalRecordInput): boolean {
  if (!session || !session.recording) return false;
  const intervalMs = input.intervalMs;
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) return false;
  if (session.skipNext) {
    session.skipNext = false;
    session.skippedFirstAfterResumeCount += 1;
    pushMarker(session.gaps, {
      reason: 'first-sample-skipped',
      atMs: nowMs(),
      sampleIndex: session.recordedCount,
    });
    return false;
  }
  if (session.backends.size > 0 && !session.backends.has(input.backend)) {
    noteFrameIntervalGap('backend-switch');
    return false;
  }
  session.backends.add(input.backend);
  if (session.recordedCount >= session.capacity) {
    session.overflowCount += 1;
    noteFrameIntervalGap('overflow');
    return false;
  }
  const index = session.recordedCount;
  session.intervalMs[index] = intervalMs;
  session.frameCpuMs[index] = finiteNonNegative(input.frameCpuMs);
  session.simulationCpuMs[index] = finiteNonNegative(input.simulationCpuMs);
  session.renderCpuMs[index] = finiteNonNegative(input.renderCpuMs);
  session.recordedCount += 1;
  return true;
}

export function snapshotFrameIntervalSession(explicitNowMs?: number): FrameIntervalSessionSnapshot | null {
  if (!session) return null;
  return snapshotOf(session, explicitNowMs ?? session.endedAtMs, session.endedAtMs !== null);
}

export function endFrameIntervalSession(explicitNowMs?: number): FrameIntervalSessionSnapshot | null {
  if (!session) return null;
  const endedAtMs = nowMs(explicitNowMs);
  session.endedAtMs = endedAtMs;
  session.recording = false;
  pushMarker(session.gaps, {
    reason: 'session-stop',
    atMs: endedAtMs,
    sampleIndex: session.recordedCount,
  });
  const snapshot = snapshotOf(session, endedAtMs, true);
  session = null;
  return snapshot;
}

export function resetFrameIntervalSessionForTests(): void {
  session = null;
}

export function evaluateExactFrameIntervalGate(
  snapshot: FrameIntervalSessionSnapshot | null | undefined,
  options: {
    minRecordedCount?: number;
    maxP95Ms?: number | null;
  } = {},
): { eligible: boolean; issues: string[] } {
  const issues: string[] = [];
  if (!snapshot || snapshot.method !== EXACT_RAF_INTERVALS_METHOD) {
    return { eligible: false, issues: ['exact-frame-intervals-missing'] };
  }
  if (snapshot.completeness !== 'complete' || !snapshot.exactGateEligible) {
    issues.push(`exact-frame-intervals-${snapshot.completeness}`);
  }
  const minimum = Math.max(1, Math.round(options.minRecordedCount ?? 1));
  if (snapshot.recordedCount < minimum) issues.push('exact-frame-intervals-too-few');
  if (
    Number.isFinite(options.maxP95Ms)
    && snapshot.statistics.intervalMs.p95 > (options.maxP95Ms as number)
  ) {
    issues.push('frame-interval-p95-over-budget');
  }
  return { eligible: issues.length === 0, issues: [...new Set(issues)] };
}
