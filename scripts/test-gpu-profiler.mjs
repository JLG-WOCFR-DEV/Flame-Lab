import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  createGpuResourceTelemetryTracker,
  MAX_GPU_RESOURCE_EVENTS,
} from '../src/diagnostics/gpuResourceTelemetry.ts';
import {
  GPU_COMPUTE_GROUP_IDS,
  GPU_PASS_PROFILE_METHOD,
  GPU_PASS_PROFILE_SCHEMA_VERSION,
  aggregateGpuPassProfileSamples,
  buildGpuPassProfileReport,
  clampGpuPassSampleCount,
  enrichGpuPassTimingGroups,
  formatGpuPassProfileExport,
  getThreeTimestampBackend,
  gpuPassProfileFileName,
  medianFinite,
  readCapturedComputeGroups,
  tagTimestampedComputeGroup,
} from '../src/diagnostics/gpuPassProfiler.ts';

const MiB = 1024 * 1024;
const tracker = createGpuResourceTelemetryTracker();
let snapshot = tracker.observe({
  renderTargets: 2,
  textures: 5,
  texturesSize: 24 * MiB,
  storageAttributes: 3,
  storageAttributesSize: 6 * MiB,
  uniformBuffers: 2,
  uniformBuffersSize: 1 * MiB,
  total: 34 * MiB,
}, 'initialisation');
assert.equal(snapshot.activeRenderTargets, 2);
assert.equal(snapshot.activeTextures, 5);
assert.equal(snapshot.activeBuffers, 5);
assert.equal(snapshot.observedCreates, 12);
assert.equal(snapshot.peakTotalMiB, 34);

tracker.recordResize('viewport 800×600 → 1200×900');
snapshot = tracker.observe({
  renderTargets: 3,
  textures: 7,
  texturesSize: 42 * MiB,
  storageAttributes: 3,
  storageAttributesSize: 6 * MiB,
  uniformBuffers: 2,
  uniformBuffersSize: 1 * MiB,
  total: 52 * MiB,
}, 'resize viewport');
assert.equal(snapshot.resizeRequests, 1);
assert.equal(snapshot.observedCreates, 15);
assert.equal(snapshot.peakRenderTargets, 3);

snapshot = tracker.observe({
  renderTargets: 0,
  textures: 0,
  storageAttributes: 0,
  uniformBuffers: 0,
  total: 0,
}, 'teardown');
assert.equal(snapshot.observedDestroys, 15);
assert.equal(snapshot.activeRenderTargets, 0);

for (let index = 0; index < MAX_GPU_RESOURCE_EVENTS + 5; index += 1) {
  tracker.recordResize(`resize-${index}`);
}
assert.equal(tracker.snapshot().recentEvents.length, MAX_GPU_RESOURCE_EVENTS);
assert.equal(tracker.snapshot().recentEvents.at(-1)?.reason, `resize-${MAX_GPU_RESOURCE_EVENTS + 4}`);

const computeGroup = tagTimestampedComputeGroup([{ name: 'a' }, { name: 'b' }], 9_100_002);
assert.equal(Array.isArray(computeGroup), true);
assert.equal(computeGroup.isComputeNode, true);
assert.equal(computeGroup.id, 9_100_002);
assert.deepEqual(Object.keys(computeGroup), ['0', '1']);

assert.equal(GPU_COMPUTE_GROUP_IDS.occupancy, 9_100_006);
assert.notEqual(GPU_COMPUTE_GROUP_IDS.occupancy, GPU_COMPUTE_GROUP_IDS.simulation);
assert.equal(GPU_PASS_PROFILE_SCHEMA_VERSION, 2);
assert.equal(GPU_PASS_PROFILE_METHOD, 'three-r185-compute-group-capture-v2');
assert.equal(clampGpuPassSampleCount(3), 3);
assert.equal(clampGpuPassSampleCount(99), 5);
assert.equal(clampGpuPassSampleCount(0), 1);
assert.equal(medianFinite([3, 1, 2]), 2);
assert.equal(medianFinite([4, 1]), 2.5);

