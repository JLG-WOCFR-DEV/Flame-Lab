import type { PerformanceSessionReport } from './performanceSession.ts';
import {
  comparePerformanceSessions,
  parsePerformanceSessionReport,
  type PerformanceSessionComparison,
} from './performanceSessionComparison.ts';

export const PERFORMANCE_BASELINE_RECORD_METHOD =
  'flame-lab-local-performance-baseline-record-v1' as const;
export const PERFORMANCE_BASELINE_SUMMARY_METHOD =
  'flame-lab-local-performance-baseline-summary-v1' as const;
export const PERFORMANCE_BASELINE_EXPORT_METHOD =
  'flame-lab-local-performance-baseline-export-v1' as const;
export const PERFORMANCE_BASELINE_SCHEMA_VERSION = 1 as const;
export const MIN_PERFORMANCE_BASELINE_REPETITIONS = 5;
export const PERFORMANCE_BASELINE_DATABASE_NAME = 'flame-lab-performance-baselines';
export const DEFAULT_PERFORMANCE_BASELINE_LIMITS = Object.freeze({
  maxEntries: 48,
  maxBytes: 24 * 1024 * 1024,
});

const DATABASE_VERSION = 1;
const STORE_NAME = 'reports';
const MAX_BASELINE_EXPORT_ENTRIES = DEFAULT_PERFORMANCE_BASELINE_LIMITS.maxEntries;
const RECORD_ID_PATTERN = /^[a-zA-Z0-9._-]{1,160}$/;

export interface PerformanceBaselineLimits {
  maxEntries: number;
  maxBytes: number;
}

export interface PerformanceBaselineContextIdentity {
  adapterKey: string;
  userAgent: string;
  backend: PerformanceSessionReport['backends'][number];
  quality: PerformanceSessionReport['qualities'][number] | null;
  gridKey: string;
  viewportKey: string;
  scenarioKey: string;
}

export interface PerformanceBaselineRecord {
  method: typeof PERFORMANCE_BASELINE_RECORD_METHOD;
  schemaVersion: typeof PERFORMANCE_BASELINE_SCHEMA_VERSION;
  id: string;
  contextKey: string;
  applicationVersion: string;
  createdAt: string;
  lastAccessedAt: string;
  byteLength: number;
  report: PerformanceSessionReport;
}

export interface PerformanceBaselineVersionSummary {
  method: typeof PERFORMANCE_BASELINE_SUMMARY_METHOD;
  schemaVersion: typeof PERFORMANCE_BASELINE_SCHEMA_VERSION;
  contextKey: string;
  applicationVersion: string;
  repetitionCount: number;
  eligible: boolean;
  createdAt: string;
  updatedAt: string;
  byteLength: number;
  medianReport: PerformanceSessionReport;
  recordIds: string[];
}

export interface PerformanceBaselineExport {
  method: typeof PERFORMANCE_BASELINE_EXPORT_METHOD;
  schemaVersion: typeof PERFORMANCE_BASELINE_SCHEMA_VERSION;
  exportedAt: string;
  contextKey: string;
  applicationVersion: string;
  reports: PerformanceSessionReport[];
}

export type PerformanceBaselineEvaluationStatus =
  | 'comparable'
  | 'insufficient-repetitions'
  | 'incompatible';

export interface PerformanceBaselineEvaluation {
  status: PerformanceBaselineEvaluationStatus;
  verdict: PerformanceSessionComparison['verdict'];
  issues: string[];
  baselineRepetitions: number;
  candidateRepetitions: number;
  comparison: PerformanceSessionComparison | null;
}

export type PerformanceBaselineFallbackReason = 'indexeddb-unavailable' | 'quota' | 'storage-error';

export interface PerformanceBaselineStorageState {
  mode: 'indexeddb' | 'memory-fallback';
  reason: PerformanceBaselineFallbackReason | null;
  message: string | null;
}

export interface PerformanceBaselineListResult {
  records: PerformanceBaselineRecord[];
  summaries: PerformanceBaselineVersionSummary[];
  storage: PerformanceBaselineStorageState;
  warnings: string[];
  totalBytes: number;
}

export interface PerformanceBaselineMutationResult extends PerformanceBaselineListResult {
  evictedIds: string[];
  duplicate: boolean;
}

export interface PerformanceBaselineRetentionPlan {
  records: PerformanceBaselineRecord[];
  evictedIds: string[];
  totalBytes: number;
}

export interface PerformanceBaselineStorageAdapter {
  load(): Promise<unknown[]>;
  apply(changes: { puts?: readonly unknown[]; deleteIds?: readonly string[] }): Promise<void>;
  clear(): Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(path: string, reason: string): never {
  throw new Error(`Baseline locale corrompue (${path}) : ${reason}.`);
}

function boundedString(value: unknown, path: string, maximum: number): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > maximum) {
    invalid(path, `chaîne non vide de ${maximum} caractères maximum attendue`);
  }
  return value;
}

