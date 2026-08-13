/** CPU-only checks for versioned local performance baselines. */
import { strict as assert } from 'node:assert';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sessionModule = await import(
  pathToFileURL(join(root, 'src/diagnostics/performanceSession.ts')).href
);
const baselineModule = await import(
  pathToFileURL(join(root, 'src/diagnostics/performanceBaselineLibrary.ts')).href
);

const {
  appendPerformanceSessionSample,
  createPerformanceSession,
  finishPerformanceSession,
} = sessionModule;
const {
  comparePerformanceBaselineVersions,
  createPerformanceBaselineExport,
  createPerformanceBaselineRecord,
  createPerformanceBaselineVersionSummary,
  groupPerformanceBaselineRecords,
  parsePerformanceBaselineExport,
  parsePerformanceBaselineRecord,
  PerformanceBaselineLibrary,
  planPerformanceBaselineRetention,
} = baselineModule;

const baseContext = {
  capturedAt: new Date(1_000).toISOString(),
  applicationVersion: '0.6.5',
  userAgent: 'Exact Browser/123.4 platform-token',
  adapterKey: 'vendor|architecture|device|hardware',
  adapterLabel: 'vendor · architecture',
  backend: 'volume3d',
  quality: 'safe',
  gridKey: '64×64×128',
  viewportKey: '1280×800@1.500',
  scenarioKey: 'fixture-stationary-v1',
  scenarioLabel: 'Fixture stationnaire',
};

function sample(gpuRenderP95Ms) {
  return {
    backend: 'volume3d',
    quality: 'safe',
    phase: 'ready',
    fps: 60,
    frameCpuMs: 8,
    frameCpuP95Ms: 10,
    simulationCpuMs: 3,
    simulationCpuP95Ms: 4,
    renderCpuMs: 3,
    renderCpuP95Ms: 4,
    gpuTimingStatus: 'active',
    gpuComputeMs: 5,
    gpuComputeP95Ms: 6,
    gpuRenderMs: gpuRenderP95Ms - 2,
    gpuRenderP95Ms,
    substeps: 2,
    dispatches: 20,
    overloadFrames: 0,
    droppedSimulationSeconds: 0,
    simulatedSeconds: 1,
    pressureIterations: 4,
    effectivePressureIterations: 4,
    raySteps: 22,
    effectiveRaySteps: 22,
    renderScale: 0.52,
    effectiveRenderScale: 0.52,
  };
}

function report(index, applicationVersion, gpuRenderP95Ms, contextOverrides = {}) {
  const start = 10_000 + index * 10_000;
  let draft = createPerformanceSession({ nowMs: start });
  draft = appendPerformanceSessionSample(draft, sample(gpuRenderP95Ms), start + 1_000);
  draft = appendPerformanceSessionSample(draft, sample(gpuRenderP95Ms), start + 2_000);
  return finishPerformanceSession(draft, start + 3_000, {
    context: {
      ...baseContext,
      ...contextOverrides,
      applicationVersion,
      capturedAt: new Date(start).toISOString(),
    },
  });
}

function record(index, applicationVersion, gpuRenderP95Ms, contextOverrides = {}) {
  return createPerformanceBaselineRecord(
    report(index, applicationVersion, gpuRenderP95Ms, contextOverrides),
    { id: `baseline-${applicationVersion.replaceAll('.', '-')}-${index}`, now: new Date(index * 1_000).toISOString() },
  );
}

const source = report(1, '0.6.5', 20);
const clonedRecord = createPerformanceBaselineRecord(source, {
  id: 'strict-clone',
  now: new Date(1_000).toISOString(),
});
source.context.gridKey = 'mutated';
source.samples[0].fps = 1;
assert.equal(clonedRecord.report.context.gridKey, baseContext.gridKey, 'record input is strictly cloned');
assert.equal(clonedRecord.report.samples[0].fps, 60, 'nested report samples are detached');

