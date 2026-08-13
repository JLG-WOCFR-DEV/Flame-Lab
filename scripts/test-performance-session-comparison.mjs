/** Deterministic checks for session import, context guards and A/B deltas. */
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sessionModule = await import(
  pathToFileURL(join(root, 'src/diagnostics/performanceSession.ts')).href
);
const comparisonModule = await import(
  pathToFileURL(join(root, 'src/diagnostics/performanceSessionComparison.ts')).href
);

const {
  appendPerformanceSessionSample,
  createPerformanceSession,
  finishPerformanceSession,
} = sessionModule;
const {
  comparePerformanceSessions,
  fingerprintPerformanceScenario,
  parsePerformanceSessionReport,
} = comparisonModule;

const context = {
  capturedAt: new Date(1_000).toISOString(),
  applicationVersion: '0.6.6-alpha.3',
  userAgent: 'Browser/1.0',
  adapterKey: 'vendor|arch|device|hardware',
  adapterLabel: 'vendor · arch',
  backend: 'volume3d',
  quality: 'safe',
  gridKey: '64×64×128',
  viewportKey: '1280×800@1.000',
  scenarioKey: 'scenario-1',
  scenarioLabel: '1 émetteur · collisions inactives',
};

function sample(overrides = {}) {
  return {
    backend: 'volume3d',
    quality: 'safe',
    phase: 'ready',
    fps: 50,
    frameCpuMs: 12,
    frameCpuP95Ms: 14,
    simulationCpuMs: 5,
    simulationCpuP95Ms: 6,
    renderCpuMs: 6,
    renderCpuP95Ms: 7,
    gpuTimingStatus: 'active',
    gpuComputeMs: 8,
    gpuComputeP95Ms: 10,
    gpuRenderMs: 18,
    gpuRenderP95Ms: 20,
    substeps: 2,
    dispatches: 20,
    overloadFrames: 0,
    droppedSimulationSeconds: 0.1,
    simulatedSeconds: 1,
    pressureIterations: 4,
    effectivePressureIterations: 4,
    raySteps: 22,
    effectiveRaySteps: 22,
    renderScale: 0.52,
    effectiveRenderScale: 0.52,
    ...overrides,
  };
}

function report(overrides = {}, reportContext = context) {
  let draft = createPerformanceSession({ nowMs: 1_000 });
  draft = appendPerformanceSessionSample(draft, sample(overrides), 1_100);
  draft = appendPerformanceSessionSample(draft, sample(overrides), 1_600);
  return finishPerformanceSession(draft, 2_000, { context: reportContext });
}

const baseline = report();
const faster = report({
  fps: 60,
  frameCpuMs: 9,
  frameCpuP95Ms: 10,
  simulationCpuMs: 3,
  simulationCpuP95Ms: 4,
  renderCpuMs: 4,
  renderCpuP95Ms: 5,
  gpuComputeMs: 6,
  gpuComputeP95Ms: 7,
  gpuRenderMs: 13,
  gpuRenderP95Ms: 15,
});
const comparison = comparePerformanceSessions(baseline, faster);
assert.equal(comparison.status, 'comparable', 'identical context is comparable');
assert.equal(comparison.verdict, 'improvement', 'faster candidate trend');
const gpuRender = comparison.metrics.find(({ id }) => id === 'gpu-render-p95');
assert.equal(gpuRender.delta, -5, 'absolute delta B - A');
assert.equal(gpuRender.deltaPercent, -25, 'relative delta B vs A');
assert.equal(gpuRender.improvementPercent, 25, 'lower GPU time is improvement');

const mismatchedAdapter = {
  ...faster,
  context: { ...faster.context, adapterKey: 'other-adapter' },
};
const refused = comparePerformanceSessions(baseline, mismatchedAdapter);
assert.equal(refused.status, 'incompatible', 'adapter mismatch is refused');
assert.equal(refused.metrics.length, 0, 'refused comparison exposes no deltas');
assert(refused.issues.some((issue) => /adaptateur/i.test(issue)), 'adapter mismatch reason');