function isoDate(value: unknown, path: string): string {
  const source = boundedString(value, path, 64);
  const timestamp = Date.parse(source);
  if (!Number.isFinite(timestamp)) invalid(path, 'date ISO invalide');
  return new Date(timestamp).toISOString();
}

function positiveInteger(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    invalid(path, 'entier sûr positif attendu');
  }
  return value;
}

function nonNegativeInteger(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    invalid(path, 'entier sûr positif ou nul attendu');
  }
  return value;
}

function byteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function parseLimits(limits: PerformanceBaselineLimits): PerformanceBaselineLimits {
  return {
    maxEntries: positiveInteger(limits.maxEntries, 'limits.maxEntries'),
    maxBytes: positiveInteger(limits.maxBytes, 'limits.maxBytes'),
  };
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.toSorted((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function integerMedian(values: readonly number[]): number {
  return Math.round(median(values));
}

function hashString(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function contextIdentityFromParsedReport(
  report: PerformanceSessionReport,
): PerformanceBaselineContextIdentity {
  const context = report.context;
  if (!context) throw new Error('Le rapport ne publie pas le contexte enrichi requis.');
  if (report.backends.length !== 1 || report.backends[0] !== context.backend) {
    throw new Error('La baseline exige un rapport couvrant exactement le backend de son contexte.');
  }
  if (context.backend === 'volume3d') {
    if (!context.quality || report.qualities.length !== 1 || report.qualities[0] !== context.quality) {
      throw new Error('La baseline Volume3D exige un profil unique cohérent avec son contexte.');
    }
  } else if (context.quality !== null || report.qualities.length !== 0) {
    throw new Error('La baseline Planar2D ne doit pas annoncer de profil Volume3D.');
  }
  if (!context.adapterKey || !context.viewportKey || !context.scenarioKey) {
    throw new Error('Adaptateur, viewport/DPR et scénario publiés sont requis pour une baseline.');
  }
  if (!context.userAgent || !context.gridKey) {
    throw new Error('Navigateur et grille publiés sont requis pour une baseline.');
  }
  return {
    adapterKey: context.adapterKey,
    userAgent: context.userAgent,
    backend: context.backend,
    quality: context.quality,
    gridKey: context.gridKey,
    viewportKey: context.viewportKey,
    scenarioKey: context.scenarioKey,
  };
}

function contextKeyFromIdentity(identity: PerformanceBaselineContextIdentity): string {
  // The full JSON is intentionally retained instead of hashing away equality:
  // userAgent is an exact browser context field, and hash collisions must never
  // make two different environments comparable.
  return `flame-lab-performance-context-v1:${JSON.stringify([
    identity.adapterKey,
    identity.userAgent,
    identity.backend,
    identity.quality,
    identity.gridKey,
    identity.viewportKey,
    identity.scenarioKey,
  ])}`;
}

export function createPerformanceBaselineContextKey(value: unknown): string {
  const report = parsePerformanceSessionReport(value);
  return contextKeyFromIdentity(contextIdentityFromParsedReport(report));
}

function recordPayload(record: Omit<PerformanceBaselineRecord, 'byteLength'>): unknown {
  return {
    method: record.method,
    schemaVersion: record.schemaVersion,
    id: record.id,
    contextKey: record.contextKey,
    applicationVersion: record.applicationVersion,
    createdAt: record.createdAt,
    lastAccessedAt: record.lastAccessedAt,
    report: record.report,
  };
}

function recordByteLength(record: Omit<PerformanceBaselineRecord, 'byteLength'>): number {
  return byteLength(recordPayload(record));
}

function touchPerformanceBaselineRecord(
  value: unknown,
  lastAccessedAt: string,
): PerformanceBaselineRecord {
  const record = parsePerformanceBaselineRecord(value);
  const base: Omit<PerformanceBaselineRecord, 'byteLength'> = {
    method: record.method,
    schemaVersion: record.schemaVersion,
    id: record.id,
    contextKey: record.contextKey,
    applicationVersion: record.applicationVersion,
    createdAt: record.createdAt,
    lastAccessedAt,
    report: record.report,
  };
  return parsePerformanceBaselineRecord({
    ...base,
    byteLength: recordByteLength(base),
  });
}

function defaultRecordId(report: PerformanceSessionReport, contextKey: string): string {
  const identity = JSON.stringify([
    contextKey,
    report.generatedAt,
    report.startedAt,
    report.endedAt,
    report.totalSampleCount,
  ]);
  return `performance-baseline-${hashString(identity)}-${Date.parse(report.generatedAt).toString(36)}`;
}

export function createPerformanceBaselineRecord(
  value: unknown,
  options: { id?: string; now?: string } = {},
): PerformanceBaselineRecord {
  const report = parsePerformanceSessionReport(value);
  const contextKey = contextKeyFromIdentity(contextIdentityFromParsedReport(report));
  const now = isoDate(options.now ?? new Date().toISOString(), 'now');
  const id = options.id ?? defaultRecordId(report, contextKey);
  if (!RECORD_ID_PATTERN.test(id)) throw new Error(`Identifiant de baseline invalide : ${id}.`);
  const base: Omit<PerformanceBaselineRecord, 'byteLength'> = {
    method: PERFORMANCE_BASELINE_RECORD_METHOD,
    schemaVersion: PERFORMANCE_BASELINE_SCHEMA_VERSION,
    id,
    contextKey,
    applicationVersion: report.context!.applicationVersion,
    createdAt: now,
    lastAccessedAt: now,
    report,
  };
  return { ...base, byteLength: recordByteLength(base) };
}

export function parsePerformanceBaselineRecord(value: unknown): PerformanceBaselineRecord {
  if (!isRecord(value)) invalid('record', 'objet attendu');
  if (value.method !== PERFORMANCE_BASELINE_RECORD_METHOD) {
    invalid('method', 'méthode incompatible');
  }
  if (value.schemaVersion !== PERFORMANCE_BASELINE_SCHEMA_VERSION) {
    const version = typeof value.schemaVersion === 'number' ? value.schemaVersion : null;
    invalid(
      'schemaVersion',
      version !== null && version > PERFORMANCE_BASELINE_SCHEMA_VERSION
        ? `version future ${version} non prise en charge`
        : 'version non prise en charge',
    );
  }
  const id = boundedString(value.id, 'id', 160);
  if (!RECORD_ID_PATTERN.test(id)) invalid('id', 'format invalide');
  const report = parsePerformanceSessionReport(value.report);
  const contextKey = boundedString(value.contextKey, 'contextKey', 2_400);
  const expectedContextKey = contextKeyFromIdentity(contextIdentityFromParsedReport(report));
  if (contextKey !== expectedContextKey) invalid('contextKey', 'diverge du rapport');
  const applicationVersion = boundedString(value.applicationVersion, 'applicationVersion', 40);
  if (applicationVersion !== report.context!.applicationVersion) {
    invalid('applicationVersion', 'diverge du rapport');
  }
  const base: Omit<PerformanceBaselineRecord, 'byteLength'> = {
    method: PERFORMANCE_BASELINE_RECORD_METHOD,
    schemaVersion: PERFORMANCE_BASELINE_SCHEMA_VERSION,
    id,
    contextKey,
    applicationVersion,
    createdAt: isoDate(value.createdAt, 'createdAt'),
    lastAccessedAt: isoDate(value.lastAccessedAt, 'lastAccessedAt'),
    report,
  };
  const expectedBytes = recordByteLength(base);
  if (nonNegativeInteger(value.byteLength, 'byteLength') !== expectedBytes) {
    invalid('byteLength', 'taille incohérente');
  }
  return { ...base, byteLength: expectedBytes };
}

function aggregateMetric(
  reports: readonly PerformanceSessionReport[],
  key: keyof PerformanceSessionReport['statistics'],
): PerformanceSessionReport['statistics'][typeof key] {
  const summaries = reports.map((report) => report.statistics[key]);
  return {
    sampleCount: integerMedian(summaries.map(({ sampleCount }) => sampleCount)),
    min: median(summaries.map(({ min }) => min)),
    p05: median(summaries.map(({ p05 }) => p05)),
    p50: median(summaries.map(({ p50 }) => p50)),
    p95: median(summaries.map(({ p95 }) => p95)),
    max: median(summaries.map(({ max }) => max)),
    mean: median(summaries.map(({ mean }) => mean)),
  };
}

export function createMedianPerformanceSessionReport(
  values: readonly unknown[],
): PerformanceSessionReport {
  if (values.length === 0) throw new Error('Au moins un rapport est requis pour calculer une médiane.');
  const reports = values.map((value) => parsePerformanceSessionReport(value));
  const contextKey = createPerformanceBaselineContextKey(reports[0]);
  const applicationVersion = reports[0]!.context!.applicationVersion;
  for (const report of reports.slice(1)) {
    if (createPerformanceBaselineContextKey(report) !== contextKey) {
      throw new Error('Des contextes divergents ne peuvent pas partager une médiane locale.');
    }
    if (report.context!.applicationVersion !== applicationVersion) {
      throw new Error('Les répétitions d’une médiane doivent partager la même version d’application.');
    }
  }
  const first = reports[0]!;
  const statisticKeys = Object.keys(first.statistics) as Array<keyof typeof first.statistics>;
  const incidentKeys = Object.keys(first.incidents) as Array<keyof typeof first.incidents>;
  const generatedAt = reports
    .map(({ generatedAt: value }) => value)
    .sort((left, right) => Date.parse(right) - Date.parse(left))[0]!;
  const candidate = {
    ...first,
    generatedAt,
    durationMs: median(reports.map(({ durationMs }) => durationMs)),
    totalSampleCount: 0,
    retainedSampleCount: 0,
    droppedSampleCount: 0,
    frameBudgetMs: median(reports.map(({ frameBudgetMs }) => frameBudgetMs)),
    context: { ...first.context!, capturedAt: generatedAt },
    statistics: Object.fromEntries(statisticKeys.map((key) => [
      key,
      aggregateMetric(reports, key),
    ])),
    incidents: Object.fromEntries(incidentKeys.map((key) => {
      const value = median(reports.map((report) => report.incidents[key]));
      return [key, key === 'droppedSimulationSecondsDelta' ? value : Math.round(value)];
    })),
    markers: [],
    runtimeEvents: [],
    timingSamples: [],
    timingSummaries: [],
    samples: [],
    warnings: [
      `Médiane locale de ${reports.length} répétition${reports.length > 1 ? 's' : ''}; pas un SLA multi-GPU.`,
    ],
  };
  return parsePerformanceSessionReport(candidate);
}

export function createPerformanceBaselineVersionSummary(
  values: readonly unknown[],
): PerformanceBaselineVersionSummary {
  if (values.length === 0) throw new Error('Au moins une répétition est requise.');
  const records = values.map(parsePerformanceBaselineRecord);
  const first = records[0]!;
  for (const record of records.slice(1)) {
    if (record.contextKey !== first.contextKey) {
      throw new Error('Des contextes divergents ne peuvent pas former une version de baseline.');
    }
    if (record.applicationVersion !== first.applicationVersion) {
      throw new Error('Une version de baseline ne peut pas mélanger des versions d’application.');
    }
  }
  const summary: PerformanceBaselineVersionSummary = {
    method: PERFORMANCE_BASELINE_SUMMARY_METHOD,
    schemaVersion: PERFORMANCE_BASELINE_SCHEMA_VERSION,
    contextKey: first.contextKey,
    applicationVersion: first.applicationVersion,
    repetitionCount: records.length,
    eligible: records.length >= MIN_PERFORMANCE_BASELINE_REPETITIONS,
    createdAt: records.map(({ createdAt }) => createdAt)
      .sort((left, right) => Date.parse(left) - Date.parse(right))[0]!,
    updatedAt: records.map(({ lastAccessedAt }) => lastAccessedAt)
      .sort((left, right) => Date.parse(right) - Date.parse(left))[0]!,
    byteLength: records.reduce((sum, record) => sum + record.byteLength, 0),
    medianReport: createMedianPerformanceSessionReport(records.map(({ report }) => report)),
    recordIds: records.map(({ id }) => id).sort(),
  };
  return parsePerformanceBaselineVersionSummary(summary);
}

export function parsePerformanceBaselineVersionSummary(
  value: unknown,
): PerformanceBaselineVersionSummary {
  if (!isRecord(value)) invalid('summary', 'objet attendu');
  if (value.method !== PERFORMANCE_BASELINE_SUMMARY_METHOD) invalid('summary.method', 'méthode incompatible');
  if (value.schemaVersion !== PERFORMANCE_BASELINE_SCHEMA_VERSION) {
    const version = typeof value.schemaVersion === 'number' ? value.schemaVersion : null;
    invalid(
      'summary.schemaVersion',
      version !== null && version > PERFORMANCE_BASELINE_SCHEMA_VERSION
        ? `version future ${version} non prise en charge`
        : 'version non prise en charge',
    );
  }
  const medianReport = parsePerformanceSessionReport(value.medianReport);
  const contextKey = boundedString(value.contextKey, 'summary.contextKey', 2_400);
  if (createPerformanceBaselineContextKey(medianReport) !== contextKey) {
    invalid('summary.contextKey', 'diverge du rapport médian');
  }
  const applicationVersion = boundedString(
    value.applicationVersion,
    'summary.applicationVersion',
    40,
  );
  if (medianReport.context!.applicationVersion !== applicationVersion) {
    invalid('summary.applicationVersion', 'diverge du rapport médian');
  }
  const repetitionCount = positiveInteger(value.repetitionCount, 'summary.repetitionCount');
  if (value.eligible !== (repetitionCount >= MIN_PERFORMANCE_BASELINE_REPETITIONS)) {
    invalid('summary.eligible', 'ne correspond pas au nombre de répétitions');
  }
  if (!Array.isArray(value.recordIds) || value.recordIds.length !== repetitionCount) {
    invalid('summary.recordIds', 'un identifiant par répétition attendu');
  }
  const recordIds = value.recordIds.map((id, index) => {
    const parsed = boundedString(id, `summary.recordIds[${index}]`, 160);
    if (!RECORD_ID_PATTERN.test(parsed)) invalid(`summary.recordIds[${index}]`, 'format invalide');
    return parsed;
  });
  if (new Set(recordIds).size !== recordIds.length) {
    invalid('summary.recordIds', 'identifiants uniques attendus');
  }
  return {
    method: PERFORMANCE_BASELINE_SUMMARY_METHOD,
    schemaVersion: PERFORMANCE_BASELINE_SCHEMA_VERSION,
    contextKey,
    applicationVersion,
    repetitionCount,
    eligible: repetitionCount >= MIN_PERFORMANCE_BASELINE_REPETITIONS,
    createdAt: isoDate(value.createdAt, 'summary.createdAt'),
    updatedAt: isoDate(value.updatedAt, 'summary.updatedAt'),
    byteLength: nonNegativeInteger(value.byteLength, 'summary.byteLength'),
    medianReport,
    recordIds,
  };
}

export function groupPerformanceBaselineRecords(
  values: readonly unknown[],
): PerformanceBaselineVersionSummary[] {
  const grouped = new Map<string, PerformanceBaselineRecord[]>();
  for (const value of values) {
    const record = parsePerformanceBaselineRecord(value);
    const key = JSON.stringify([record.contextKey, record.applicationVersion]);
    const group = grouped.get(key) ?? [];
    group.push(record);
    grouped.set(key, group);
  }
  return [...grouped.values()]
    .map(createPerformanceBaselineVersionSummary)
    .sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
}

export function comparePerformanceBaselineVersions(
  baselineValue: unknown,
  candidateValue: unknown,
): PerformanceBaselineEvaluation {
  const baseline = parsePerformanceBaselineVersionSummary(baselineValue);
  const candidate = parsePerformanceBaselineVersionSummary(candidateValue);
  if (baseline.contextKey !== candidate.contextKey) {
    return {
      status: 'incompatible',
      verdict: 'unavailable',
      issues: ['Contexte divergent : adapter, navigateur, backend, profil, grille, viewport/DPR ou scénario diffère.'],
      baselineRepetitions: baseline.repetitionCount,
      candidateRepetitions: candidate.repetitionCount,
      comparison: null,
    };
  }
  if (!baseline.eligible || !candidate.eligible) {
    return {
      status: 'insufficient-repetitions',
      verdict: 'unavailable',
      issues: [`${MIN_PERFORMANCE_BASELINE_REPETITIONS} répétitions validées sont requises pour chaque version.`],
      baselineRepetitions: baseline.repetitionCount,
      candidateRepetitions: candidate.repetitionCount,
      comparison: null,
    };
  }
  const comparison = comparePerformanceSessions(
    baseline.medianReport,
    candidate.medianReport,
    { allowApplicationVersionDifference: true },
  );
  if (comparison.status !== 'comparable') {
    return {
      status: 'incompatible',
      verdict: 'unavailable',
      issues: [...comparison.issues, ...comparison.warnings],
      baselineRepetitions: baseline.repetitionCount,
      candidateRepetitions: candidate.repetitionCount,
      comparison: null,
    };
  }
  return {
    status: 'comparable',
    verdict: comparison.verdict,
    issues: [],
    baselineRepetitions: baseline.repetitionCount,
    candidateRepetitions: candidate.repetitionCount,
    comparison,
  };
}

export function planPerformanceBaselineRetention(
  existingValues: readonly unknown[],
  incomingValue: unknown,
  limitsValue: PerformanceBaselineLimits = DEFAULT_PERFORMANCE_BASELINE_LIMITS,
): PerformanceBaselineRetentionPlan {
  const limits = parseLimits(limitsValue);
  const incoming = parsePerformanceBaselineRecord(incomingValue);
  if (incoming.byteLength > limits.maxBytes) {
    throw new Error('Le rapport dépasse à lui seul la limite locale en octets.');
  }
  const byId = new Map(existingValues.map((value) => {
    const record = parsePerformanceBaselineRecord(value);
    return [record.id, record] as const;
  }));
  byId.set(incoming.id, incoming);
  const records = [...byId.values()];
  const lru = records.toSorted((left, right) => (
    Date.parse(left.lastAccessedAt) - Date.parse(right.lastAccessedAt)
    || Date.parse(left.createdAt) - Date.parse(right.createdAt)
    || left.id.localeCompare(right.id)
  ));
  let totalBytes = records.reduce((sum, record) => sum + record.byteLength, 0);
  const evictedIds: string[] = [];
  while (records.length - evictedIds.length > limits.maxEntries || totalBytes > limits.maxBytes) {
    const victim = lru.shift();
    if (!victim || victim.id === incoming.id && lru.length === 0) {
      throw new Error('Les limites locales ne permettent pas de conserver ce rapport.');
    }
    if (victim.id === incoming.id) {
      lru.push(victim);
      continue;
    }
    evictedIds.push(victim.id);
    totalBytes -= victim.byteLength;
  }
  const evicted = new Set(evictedIds);
  return {
    records: records.filter(({ id }) => !evicted.has(id)),
    evictedIds,
    totalBytes,
  };
}

export function createPerformanceBaselineExport(
  values: readonly unknown[],
  exportedAt = new Date().toISOString(),
): PerformanceBaselineExport {
  if (values.length === 0) throw new Error('Aucune répétition à exporter.');
  if (values.length > MAX_BASELINE_EXPORT_ENTRIES) throw new Error('Export de baseline trop volumineux.');
  const records = values.map(parsePerformanceBaselineRecord);
  const summary = createPerformanceBaselineVersionSummary(records);
  return parsePerformanceBaselineExport({
    method: PERFORMANCE_BASELINE_EXPORT_METHOD,
    schemaVersion: PERFORMANCE_BASELINE_SCHEMA_VERSION,
    exportedAt,
    contextKey: summary.contextKey,
    applicationVersion: summary.applicationVersion,
    reports: records.map(({ report }) => report),
  });
}

export function parsePerformanceBaselineExport(value: unknown): PerformanceBaselineExport {
  if (!isRecord(value)) invalid('export', 'objet attendu');
  if (value.method !== PERFORMANCE_BASELINE_EXPORT_METHOD) invalid('export.method', 'méthode incompatible');
  if (value.schemaVersion !== PERFORMANCE_BASELINE_SCHEMA_VERSION) {
    const version = typeof value.schemaVersion === 'number' ? value.schemaVersion : null;
    invalid(
      'export.schemaVersion',
      version !== null && version > PERFORMANCE_BASELINE_SCHEMA_VERSION
        ? `version future ${version} non prise en charge`
        : 'version non prise en charge',
    );
  }
  if (!Array.isArray(value.reports) || value.reports.length < 1
    || value.reports.length > MAX_BASELINE_EXPORT_ENTRIES) {
    invalid('export.reports', `1 à ${MAX_BASELINE_EXPORT_ENTRIES} rapports attendus`);
  }
  const reports = value.reports.map((report) => parsePerformanceSessionReport(report));
  const contextKey = boundedString(value.contextKey, 'export.contextKey', 2_400);
  const applicationVersion = boundedString(value.applicationVersion, 'export.applicationVersion', 40);
  for (const report of reports) {
    if (createPerformanceBaselineContextKey(report) !== contextKey) {
      invalid('export.contextKey', 'diverge d’un rapport');
    }
    if (report.context!.applicationVersion !== applicationVersion) {
      invalid('export.applicationVersion', 'diverge d’un rapport');
    }
  }
  return {
    method: PERFORMANCE_BASELINE_EXPORT_METHOD,
    schemaVersion: PERFORMANCE_BASELINE_SCHEMA_VERSION,
    exportedAt: isoDate(value.exportedAt, 'export.exportedAt'),
    contextKey,
    applicationVersion,
    reports,
  };
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Opération IndexedDB impossible.'));
  });
}

class IndexedDbPerformanceBaselineStorage implements PerformanceBaselineStorageAdapter {
  private open(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        const error = new Error('IndexedDB indisponible dans ce navigateur.');
        error.name = 'NotSupportedError';
        reject(error);
        return;
      }
      const request = indexedDB.open(PERFORMANCE_BASELINE_DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          const store = database.createObjectStore(STORE_NAME, { keyPath: 'id' });
          store.createIndex('contextKey', 'contextKey', { unique: false });
          store.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Ouverture IndexedDB impossible.'));
      request.onblocked = () => reject(new Error('Ouverture IndexedDB bloquée par un autre onglet.'));
    });
  }

  async load(): Promise<unknown[]> {
    const database = await this.open();
    try {
      const transaction = database.transaction(STORE_NAME, 'readonly');
      return await requestResult(transaction.objectStore(STORE_NAME).getAll());
    } finally {
      database.close();
    }
  }

  async apply(changes: { puts?: readonly unknown[]; deleteIds?: readonly string[] }): Promise<void> {
    const database = await this.open();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        for (const id of changes.deleteIds ?? []) store.delete(id);
        for (const value of changes.puts ?? []) store.put(value);
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(
          transaction.error ?? new Error('Transaction IndexedDB annulée.'),
        );
        transaction.onerror = () => reject(
          transaction.error ?? new Error('Transaction IndexedDB impossible.'),
        );
      });
    } finally {
      database.close();
    }
  }

  async clear(): Promise<void> {
    const database = await this.open();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, 'readwrite');
        transaction.objectStore(STORE_NAME).clear();
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(
          transaction.error ?? new Error('Suppression IndexedDB annulée.'),
        );
        transaction.onerror = () => reject(
          transaction.error ?? new Error('Suppression IndexedDB impossible.'),
        );
      });
    } finally {
      database.close();
    }
  }
}