assert.throws(
  () => parsePerformanceBaselineRecord({ ...clonedRecord, schemaVersion: 2 }),
  /version future/i,
  'future record schema rejected explicitly',
);
assert.throws(
  () => parsePerformanceBaselineRecord({ ...clonedRecord, byteLength: clonedRecord.byteLength + 1 }),
  /taille incohérente/i,
  'record payload corruption rejected',
);
assert.throws(
  () => parsePerformanceBaselineRecord({
    ...clonedRecord,
    contextKey: `${clonedRecord.contextKey}-different`,
  }),
  /diverge du rapport/i,
  'record/context mismatch rejected',
);

const baselineRecords = [18, 22, 20, 21, 19].map((value, index) => (
  record(10 + index, '0.6.5', value)
));
const fourCandidateRecords = [29, 31, 30, 32].map((value, index) => (
  record(20 + index, '0.6.6', value)
));
const baselineSummary = createPerformanceBaselineVersionSummary(baselineRecords);
const fourCandidateSummary = createPerformanceBaselineVersionSummary(fourCandidateRecords);
assert.equal(baselineSummary.repetitionCount, 5, 'five reports retained as repetitions');
assert.equal(baselineSummary.eligible, true, 'five reports make a version eligible');
assert.equal(
  baselineSummary.medianReport.statistics.gpuRenderP95Ms.p95,
  20,
  'summary uses the median of session p95 values',
);
assert.equal(
  comparePerformanceBaselineVersions(baselineSummary, fourCandidateSummary).status,
  'insufficient-repetitions',
  'four candidate reports never produce a verdict',
);

const candidateRecords = [...fourCandidateRecords, record(24, '0.6.6', 28)];
const candidateSummary = createPerformanceBaselineVersionSummary(candidateRecords);
const evaluation = comparePerformanceBaselineVersions(baselineSummary, candidateSummary);
assert.equal(evaluation.status, 'comparable', 'five reports on each side enable comparison');
assert.equal(evaluation.verdict, 'regression', 'median regression remains a possible trend only');
assert.equal(evaluation.comparison.metrics.find(({ id }) => id === 'gpu-render-p95').candidate, 30);

const divergentSummary = createPerformanceBaselineVersionSummary(
  [28, 29, 30, 31, 32].map((value, index) => (
    record(30 + index, '0.6.6', value, { userAgent: 'Other Browser/123.4' })
  )),
);
assert.equal(
  comparePerformanceBaselineVersions(baselineSummary, divergentSummary).status,
  'incompatible',
  'exact userAgent divergence is non-comparable',
);

const grouped = groupPerformanceBaselineRecords([...baselineRecords, ...candidateRecords]);
assert.deepEqual(
  grouped.map(({ applicationVersion, repetitionCount }) => [applicationVersion, repetitionCount]).sort(),
  [['0.6.5', 5], ['0.6.6', 5]],
  'same context is versioned by application version',
);

const exported = createPerformanceBaselineExport(baselineRecords, new Date(90_000).toISOString());
const parsedExport = parsePerformanceBaselineExport(structuredClone(exported));
assert.equal(parsedExport.reports.length, 5, 'explicit version export round-trips');
assert.notEqual(parsedExport.reports[0], exported.reports[0], 'export reports are strictly cloned');
assert.throws(
  () => parsePerformanceBaselineExport({ ...exported, schemaVersion: 2 }),
  /version future/i,
  'future export schema rejected explicitly',
);

const oldest = record(50, '0.6.5', 20);
const newer = record(51, '0.6.5', 20);
const incoming = record(52, '0.6.5', 20);
const entryPlan = planPerformanceBaselineRetention(
  [oldest, newer],
  incoming,
  { maxEntries: 2, maxBytes: Number.MAX_SAFE_INTEGER },
);
assert.deepEqual(entryPlan.evictedIds, [oldest.id], 'entry limit evicts least-recent record');
assert.deepEqual(entryPlan.records.map(({ id }) => id).sort(), [incoming.id, newer.id].sort());