const mismatchedScenario = {
  ...faster,
  context: { ...faster.context, scenarioKey: 'scenario-2' },
};
assert.equal(
  comparePerformanceSessions(baseline, mismatchedScenario).status,
  'incompatible',
  'scene/settings mismatch is refused',
);

const legacy = { ...faster, context: null };
const indicative = comparePerformanceSessions(baseline, legacy);
assert.equal(indicative.status, 'incomplete-context', 'missing enriched context is explicit');
assert(indicative.metrics.length > 0, 'legacy comparison remains indicative');

const mixedBackend = { ...faster, backends: ['volume3d', 'planar2d'] };
assert.equal(
  comparePerformanceSessions(baseline, mixedBackend).status,
  'incompatible',
  'multi-backend sessions are refused',
);

const parsed = parsePerformanceSessionReport(structuredClone(baseline));
assert.equal(parsed.method, baseline.method, 'valid exported report parses');
const cloneSource = structuredClone(baseline);
cloneSource.untrustedTopLevel = 'discarded';
cloneSource.context.untrustedNested = 'discarded';
const cloned = parsePerformanceSessionReport(cloneSource);
assert.notEqual(cloned, cloneSource, 'import creates a new top-level object');
assert.notEqual(cloned.statistics, cloneSource.statistics, 'nested aggregates are cloned');
assert.notEqual(cloned.samples, cloneSource.samples, 'sample array is cloned');
assert(!('untrustedTopLevel' in cloned), 'unknown top-level properties are discarded');
assert(!('untrustedNested' in cloned.context), 'unknown nested properties are discarded');
cloneSource.context.gridKey = 'mutated-after-import';
cloneSource.samples[0].fps = 1;
assert.equal(cloned.context.gridKey, context.gridKey, 'context clone is detached from input');
assert.equal(cloned.samples[0].fps, 50, 'sample clone is detached from input');

const legacyImport = structuredClone(baseline);
delete legacyImport.context;
delete legacyImport.runtimeEvents;
delete legacyImport.timingSamples;
delete legacyImport.timingSummaries;
const parsedLegacy = parsePerformanceSessionReport(legacyImport);
assert.equal(parsedLegacy.context, null, 'missing enriched v1 context remains a supported legacy import');
assert.deepEqual(parsedLegacy.runtimeEvents, [], 'missing later runtime events default to an empty bounded buffer');
assert.deepEqual(parsedLegacy.timingSamples, [], 'missing later timing samples default to an empty bounded buffer');
assert.equal(
  comparePerformanceSessions(parsedLegacy, parsedLegacy).status,
  'incomplete-context',
  'legacy import remains explicitly indicative',
);

assert.throws(
  () => parsePerformanceSessionReport({ ...baseline, method: 'unknown' }),
  /méthode incompatible/i,
  'foreign method rejected',
);
assert.throws(
  () => parsePerformanceSessionReport({ ...baseline, schemaVersion: 2 }),
  /version future/i,
  'future report version rejected explicitly',
);
assert.throws(
  () => parsePerformanceSessionReport({ ...baseline, statistics: { fps: {} } }),
  /agrégats/i,
  'corrupted summaries rejected',
);
assert.throws(
  () => parsePerformanceSessionReport({
    ...baseline,
    statistics: {
      ...baseline.statistics,
      fps: { ...baseline.statistics.fps, mean: Number.NaN },
    },
  }),
  /nombre fini/i,
  'non-finite aggregate rejected',
);
assert.throws(
  () => parsePerformanceSessionReport({
    ...baseline,
    samples: [{ ...baseline.samples[0], fps: Number.POSITIVE_INFINITY }, baseline.samples[1]],
  }),
  /samples\[0\]\.fps/i,
  'non-finite nested sample rejected',
);
assert.throws(
  () => parsePerformanceSessionReport({
    ...baseline,
    context: { ...baseline.context, userAgent: 'x'.repeat(321) },
  }),
  /320 caractères maximum/i,
  'oversized context string rejected',
);