function fallbackReason(error: unknown): PerformanceBaselineFallbackReason {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return 'quota';
  if (error instanceof Error && error.name === 'QuotaExceededError') return 'quota';
  if (error instanceof Error && error.name === 'NotSupportedError') return 'indexeddb-unavailable';
  return 'storage-error';
}

function fallbackState(error: unknown): PerformanceBaselineStorageState {
  const reason = fallbackReason(error);
  const detail = error instanceof Error ? error.message : 'Erreur de stockage inconnue.';
  return {
    mode: 'memory-fallback',
    reason,
    message: reason === 'quota'
      ? `Quota IndexedDB atteint : baseline conservée en mémoire pour cette session. ${detail}`
      : reason === 'indexeddb-unavailable'
        ? `IndexedDB indisponible : fallback mémoire non persistant. ${detail}`
        : `Stockage local en échec : fallback mémoire non persistant. ${detail}`,
  };
}

export class PerformanceBaselineLibrary {
  private readonly memory = new Map<string, PerformanceBaselineRecord>();
  private readonly pendingDeletes = new Set<string>();
  private readonly storage: PerformanceBaselineStorageAdapter;
  private readonly limits: PerformanceBaselineLimits;
  private storageState: PerformanceBaselineStorageState = {
    mode: 'indexeddb',
    reason: null,
    message: null,
  };