const bytePlan = planPerformanceBaselineRetention(
  [oldest, newer],
  incoming,
  { maxEntries: 10, maxBytes: newer.byteLength + incoming.byteLength },
);
assert.deepEqual(bytePlan.evictedIds, [oldest.id], 'byte limit uses the same deterministic LRU');

class MemoryStorage {
  records = new Map();

  async load() {
    return structuredClone([...this.records.values()]);
  }

  async apply({ puts = [], deleteIds = [] }) {
    const next = new Map(this.records);
    for (const id of deleteIds) next.delete(id);
    for (const value of puts) next.set(value.id, structuredClone(value));
    this.records = next;
  }

  async clear() {
    this.records.clear();
  }
}

const lruLibrary = new PerformanceBaselineLibrary(new MemoryStorage(), {
  maxEntries: 2,
  maxBytes: 4 * 1024 * 1024,
});
const firstVersion = await lruLibrary.addReport(report(60, '0.6.4', 20), {
  id: 'lru-version-first',
  now: new Date(60_000).toISOString(),
});
await lruLibrary.addReport(report(61, '0.6.5', 20), {
  id: 'lru-version-second',
  now: new Date(61_000).toISOString(),
});
const firstSummary = firstVersion.summaries.find(({ applicationVersion }) => (
  applicationVersion === '0.6.4'
));
assert(firstSummary, 'first version summary available for touch');
const touchedVersion = await lruLibrary.touchVersion(
  firstSummary.contextKey,
  firstSummary.applicationVersion,
  new Date(62_000).toISOString(),
);
assert.equal(
  touchedVersion.records.find(({ id }) => id === 'lru-version-first').lastAccessedAt,
  new Date(62_000).toISOString(),
  'touch updates every selected-version record before retention',
);
const afterTouchInsert = await lruLibrary.addReport(report(63, '0.6.6', 20), {
  id: 'lru-version-third',
  now: new Date(63_000).toISOString(),
});
assert.deepEqual(
  afterTouchInsert.evictedIds,
  ['lru-version-second'],
  'a touched older version survives while the actually least-recent version is evicted',
);
assert.deepEqual(
  afterTouchInsert.records.map(({ id }) => id).sort(),
  ['lru-version-first', 'lru-version-third'],
  'retention keeps the touched version and the incoming version',
);

class QuotaStorage {
  async load() { return []; }
  async apply() {
    const error = new Error('simulated quota');
    error.name = 'QuotaExceededError';
    throw error;
  }
  async clear() {}
}

const quotaLibrary = new PerformanceBaselineLibrary(new QuotaStorage(), {
  maxEntries: 8,
  maxBytes: 2 * 1024 * 1024,
});
const quotaResult = await quotaLibrary.addReport(report(70, '0.6.6', 20), {
  id: 'quota-fallback',
  now: new Date(70_000).toISOString(),
});
assert.equal(quotaResult.storage.mode, 'memory-fallback', 'quota produces visible memory fallback');
assert.equal(quotaResult.storage.reason, 'quota', 'quota reason remains distinguishable');
assert.match(quotaResult.storage.message, /quota/i, 'quota message is user-visible');
assert.equal(quotaResult.records.length, 1, 'quota fallback retains the validated report in memory');
assert.equal((await quotaLibrary.list()).records.length, 1, 'fallback remains available this session');
const quotaTouched = await quotaLibrary.touchVersion(
  quotaResult.summaries[0].contextKey,
  quotaResult.summaries[0].applicationVersion,
  new Date(71_000).toISOString(),
);
assert.equal(
  quotaTouched.records[0].lastAccessedAt,
  new Date(71_000).toISOString(),
  'quota fallback touches the complete in-memory version too',
);
assert.equal(quotaTouched.storage.reason, 'quota', 'touch keeps quota fallback visible');

console.log('[performance-baseline-library:behavior] strict schemas, medians, 5×5 guard, LRU and quota fallback verified.');