const oversizedSamples = {
  ...baseline,
  totalSampleCount: 601,
  retainedSampleCount: 601,
  samples: Array.from({ length: 601 }, () => baseline.samples[0]),
};
assert.throws(
  () => parsePerformanceSessionReport(oversizedSamples),
  /600 fenêtres maximum/i,
  'sample import is bounded to the canonical 600 windows',
);
assert.throws(
  () => parsePerformanceSessionReport({
    ...baseline,
    runtimeEvents: Array.from({ length: 201 }, (_, id) => ({
      id,
      capturedAt: baseline.generatedAt,
      capturedAtMs: 1_000 + id,
      kind: 'session',
      scope: 'test',
      message: 'test',
      detail: {},
    })),
  }),
  /runtimeEvents.*200 entrées maximum/i,
  'runtime event import is bounded to 200 entries',
);
assert.throws(
  () => parsePerformanceSessionReport({
    ...baseline,
    timingSamples: Array.from({ length: 2_401 }, (_, id) => ({
      capturedAt: baseline.generatedAt,
      capturedAtMs: 1_000 + id,
      scope: 'test',
      durationMs: 1,
    })),
  }),
  /timingSamples.*2400 entrées maximum/i,
  'timing sample import is bounded to 2400 entries',
);
assert.throws(
  () => parsePerformanceSessionReport({
    ...baseline,
    markers: Array.from({ length: 161 }, (_, id) => ({
      capturedAt: baseline.generatedAt,
      elapsedMs: id,
      kind: 'manual',
      label: 'test',
      sampleIndex: 0,
    })),
  }),
  /markers.*160 entrées maximum/i,
  'marker import is bounded to 160 entries',
);
assert.throws(
  () => parsePerformanceSessionReport({
    ...baseline,
    runtimeEvents: [{
      id: 1,
      capturedAt: baseline.generatedAt,
      capturedAtMs: 1_000,
      kind: 'session',
      scope: 'test',
      message: 'test',
      detail: Object.fromEntries(Array.from({ length: 13 }, (_, id) => [`key-${id}`, id])),
    }],
  }),
  /12 propriétés maximum/i,
  'runtime event detail is structurally bounded',
);
assert.throws(
  () => parsePerformanceSessionReport({ ...baseline, timingSamples: [[]] }),
  /timingSamples\[0\].*objet attendu/i,
  'nested arrays are not mistaken for timing records',
);

assert.equal(
  fingerprintPerformanceScenario({ a: 1, b: 'x' }),
  fingerprintPerformanceScenario({ a: 1, b: 'x' }),
  'scenario fingerprint deterministic',
);
assert.notEqual(
  fingerprintPerformanceScenario({ a: 1 }),
  fingerprintPerformanceScenario({ a: 2 }),
  'scenario fingerprint detects changes',
);

const panelSource = await readFile(
  join(root, 'src/components/PerformanceSessionComparisonPanel.tsx'),
  'utf8',
);
for (const token of [
  'usePerformanceComparisonSlots',
  'useLocalPerformanceBaselineLibrary',
  'ComparisonInputs',
  'LocalBaselineLibraryView',
  'ComparisonResultView',
  'baselineLibraryUiReducer',
  'Médianes locales 5×5 ou plus',
  'aria-label="Bibliothèque de baselines locales"',
]) {
  assert(panelSource.includes(token), `comparison panel contract missing ${token}`);
}
assert(!panelSource.includes('setLibraryBusy'), 'library busy state is revision-reduced, not manually toggled');
assert.equal(
  panelSource.match(/finally\s*\{\s*dispatch\(\{ type: 'finish', revision \}\);\s*\}/g)?.length,
  2,
  'both local-library mutation paths release their revision in finally',
);

console.log('[performance-session-comparison:behavior] import, context guards, A/B deltas and revision-safe UI operations verified.');
