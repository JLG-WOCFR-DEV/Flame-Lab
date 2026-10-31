export const MAX_RUNTIME_EVENTS = 200;
export const MAX_RUNTIME_TIMING_SAMPLES = 2_400;

export type RuntimeEventKind =
  | 'operation-start'
  | 'operation-success'
  | 'operation-error'
  | 'backend'
  | 'quality'
  | 'control'
  | 'status'
  | 'device'
  | 'diagnostic'
  | 'session';

export interface RuntimeEvent {
  id: number;
  capturedAt: string;
  capturedAtMs: number;
  kind: RuntimeEventKind;
  scope: string;
  message: string;
  detail: Readonly<Record<string, string | number | boolean | null>>;
}

export interface RuntimeTimingSample {
  capturedAt: string;
  capturedAtMs: number;
  scope: string;
  durationMs: number;
}

export interface RuntimeTimingSummary {
  scope: string;
  sampleCount: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  meanMs: number;
}

interface RuntimeEventInput {
  kind: RuntimeEventKind;
  scope: string;
  message: string;
  detail?: Record<string, unknown>;
}

let nextEventId = 1;
let timingSequence = 1;
let profilingEnabled = false;
let runtimeEvents: RuntimeEvent[] = [];
let timingSamples: RuntimeTimingSample[] = [];
let timingWriteIndex = 0;
let timingSampleCount = 0;

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function sanitizeDetail(
  detail: Record<string, unknown> | undefined,
): Readonly<Record<string, string | number | boolean | null>> {
  if (!detail) return {};
  const sanitized: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(detail).slice(0, 12)) {
    const safeKey = key.slice(0, 60);
    if (value === null || typeof value === 'boolean') sanitized[safeKey] = value;
    if (typeof value === 'number') {
      sanitized[safeKey] = Number.isFinite(value) ? value : null;
    }
    if (typeof value === 'string') sanitized[safeKey] = value.slice(0, 160);
  }
  return sanitized;
}

function percentile(sorted: readonly number[], ratio: number): number {
  if (sorted.length === 0) return 0;
  const position = (sorted.length - 1) * ratio;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower] ?? 0;
  const weight = position - lower;
  return (sorted[lower] ?? 0) * (1 - weight) + (sorted[upper] ?? 0) * weight;
}

/**
 * Records sparse CPU-side lifecycle facts. The store is module-owned, bounded,
 * and deliberately independent from React state and all GPU resources.
 */
export function recordRuntimeEvent(
  input: RuntimeEventInput,
  capturedAtMs = Date.now(),
): RuntimeEvent | null {
  const safeTime = Math.max(0, finite(capturedAtMs, Date.now()));
  const scope = input.scope.trim().slice(0, 80) || 'runtime';
  const message = input.message.trim().slice(0, 240) || input.kind;
  const previous = runtimeEvents.at(-1);
  if (
    previous
    && previous.kind === input.kind
    && previous.scope === scope
    && previous.message === message
    && safeTime - previous.capturedAtMs < 250
  ) return null;

  const event: RuntimeEvent = {
    id: nextEventId,
    capturedAt: new Date(safeTime).toISOString(),
    capturedAtMs: safeTime,
    kind: input.kind,
    scope,
    message,
    detail: sanitizeDetail(input.detail),
  };
  nextEventId += 1;
  runtimeEvents = [...runtimeEvents, event].slice(-MAX_RUNTIME_EVENTS);
  return event;
}

export function getRuntimeEvents(options: {
  sinceMs?: number;
  limit?: number;
} = {}): readonly RuntimeEvent[] {
  const sinceMs = finite(options.sinceMs ?? 0);
  const limit = Math.max(1, Math.min(MAX_RUNTIME_EVENTS, Math.round(options.limit ?? MAX_RUNTIME_EVENTS)));
  return runtimeEvents.filter(({ capturedAtMs }) => capturedAtMs >= sinceMs).slice(-limit);
}

export function beginRuntimeProfiling(): void {
  profilingEnabled = true;
  timingSamples = [];
  timingWriteIndex = 0;
  timingSampleCount = 0;
}