  constructor(
    storage: PerformanceBaselineStorageAdapter = new IndexedDbPerformanceBaselineStorage(),
    limits: PerformanceBaselineLimits = DEFAULT_PERFORMANCE_BASELINE_LIMITS,
  ) {
    parseLimits(limits);
    this.storage = storage;
    this.limits = limits;
  }

  private async loadRecords(): Promise<{ records: PerformanceBaselineRecord[]; warnings: string[] }> {
    const warnings: string[] = [];
    let rawValues: unknown[] = [];
    try {
      rawValues = await this.storage.load();
      if (this.memory.size === 0 && this.pendingDeletes.size === 0) {
        this.storageState = { mode: 'indexeddb', reason: null, message: null };
      }
    } catch (error) {
      this.storageState = fallbackState(error);
    }
    const byId = new Map<string, PerformanceBaselineRecord>();
    for (const value of rawValues) {
      try {
        const record = parsePerformanceBaselineRecord(value);
        if (!this.pendingDeletes.has(record.id)) byId.set(record.id, record);
      } catch (error) {
        warnings.push(error instanceof Error ? error.message : 'Baseline locale illisible ignorée.');
      }
    }
    for (const [id, record] of this.memory) {
      if (!this.pendingDeletes.has(id)) byId.set(id, parsePerformanceBaselineRecord(record));
    }
    return { records: [...byId.values()], warnings };
  }