const durations = new Map([
  ['c:1:9100002:f7', 1.25],
  ['c:2:9100003:f7', 3.5],
  ['c:4:9100006:f7', 0.4],
]);
const fakeBackend = {
  getTimestampUID: () => 'c:1:9100002:f7',
  hasTimestampQuery: (uid) => durations.has(uid),
  getTimestamp: (uid) => durations.get(uid),
};
assert.equal(getThreeTimestampBackend({ backend: fakeBackend }), fakeBackend);
assert.equal(getThreeTimestampBackend({ backend: {} }), null);

const resolved = readCapturedComputeGroups(fakeBackend, [
  { id: 'advection', label: 'Advection', dispatches: 3, timestampUid: 'c:1:9100002:f7' },
  { id: 'pressure', label: 'Pression', dispatches: 32, timestampUid: 'c:2:9100003:f7' },
  { id: 'emission', label: 'Émission', dispatches: 2, timestampUid: 'c:3:9100005:f7' },
  { id: 'occupancy', label: 'Coarse density occupancy', dispatches: 1, timestampUid: 'c:4:9100006:f7' },
]);
assert.deepEqual(resolved.groups.map((group) => group.durationMs), [1.25, 3.5, 0.4]);
assert.equal(resolved.warnings.length, 1);

const enriched = enrichGpuPassTimingGroups(resolved.groups);
assert.equal(enriched.length, 3);
const pressureShare = enriched.find((group) => group.id === 'pressure')?.shareOfCaptured;
assert.ok(pressureShare != null && pressureShare > 0.6);
assert.ok(Math.abs(enriched.reduce((sum, group) => sum + group.shareOfCaptured, 0) - 1) < 1e-9);
assert.equal(enriched.find((group) => group.id === 'advection')?.msPerDispatch, 1.25 / 3);

const report = buildGpuPassProfileReport({
  captureMode: 'single',
  sampleCount: 1,
  capturedSimulationTime: 1.25,
  totalComputeMs: 12,
  totalRenderMs: 8,
  groups: resolved.groups,
  context: {
    quality: 'balanced',
    grid: [96, 96, 128],
    pressureIterations: 8,
    effectivePressureIterations: 6,
    substepsInFrame: 2,
    hybridMode: 'gpu-compute',
    hybridQualityRetention: 0.85,
    emissionEnabled: true,
    emittedSampleWork: 1200,
    activeEmitterSlots: 1,
    raySteps: 28,
    effectiveRaySteps: 22,
    renderScale: 0.7,
    effectiveRenderScale: 0.62,
    canvasWidth: 1280,
    canvasHeight: 720,
    pixelRatio: 2,
    adapterVendor: 'apple',
    adapterArchitecture: 'metal-3',
    adapterDevice: null,
  },
  extraWarnings: resolved.warnings,
});
assert.equal(report.schemaVersion, 2);
assert.equal(report.method, GPU_PASS_PROFILE_METHOD);
assert.equal(report.bottleneckGroupId, 'pressure');
assert.equal(report.capturedGroupMs, 5.15);
assert.equal(report.frameResidualComputeMs, 12 - 5.15);
assert.ok(report.substepShareOfFrameCompute != null);
assert.ok(report.substepShareOfFrameCompute < 0.5);
assert.equal(report.context?.quality, 'balanced');
assert.equal(report.interpretation.multiSampleMedian, false);
assert.ok(report.warnings.some((warning) => warning.includes('frameResidualComputeMs')));