export function endRuntimeProfiling(): void {
  profilingEnabled = false;
}

export function isRuntimeProfilingEnabled(): boolean {
  return profilingEnabled;
}

/**
 * Adds a User Timing entry only during an explicit profiling session. Marks
 * and measures are cleared immediately, while a bounded plain-data sample is
 * retained for the report.
 */
export function measureRuntimeScope<Result>(scope: string, operation: () => Result): Result {
  if (!profilingEnabled || typeof performance === 'undefined') return operation();

  const safeScope = scope.trim().slice(0, 80) || 'runtime';
  const sequence = timingSequence;
  timingSequence += 1;
  const startMark = `flame-lab:${safeScope}:start:${sequence}`;
  const endMark = `flame-lab:${safeScope}:end:${sequence}`;
  const measureName = `flame-lab:${safeScope}`;
  performance.mark(startMark);
  try {
    return operation();
  } finally {
    performance.mark(endMark);
    const measurement = performance.measure(measureName, startMark, endMark);
    const capturedAtMs = Date.now();
    const sample: RuntimeTimingSample = {
      capturedAt: new Date(capturedAtMs).toISOString(),
      capturedAtMs,
      scope: safeScope,
      durationMs: Math.max(0, finite(measurement.duration)),
    };
    if (timingSampleCount < MAX_RUNTIME_TIMING_SAMPLES) {
      timingSamples.push(sample);
      timingSampleCount += 1;
      timingWriteIndex = timingSampleCount % MAX_RUNTIME_TIMING_SAMPLES;
    } else {
      timingSamples[timingWriteIndex] = sample;
      timingWriteIndex = (timingWriteIndex + 1) % MAX_RUNTIME_TIMING_SAMPLES;
    }
    performance.clearMarks(startMark);
    performance.clearMarks(endMark);
    performance.clearMeasures(measureName);
  }
}

export function getRuntimeTimingSamples(options: {
  sinceMs?: number;
  limit?: number;
} = {}): readonly RuntimeTimingSample[] {
  const sinceMs = finite(options.sinceMs ?? 0);
  const limit = Math.max(
    1,
    Math.min(MAX_RUNTIME_TIMING_SAMPLES, Math.round(options.limit ?? MAX_RUNTIME_TIMING_SAMPLES)),
  );
  const ordered = timingSampleCount < MAX_RUNTIME_TIMING_SAMPLES
    ? timingSamples
    : [...timingSamples.slice(timingWriteIndex), ...timingSamples.slice(0, timingWriteIndex)];
  return ordered.filter(({ capturedAtMs }) => capturedAtMs >= sinceMs).slice(-limit);
}

export function summarizeRuntimeTimings(
  samples: readonly RuntimeTimingSample[],
): readonly RuntimeTimingSummary[] {
  const groups = new Map<string, number[]>();
  for (const sample of samples) {
    if (!Number.isFinite(sample.durationMs) || sample.durationMs < 0) continue;
    const group = groups.get(sample.scope) ?? [];
    group.push(sample.durationMs);
    groups.set(sample.scope, group);
  }
  return [...groups.entries()].map(([scope, values]) => {
    const sorted = values.toSorted((a, b) => a - b);
    const sum = sorted.reduce((total, value) => total + value, 0);
    return {
      scope,
      sampleCount: sorted.length,
      minMs: sorted[0] ?? 0,
      p50Ms: percentile(sorted, 0.5),
      p95Ms: percentile(sorted, 0.95),
      maxMs: sorted.at(-1) ?? 0,
      meanMs: sorted.length > 0 ? sum / sorted.length : 0,
    };
  }).sort((a, b) => b.p95Ms - a.p95Ms || a.scope.localeCompare(b.scope));
}

/** Test-only reset for deterministic CPU checks. */
export function resetRuntimeProfilerForTests(): void {
  profilingEnabled = false;
  runtimeEvents = [];
  timingSamples = [];
  timingWriteIndex = 0;
  timingSampleCount = 0;
  nextEventId = 1;
  timingSequence = 1;
}