  private result(
    records: PerformanceBaselineRecord[],
    warnings: string[],
  ): PerformanceBaselineListResult {
    const clones = records.map(parsePerformanceBaselineRecord);
    return {
      records: clones,
      summaries: groupPerformanceBaselineRecords(clones),
      storage: { ...this.storageState },
      warnings,
      totalBytes: clones.reduce((sum, record) => sum + record.byteLength, 0),
    };
  }

  async list(): Promise<PerformanceBaselineListResult> {
    const { records, warnings } = await this.loadRecords();
    return this.result(records, warnings);
  }

  async addReport(
    reportValue: unknown,
    options: { id?: string; now?: string } = {},
  ): Promise<PerformanceBaselineMutationResult> {
    const record = createPerformanceBaselineRecord(reportValue, options);
    const loaded = await this.loadRecords();
    const duplicate = loaded.records.some(({ id }) => id === record.id);
    const plan = planPerformanceBaselineRetention(loaded.records, record, this.limits);
    const deleteIds = [...new Set([...this.pendingDeletes, ...plan.evictedIds])];
    const retainedIds = new Set(plan.records.map(({ id }) => id));
    const puts = [
      ...[...this.memory.values()].filter(({ id }) => retainedIds.has(id)),
      record,
    ].filter((value, index, values) => (
      values.findIndex(({ id }) => id === value.id) === index
    ));
    try {
      await this.storage.apply({ puts, deleteIds });
      for (const value of puts) this.memory.delete(value.id);
      for (const id of deleteIds) {
        this.memory.delete(id);
        this.pendingDeletes.delete(id);
      }
      this.storageState = { mode: 'indexeddb', reason: null, message: null };
    } catch (error) {
      this.storageState = fallbackState(error);
      this.memory.set(record.id, record);
      for (const id of plan.evictedIds) {
        this.memory.delete(id);
        this.pendingDeletes.add(id);
      }
    }
    return {
      ...this.result(plan.records, loaded.warnings),
      evictedIds: plan.evictedIds,
      duplicate,
    };
  }

