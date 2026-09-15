import { VOLUME_QUALITY_VALUES } from '../types.ts';
import {
  DEFAULT_PERFORMANCE_SESSION_MAX_SAMPLES,
  MAX_PERFORMANCE_SESSION_MARKERS,
  PERFORMANCE_SESSION_METHOD,
  PERFORMANCE_SESSION_SCHEMA_VERSION,
  type PerformanceMetricSummary,
  type PerformanceSessionContext,
  type PerformanceSessionMarker,
  type PerformanceSessionReport,
  type PerformanceSessionSample,
} from './performanceSession.ts';
import {
  MAX_RUNTIME_EVENTS,
  MAX_RUNTIME_TIMING_SAMPLES,
  type RuntimeEvent,
  type RuntimeEventKind,
  type RuntimeTimingSample,
  type RuntimeTimingSummary,
} from './runtimeProfiler.ts';

export const MAX_PERFORMANCE_SESSION_IMPORT_BYTES = 8 * 1024 * 1024;

export type PerformanceComparisonStatus = 'comparable' | 'incomplete-context' | 'incompatible';
export type PerformanceComparisonVerdict = 'improvement' | 'stable' | 'regression' | 'unavailable';

export interface PerformanceComparisonMetric {
  id: string;
  label: string;
  unit: 'fps' | 'ms' | 's';
  direction: 'higher' | 'lower';
  baseline: number;
  candidate: number;
  delta: number;
  deltaPercent: number | null;
  improvementPercent: number | null;
  available: boolean;
}

export interface PerformanceSessionComparison {
  status: PerformanceComparisonStatus;
  verdict: PerformanceComparisonVerdict;
  issues: string[];
  warnings: string[];
  metrics: PerformanceComparisonMetric[];
}

export interface PerformanceSessionComparisonOptions {
  allowApplicationVersionDifference?: boolean;
}

interface MetricDefinition {
  id: string;
  label: string;
  unit: PerformanceComparisonMetric['unit'];
  direction: PerformanceComparisonMetric['direction'];
  read(report: PerformanceSessionReport): { value: number; sampleCount: number };
}