const sampleA = buildGpuPassProfileReport({
  capturedSimulationTime: 1,
  totalComputeMs: 10,
  totalRenderMs: 7,
  groups: [
    { id: 'advection', label: 'Advection', dispatches: 3, durationMs: 1.0 },
    { id: 'pressure', label: 'Pression', dispatches: 8, durationMs: 4.0 },
  ],
});
const sampleB = buildGpuPassProfileReport({
  capturedSimulationTime: 1.02,
  totalComputeMs: 14,
  totalRenderMs: 9,
  groups: [
    { id: 'advection', label: 'Advection', dispatches: 3, durationMs: 1.5 },
    { id: 'pressure', label: 'Pression', dispatches: 8, durationMs: 5.0 },
    { id: 'occupancy', label: 'Occupancy', dispatches: 1, durationMs: 0.2 },
  ],
});
const sampleC = buildGpuPassProfileReport({
  capturedSimulationTime: 1.04,
  totalComputeMs: 11,
  totalRenderMs: 8,
  groups: [
    { id: 'advection', label: 'Advection', dispatches: 3, durationMs: 1.2 },
    { id: 'pressure', label: 'Pression', dispatches: 8, durationMs: 4.5 },
  ],
});
const medianReport = aggregateGpuPassProfileSamples([sampleA, sampleB, sampleC]);
assert.equal(medianReport.captureMode, 'multi-sample-median');
assert.equal(medianReport.sampleCount, 3);
assert.equal(medianReport.interpretation.multiSampleMedian, true);
assert.equal(medianReport.totalComputeMs, 11);
assert.equal(
  medianReport.groups.find((group) => group.id === 'advection')?.durationMs,
  1.2,
);
assert.equal(
  medianReport.groups.find((group) => group.id === 'pressure')?.durationMs,
  4.5,
);
const occupancy = medianReport.groups.find((group) => group.id === 'occupancy');
assert.equal(occupancy?.durationMs, medianFinite([0, 0.2, 0]));
assert.ok((occupancy?.sampleSpreadMs ?? 0) >= 0.2);
assert.equal(medianReport.bottleneckGroupId, 'pressure');

const exportText = formatGpuPassProfileExport(medianReport);
assert.match(exportText, /"schemaVersion": 2/);
assert.match(gpuPassProfileFileName(medianReport), /flame-lab-gpu-pass-median3-/);

const engineSource = await readFile(new URL('../src/volume/VolumeFireEngine.ts', import.meta.url), 'utf8');
assert.match(engineSource, /GPU_COMPUTE_GROUP_IDS\.occupancy/);
assert.match(engineSource, /buildGpuPassProfileReport/);
assert.match(engineSource, /aggregateGpuPassProfileSamples/);
assert.match(engineSource, /captureGpuPassProfileMedian/);
assert.doesNotMatch(engineSource, /timestampId: GPU_COMPUTE_GROUP_IDS\.simulation,\s*\n\s*nodes: this\.downsampleCoarseDensityPass/);

const panelSource = await readFile(
  new URL('../src/components/PerformanceGpuDiagnosticsPanel.tsx', import.meta.url),
  'utf8',
);
assert.match(panelSource, /Médiane ×/);
assert.match(panelSource, /perf-gpu__bar/);
assert.match(panelSource, /frameResidualComputeMs/);
assert.match(panelSource, /Exporter JSON/);

const rendererSource = await readFile(
  new URL('../node_modules/three/src/renderers/common/Renderer.js', import.meta.url),
  'utf8',
);
const backendSource = await readFile(
  new URL('../node_modules/three/src/renderers/common/Backend.js', import.meta.url),
  'utf8',
);
assert.match(rendererSource, /backend\.updateTimeStampUID\( computeNodes \)/);
assert.match(rendererSource, /resolveTimestampsAsync\( type = 'render' \)/);
assert.match(backendSource, /abstractRenderContext\.isComputeNode === true/);
assert.match(backendSource, /hasTimestampQuery\( uid \)/);
assert.match(backendSource, /getTimestamp\( uid \)/);

console.log('[gpu-profiler:behavior] v2 shares/residual/median/occupancy id, registre et contrats r185 vérifiés.');