  async touchVersion(
    contextKeyValue: string,
    applicationVersionValue: string,
    nowValue = new Date().toISOString(),
  ): Promise<PerformanceBaselineMutationResult> {
    const contextKey = boundedString(contextKeyValue, 'touch.contextKey', 2_400);
    const applicationVersion = boundedString(
      applicationVersionValue,
      'touch.applicationVersion',
      40,
    );
    const now = isoDate(nowValue, 'touch.now');
    const loaded = await this.loadRecords();
    const selected = loaded.records.filter((record) => record.contextKey === contextKey
      && record.applicationVersion === applicationVersion);
    if (selected.length === 0) {
      throw new Error(`Baseline locale ${applicationVersion} introuvable dans ce contexte.`);
    }
    if (selected.length > this.limits.maxEntries
      || selected.reduce((sum, record) => sum + record.byteLength, 0) > this.limits.maxBytes) {
      throw new Error('La version à toucher dépasse les limites locales configurées.');
    }
    const touchedIds = new Set(selected.map(({ id }) => id));
    const records = loaded.records.map((record) => (
      touchedIds.has(record.id) ? touchPerformanceBaselineRecord(record, now) : record
    ));
    const touched = records.filter(({ id }) => touchedIds.has(id));
    const deleteIds = [...this.pendingDeletes];
    try {
      // Every repetition of the selected version is touched in the same
      // transaction so a partially updated version cannot bias the LRU.
      await this.storage.apply({ puts: touched, deleteIds });
      for (const record of touched) this.memory.delete(record.id);
      for (const id of deleteIds) this.pendingDeletes.delete(id);
      if (this.memory.size === 0 && this.pendingDeletes.size === 0) {
        this.storageState = { mode: 'indexeddb', reason: null, message: null };
      }
    } catch (error) {
      this.storageState = fallbackState(error);
      // Map updates are synchronous; the complete version shadows persisted
      // records together when IndexedDB or its quota rejects the transaction.
      for (const record of touched) this.memory.set(record.id, record);
    }
    return {
      ...this.result(records, loaded.warnings),
      evictedIds: [],
      duplicate: false,
    };
  }