const METRICS: readonly MetricDefinition[] = [
  {
    id: 'fps-p05',
    label: 'FPS p05',
    unit: 'fps',
    direction: 'higher',
    read: ({ statistics }) => ({ value: statistics.fps.p05, sampleCount: statistics.fps.sampleCount }),
  },
  {
    id: 'frame-cpu-p95',
    label: 'CPU frame p95',
    unit: 'ms',
    direction: 'lower',
    read: ({ statistics }) => ({
      value: statistics.frameCpuP95Ms.p95,
      sampleCount: statistics.frameCpuP95Ms.sampleCount,
    }),
  },
  {
    id: 'simulation-cpu-p95',
    label: 'CPU simulation p95',
    unit: 'ms',
    direction: 'lower',
    read: ({ statistics }) => ({
      value: statistics.simulationCpuP95Ms.p95,
      sampleCount: statistics.simulationCpuP95Ms.sampleCount,
    }),
  },
  {
    id: 'render-cpu-p95',
    label: 'CPU rendu p95',
    unit: 'ms',
    direction: 'lower',
    read: ({ statistics }) => ({
      value: statistics.renderCpuP95Ms.p95,
      sampleCount: statistics.renderCpuP95Ms.sampleCount,
    }),
  },
  {
    id: 'gpu-compute-p95',
    label: 'GPU compute p95',
    unit: 'ms',
    direction: 'lower',
    read: ({ statistics }) => ({
      value: statistics.gpuComputeP95Ms.p95,
      sampleCount: statistics.gpuComputeP95Ms.sampleCount,
    }),
  },
  {
    id: 'gpu-render-p95',
    label: 'GPU rendu p95',
    unit: 'ms',
    direction: 'lower',
    read: ({ statistics }) => ({
      value: statistics.gpuRenderP95Ms.p95,
      sampleCount: statistics.gpuRenderP95Ms.sampleCount,
    }),
  },
  {
    id: 'dropped-simulation',
    label: 'Temps simulé perdu',
    unit: 's',
    direction: 'lower',
    read: ({ incidents, retainedSampleCount }) => ({
      value: incidents.droppedSimulationSecondsDelta,
      sampleCount: retainedSampleCount,
    }),
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const BACKENDS = ['volume3d', 'planar2d'] as const;
const QUALITIES = ['safe', 'balanced', 'reference', 'high'] as const;
const QUALITY_ENUM = VOLUME_QUALITY_VALUES;
const GPU_TIMING_STATUSES = ['unavailable', 'warming', 'active', 'error'] as const;
const MARKER_KINDS = ['manual', 'backend', 'quality', 'phase', 'budget'] as const;
const RUNTIME_EVENT_KINDS = [
  'operation-start',
  'operation-success',
  'operation-error',
  'backend',
  'quality',
  'control',
  'status',
  'device',
  'diagnostic',
  'session',
] as const satisfies readonly RuntimeEventKind[];
const STATISTIC_KEYS = [
  'fps',
  'frameCpuMs',
  'frameCpuP95Ms',
  'simulationCpuP95Ms',
  'renderCpuP95Ms',
  'gpuComputeP95Ms',
  'gpuRenderP95Ms',
] as const;
const MAX_IMPORT_WARNINGS = 80;
const MAX_IMPORT_TIMING_SUMMARIES = MAX_RUNTIME_TIMING_SAMPLES;
const MAX_RUNTIME_DETAIL_ENTRIES = 12;

function invalid(path: string, reason = 'valeur invalide'): never {
  throw new Error(`Rapport de session corrompu (${path}) : ${reason}.`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (!isRecord(value)) invalid(path, 'objet attendu');
  return value;
}

function array(value: unknown, path: string, maximum: number): unknown[] {
  if (!Array.isArray(value)) invalid(path, 'tableau attendu');
  if (value.length > maximum) invalid(path, `${maximum} entrées maximum`);
  return value;
}

function optionalArray(value: unknown, path: string, maximum: number): unknown[] {
  return value === undefined ? [] : array(value, path, maximum);
}

function finiteNumber(value: unknown, path: string, minimum = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum) {
    invalid(path, `nombre fini supérieur ou égal à ${minimum} attendu`);
  }
  return value;
}

function nonNegativeInteger(value: unknown, path: string): number {
  const parsed = finiteNumber(value, path);
  if (!Number.isSafeInteger(parsed)) invalid(path, 'entier sûr attendu');
  return parsed;
}

function boundedString(
  value: unknown,
  path: string,
  maximum: number,
  options: { allowEmpty?: boolean } = {},
): string {
  if (typeof value !== 'string') invalid(path, 'chaîne attendue');
  if (value.length > maximum) invalid(path, `${maximum} caractères maximum`);
  if (options.allowEmpty === false && value.trim().length === 0) {
    invalid(path, 'chaîne non vide attendue');
  }
  return value;
}

function nullableString(value: unknown, path: string, maximum: number): string | null {
  if (value === null) return null;
  return boundedString(value, path, maximum);
}

function isoDate(value: unknown, path: string): string {
  const source = boundedString(value, path, 64, { allowEmpty: false });
  const timestamp = Date.parse(source);
  if (!Number.isFinite(timestamp)) invalid(path, 'date invalide');
  return new Date(timestamp).toISOString();
}

function enumValue<const Values extends readonly string[]>(
  value: unknown,
  path: string,
  values: Values,
): Values[number] {
  if (typeof value !== 'string' || !values.includes(value)) {
    invalid(path, `valeur attendue parmi ${values.join(', ')}`);
  }
  return value;
}

function cloneMetricSummary(value: unknown, path: string): PerformanceMetricSummary {
  const source = record(value, path);
  return {
    sampleCount: nonNegativeInteger(source.sampleCount, `${path}.sampleCount`),
    min: finiteNumber(source.min, `${path}.min`),
    p05: finiteNumber(source.p05, `${path}.p05`),
    p50: finiteNumber(source.p50, `${path}.p50`),
    p95: finiteNumber(source.p95, `${path}.p95`),
    max: finiteNumber(source.max, `${path}.max`),
    mean: finiteNumber(source.mean, `${path}.mean`),
  };
}

function cloneContext(value: unknown): PerformanceSessionContext | null {
  // Context was added without changing the v1 schema. Its absence is the
  // documented legacy path and deliberately keeps the comparison indicative.
  if (value === undefined || value === null) return null;
  const source = record(value, 'context');
  return {
    capturedAt: isoDate(source.capturedAt, 'context.capturedAt'),
    applicationVersion: boundedString(source.applicationVersion, 'context.applicationVersion', 40),
    userAgent: boundedString(source.userAgent, 'context.userAgent', 320),
    adapterKey: nullableString(source.adapterKey, 'context.adapterKey', 320),
    adapterLabel: nullableString(source.adapterLabel, 'context.adapterLabel', 200),
    backend: enumValue(source.backend, 'context.backend', BACKENDS),
    quality: source.quality === null
      ? null
      : enumValue(source.quality, 'context.quality', QUALITY_ENUM),
    gridKey: boundedString(source.gridKey, 'context.gridKey', 80),
    viewportKey: nullableString(source.viewportKey, 'context.viewportKey', 80),
    scenarioKey: nullableString(source.scenarioKey, 'context.scenarioKey', 120),
    scenarioLabel: boundedString(source.scenarioLabel, 'context.scenarioLabel', 160),
  };
}

function cloneMarker(value: unknown, index: number): PerformanceSessionMarker {
  const path = `markers[${index}]`;
  const source = record(value, path);
  return {
    capturedAt: isoDate(source.capturedAt, `${path}.capturedAt`),
    elapsedMs: finiteNumber(source.elapsedMs, `${path}.elapsedMs`),
    kind: enumValue(source.kind, `${path}.kind`, MARKER_KINDS),
    label: boundedString(source.label, `${path}.label`, 120),
    sampleIndex: nonNegativeInteger(source.sampleIndex, `${path}.sampleIndex`),
  };
}

function cloneRuntimeDetail(value: unknown, path: string): RuntimeEvent['detail'] {
  const source = record(value, path);
  const entries = Object.entries(source);
  if (entries.length > MAX_RUNTIME_DETAIL_ENTRIES) {
    invalid(path, `${MAX_RUNTIME_DETAIL_ENTRIES} propriétés maximum`);
  }
  return Object.fromEntries(entries.map(([key, detailValue], index) => {
    const safeKey = boundedString(key, `${path}.clé[${index}]`, 60, { allowEmpty: false });
    if (detailValue === null || typeof detailValue === 'boolean') return [safeKey, detailValue];
    if (typeof detailValue === 'number' && Number.isFinite(detailValue)) return [safeKey, detailValue];
    if (typeof detailValue === 'string' && detailValue.length <= 160) return [safeKey, detailValue];
    return invalid(`${path}.${safeKey}`, 'valeur primitive bornée attendue');
  }));
}

function cloneRuntimeEvent(value: unknown, index: number): RuntimeEvent {
  const path = `runtimeEvents[${index}]`;
  const source = record(value, path);
  return {
    id: nonNegativeInteger(source.id, `${path}.id`),
    capturedAt: isoDate(source.capturedAt, `${path}.capturedAt`),
    capturedAtMs: finiteNumber(source.capturedAtMs, `${path}.capturedAtMs`),
    kind: enumValue(source.kind, `${path}.kind`, RUNTIME_EVENT_KINDS),
    scope: boundedString(source.scope, `${path}.scope`, 80, { allowEmpty: false }),
    message: boundedString(source.message, `${path}.message`, 240, { allowEmpty: false }),
    detail: source.detail === undefined ? {} : cloneRuntimeDetail(source.detail, `${path}.detail`),
  };
}

function cloneTimingSample(value: unknown, index: number): RuntimeTimingSample {
  const path = `timingSamples[${index}]`;
  const source = record(value, path);
  return {
    capturedAt: isoDate(source.capturedAt, `${path}.capturedAt`),
    capturedAtMs: finiteNumber(source.capturedAtMs, `${path}.capturedAtMs`),
    scope: boundedString(source.scope, `${path}.scope`, 80, { allowEmpty: false }),
    durationMs: finiteNumber(source.durationMs, `${path}.durationMs`),
  };
}

function cloneTimingSummary(value: unknown, index: number): RuntimeTimingSummary {
  const path = `timingSummaries[${index}]`;
  const source = record(value, path);
  return {
    scope: boundedString(source.scope, `${path}.scope`, 80, { allowEmpty: false }),
    sampleCount: nonNegativeInteger(source.sampleCount, `${path}.sampleCount`),
    minMs: finiteNumber(source.minMs, `${path}.minMs`),
    p50Ms: finiteNumber(source.p50Ms, `${path}.p50Ms`),
    p95Ms: finiteNumber(source.p95Ms, `${path}.p95Ms`),
    maxMs: finiteNumber(source.maxMs, `${path}.maxMs`),
    meanMs: finiteNumber(source.meanMs, `${path}.meanMs`),
  };
}

function cloneSample(value: unknown, index: number): PerformanceSessionSample {
  const path = `samples[${index}]`;
  const source = record(value, path);
  const number = (key: string) => finiteNumber(source[key], `${path}.${key}`);
  const integer = (key: string) => nonNegativeInteger(source[key], `${path}.${key}`);
  return {
    backend: enumValue(source.backend, `${path}.backend`, BACKENDS),
    quality: source.quality === null
      ? null
      : enumValue(source.quality, `${path}.quality`, QUALITY_ENUM),
    phase: source.phase === null ? null : boundedString(source.phase, `${path}.phase`, 80),
    fps: number('fps'),
    frameCpuMs: number('frameCpuMs'),
    frameCpuP95Ms: number('frameCpuP95Ms'),
    simulationCpuMs: number('simulationCpuMs'),
    simulationCpuP95Ms: number('simulationCpuP95Ms'),
    renderCpuMs: number('renderCpuMs'),
    renderCpuP95Ms: number('renderCpuP95Ms'),
    gpuTimingStatus: enumValue(source.gpuTimingStatus, `${path}.gpuTimingStatus`, GPU_TIMING_STATUSES),
    gpuComputeMs: number('gpuComputeMs'),
    gpuComputeP95Ms: number('gpuComputeP95Ms'),
    gpuRenderMs: number('gpuRenderMs'),
    gpuRenderP95Ms: number('gpuRenderP95Ms'),
    substeps: integer('substeps'),
    dispatches: integer('dispatches'),
    overloadFrames: integer('overloadFrames'),
    droppedSimulationSeconds: number('droppedSimulationSeconds'),
    simulatedSeconds: number('simulatedSeconds'),
    pressureIterations: integer('pressureIterations'),
    effectivePressureIterations: integer('effectivePressureIterations'),
    raySteps: integer('raySteps'),
    effectiveRaySteps: integer('effectiveRaySteps'),
    renderScale: number('renderScale'),
    effectiveRenderScale: number('effectiveRenderScale'),
    index: integer('index'),
    capturedAt: isoDate(source.capturedAt, `${path}.capturedAt`),
    elapsedMs: number('elapsedMs'),
  };
}

function cloneStringArray(value: unknown, path: string, maximum: number, stringMaximum: number): string[] {
  return optionalArray(value, path, maximum).map((item, index) => (
    boundedString(item, `${path}[${index}]`, stringMaximum)
  ));
}

export function parsePerformanceSessionReport(value: unknown): PerformanceSessionReport {
  if (!isRecord(value)) throw new Error('Le fichier JSON ne contient pas un objet de rapport.');
  if (value.method !== PERFORMANCE_SESSION_METHOD) {
    const method = typeof value.method === 'string' ? value.method.slice(0, 80) : 'absente';
    throw new Error(`Méthode incompatible : ${method}.`);
  }
  if (value.schemaVersion !== PERFORMANCE_SESSION_SCHEMA_VERSION) {
    const version = typeof value.schemaVersion === 'number' || typeof value.schemaVersion === 'string'
      ? String(value.schemaVersion).slice(0, 32)
      : 'absente';
    throw new Error(
      Number.isFinite(value.schemaVersion) && Number(value.schemaVersion) > PERFORMANCE_SESSION_SCHEMA_VERSION
        ? `Version future de session non prise en charge : ${version}.`
        : `Version de session non prise en charge : ${version}.`,
    );
  }

  const backends = array(value.backends, 'backends', BACKENDS.length)
    .map((backend, index) => enumValue(backend, `backends[${index}]`, BACKENDS));
  const qualities = array(value.qualities, 'qualities', QUALITIES.length)
    .map((quality, index) => enumValue(quality, `qualities[${index}]`, QUALITIES));
  const statisticsSource = record(value.statistics, 'agrégats.statistics');
  const statistics = Object.fromEntries(STATISTIC_KEYS.map((key) => (
    [key, cloneMetricSummary(statisticsSource[key], `agrégats.statistics.${key}`)]
  ))) as unknown as PerformanceSessionReport['statistics'];
  const incidentSource = record(value.incidents, 'incidents');
  const incidents: PerformanceSessionReport['incidents'] = {
    fpsUnder45Samples: nonNegativeInteger(incidentSource.fpsUnder45Samples, 'incidents.fpsUnder45Samples'),
    frameCpuOverBudgetSamples: nonNegativeInteger(
      incidentSource.frameCpuOverBudgetSamples,
      'incidents.frameCpuOverBudgetSamples',
    ),
    gpuComputeOverBudgetSamples: nonNegativeInteger(
      incidentSource.gpuComputeOverBudgetSamples,
      'incidents.gpuComputeOverBudgetSamples',
    ),
    gpuRenderOverBudgetSamples: nonNegativeInteger(
      incidentSource.gpuRenderOverBudgetSamples,
      'incidents.gpuRenderOverBudgetSamples',
    ),
    gpuTimingUnavailableSamples: nonNegativeInteger(
      incidentSource.gpuTimingUnavailableSamples,
      'incidents.gpuTimingUnavailableSamples',
    ),
    overloadFramesDelta: nonNegativeInteger(
      incidentSource.overloadFramesDelta,
      'incidents.overloadFramesDelta',
    ),
    droppedSimulationSecondsDelta: finiteNumber(
      incidentSource.droppedSimulationSecondsDelta,
      'incidents.droppedSimulationSecondsDelta',
    ),
  };
  const totalSampleCount = nonNegativeInteger(value.totalSampleCount, 'totalSampleCount');
  const retainedSampleCount = nonNegativeInteger(value.retainedSampleCount, 'retainedSampleCount');
  if (retainedSampleCount > DEFAULT_PERFORMANCE_SESSION_MAX_SAMPLES) {
    invalid('retainedSampleCount', `${DEFAULT_PERFORMANCE_SESSION_MAX_SAMPLES} fenêtres maximum`);
  }
  if (totalSampleCount < retainedSampleCount) {
    invalid('totalSampleCount', 'doit être supérieur ou égal aux fenêtres retenues');
  }
  const rawSamples = optionalArray(
    value.samples,
    'samples',
    DEFAULT_PERFORMANCE_SESSION_MAX_SAMPLES,
  );
  const samples = rawSamples.map(cloneSample);
  if (value.samples !== undefined && samples.length !== retainedSampleCount) {
    invalid('samples', 'la longueur ne correspond pas à retainedSampleCount');
  }

  return {
    method: PERFORMANCE_SESSION_METHOD,
    schemaVersion: PERFORMANCE_SESSION_SCHEMA_VERSION,
    generatedAt: isoDate(value.generatedAt, 'generatedAt'),
    startedAt: isoDate(value.startedAt, 'startedAt'),
    endedAt: isoDate(value.endedAt, 'endedAt'),
    durationMs: finiteNumber(value.durationMs, 'durationMs'),
    totalSampleCount,
    retainedSampleCount,
    droppedSampleCount: nonNegativeInteger(value.droppedSampleCount, 'droppedSampleCount'),
    frameBudgetMs: finiteNumber(value.frameBudgetMs, 'frameBudgetMs', Number.MIN_VALUE),
    backends,
    qualities,
    context: cloneContext(value.context),
    statistics,
    incidents,
    markers: optionalArray(value.markers, 'markers', MAX_PERFORMANCE_SESSION_MARKERS).map(cloneMarker),
    runtimeEvents: optionalArray(value.runtimeEvents, 'runtimeEvents', MAX_RUNTIME_EVENTS)
      .map(cloneRuntimeEvent),
    timingSamples: optionalArray(value.timingSamples, 'timingSamples', MAX_RUNTIME_TIMING_SAMPLES)
      .map(cloneTimingSample),
    timingSummaries: optionalArray(
      value.timingSummaries,
      'timingSummaries',
      MAX_IMPORT_TIMING_SUMMARIES,
    ).map(cloneTimingSummary),
    samples,
    warnings: cloneStringArray(value.warnings, 'warnings', MAX_IMPORT_WARNINGS, 320),
    frameIntervals: null,
  };
}

function compareContextField(
  baseline: string | null | undefined,
  candidate: string | null | undefined,
  label: string,
  issues: string[],
  warnings: string[],
): void {
  if (!baseline || !candidate) {
    warnings.push(`${label} non publié dans au moins un rapport.`);
    return;
  }
  if (baseline !== candidate) issues.push(`${label} différent.`);
}

function metricComparison(
  definition: MetricDefinition,
  baselineReport: PerformanceSessionReport,
  candidateReport: PerformanceSessionReport,
): PerformanceComparisonMetric {
  const baseline = definition.read(baselineReport);
  const candidate = definition.read(candidateReport);
  const available = baseline.sampleCount > 0
    && candidate.sampleCount > 0
    && Number.isFinite(baseline.value)
    && Number.isFinite(candidate.value);
  const delta = available ? candidate.value - baseline.value : 0;
  const deltaPercent = available && Math.abs(baseline.value) > 1e-9
    ? delta / baseline.value * 100
    : null;
  return {
    ...definition,
    baseline: available ? baseline.value : 0,
    candidate: available ? candidate.value : 0,
    delta,
    deltaPercent,
    improvementPercent: deltaPercent === null
      ? null
      : definition.direction === 'higher' ? deltaPercent : -deltaPercent,
    available,
  };
}

export function comparePerformanceSessions(
  baseline: PerformanceSessionReport,
  candidate: PerformanceSessionReport,
  options: PerformanceSessionComparisonOptions = {},
): PerformanceSessionComparison {
  const issues: string[] = [];
  const warnings: string[] = [];
  const baselineBackend = baseline.backends.length === 1 ? baseline.backends[0] : null;
  const candidateBackend = candidate.backends.length === 1 ? candidate.backends[0] : null;
  if (!baselineBackend || !candidateBackend) {
    issues.push('Chaque rapport doit couvrir un seul backend.');
  } else if (baselineBackend !== candidateBackend) {
    issues.push(`Backend différent (${baselineBackend} / ${candidateBackend}).`);
  }

  const baselineQuality = baseline.qualities.length === 1 ? baseline.qualities[0] : null;
  const candidateQuality = candidate.qualities.length === 1 ? candidate.qualities[0] : null;
  if (baselineBackend === 'volume3d' || candidateBackend === 'volume3d') {
    if (!baselineQuality || !candidateQuality) {
      issues.push('Chaque rapport Volume3D doit couvrir un seul profil qualité.');
    } else if (baselineQuality !== candidateQuality) {
      issues.push(`Profil qualité différent (${baselineQuality} / ${candidateQuality}).`);
    }
  } else if (baseline.qualities.length > 0 || candidate.qualities.length > 0) {
    issues.push('Un rapport Planar2D ne doit pas annoncer de profil Volume3D.');
  }

  const baselineContext = baseline.context;
  const candidateContext = candidate.context;
  if (!baselineContext || !candidateContext) {
    warnings.push('Contexte v1 enrichi absent dans au moins un rapport.');
  } else {
    if (baselineContext.backend !== baselineBackend || candidateContext.backend !== candidateBackend) {
      issues.push('Le backend du contexte ne correspond pas au contenu du rapport.');
    }
    compareContextField(
      baselineContext.userAgent,
      candidateContext.userAgent,
      'Navigateur',
      issues,
      warnings,
    );
    compareContextField(
      baselineContext.adapterKey,
      candidateContext.adapterKey,
      'Adaptateur GPU',
      issues,
      warnings,
    );
    compareContextField(
      baselineContext.gridKey,
      candidateContext.gridKey,
      'Grille',
      issues,
      warnings,
    );
    compareContextField(
      baselineContext.viewportKey,
      candidateContext.viewportKey,
      'Viewport / DPR',
      issues,
      warnings,
    );
    compareContextField(
      baselineContext.scenarioKey,
      candidateContext.scenarioKey,
      'Scène et réglages',
      issues,
      warnings,
    );
    if (!options.allowApplicationVersionDifference
      && baselineContext.applicationVersion !== candidateContext.applicationVersion) {
      warnings.push(
        `Versions d’application différentes (${baselineContext.applicationVersion} / ${candidateContext.applicationVersion}).`,
      );
    }
  }

  if (issues.length > 0) {
    return { status: 'incompatible', verdict: 'unavailable', issues, warnings, metrics: [] };
  }

  const metrics = METRICS.map((definition) => metricComparison(definition, baseline, candidate));
  const availableImprovements = metrics.flatMap(({ improvementPercent }) => (
    improvementPercent === null ? [] : [improvementPercent]
  ));
  const verdict: PerformanceComparisonVerdict = availableImprovements.length === 0
    ? 'unavailable'
    : availableImprovements.some((value) => value < -3)
      ? 'regression'
      : availableImprovements.some((value) => value > 3)
        ? 'improvement'
        : 'stable';
  return {
    status: warnings.length > 0 ? 'incomplete-context' : 'comparable',
    verdict,
    issues,
    warnings,
    metrics,
  };
}

/** Short deterministic identifier for equality checks, never for security. */
export function fingerprintPerformanceScenario(value: unknown): string {
  const serialized = JSON.stringify(value) ?? 'null';
  let hash = 0x811c9dc5;
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `scenario-fnv1a32-${hash.toString(16).padStart(8, '0')}-${serialized.length}`;
}