  async deleteVersion(contextKey: string, applicationVersion: string): Promise<PerformanceBaselineMutationResult> {
    const loaded = await this.loadRecords();
    const deleteIds: string[] = [];
    for (const record of loaded.records) {
      if (record.contextKey === contextKey
        && record.applicationVersion === applicationVersion) {
        deleteIds.push(record.id);
      }
    }
    for (const id of deleteIds) {
      this.memory.delete(id);
      this.pendingDeletes.add(id);
    }
    try {
      await this.storage.apply({ deleteIds });
      for (const id of deleteIds) this.pendingDeletes.delete(id);
      if (this.memory.size === 0 && this.pendingDeletes.size === 0) {
        this.storageState = { mode: 'indexeddb', reason: null, message: null };
      }
    } catch (error) {
      this.storageState = fallbackState(error);
    }
    const deleted = new Set(deleteIds);
    const records = loaded.records.filter(({ id }) => !deleted.has(id));
    return {
      ...this.result(records, loaded.warnings),
      evictedIds: [],
      duplicate: false,
    };
  }

  async clear(): Promise<PerformanceBaselineMutationResult> {
    const loaded = await this.loadRecords();
    const deleteIds = loaded.records.map(({ id }) => id);
    this.memory.clear();
    for (const id of deleteIds) this.pendingDeletes.add(id);
    try {
      await this.storage.clear();
      this.pendingDeletes.clear();
      this.storageState = { mode: 'indexeddb', reason: null, message: null };
    } catch (error) {
      this.storageState = fallbackState(error);
    }
    return {
      ...this.result([], loaded.warnings),
      evictedIds: [],
      duplicate: false,
    };
  }

  async exportVersion(
    contextKey: string,
    applicationVersion: string,
  ): Promise<PerformanceBaselineExport> {
    const { records } = await this.loadRecords();
    return createPerformanceBaselineExport(records.filter((record) => (
      record.contextKey === contextKey && record.applicationVersion === applicationVersion
    )));
  }
}

export const performanceBaselineLibrary = new PerformanceBaselineLibrary();
