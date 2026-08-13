import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

globalThis.GPUBufferUsage = {
  QUERY_RESOLVE: 1,
  COPY_SRC: 2,
  COPY_DST: 4,
  MAP_READ: 8,
};
globalThis.GPUMapMode = { READ: 1 };

const {
  PlanarGpuTimestampSampler,
  sumTimestampPairsMilliseconds,
} = await import('../src/diagnostics/planarGpuTimestampSampler.ts');

assert.equal(sumTimestampPairsMilliseconds(new BigUint64Array([
  1_000_000n,
  4_500_000n,
  10_000_000n,
  12_000_000n,
])), 5.5);

const querySet = { destroyed: false, destroy() { this.destroyed = true; } };
const buffers = [];
const submissions = [];
const makeBuffer = (descriptor) => {
  const data = new ArrayBuffer(descriptor.size);
  if (String(descriptor.label).endsWith('-read')) {
    new BigUint64Array(data).set([1_000_000n, 4_500_000n]);
  }
  const buffer = {
    descriptor,
    data,
    destroyed: false,
    mapped: false,
    async mapAsync() { this.mapped = true; },
    getMappedRange(_offset, byteLength) { return this.data.slice(0, byteLength); },
    unmap() { this.mapped = false; },
    destroy() { this.destroyed = true; },
  };
  buffers.push(buffer);
  return buffer;
};
const createEncoder = () => {
  const passes = [];
  const encoder = {
    passes,
    resolved: null,
    copied: null,
    beginComputePass(descriptor) {
      passes.push(descriptor);
      return { end() {} };
    },
    resolveQuerySet(...args) { this.resolved = args; },
    copyBufferToBuffer(...args) { this.copied = args; },
    finish() { return this; },
  };
  return encoder;
};
const device = {
  createQuerySet() { return querySet; },
  createBuffer: makeBuffer,
  createCommandEncoder: createEncoder,
  queue: { submit(commandBuffers) { submissions.push(commandBuffers); } },
};

const sampler = new PlanarGpuTimestampSampler(device, 0, 100);
assert.equal(sampler.beginFrame(99), false);
assert.equal(sampler.beginFrame(100), true);
const submissionEncoder = createEncoder();
const token = sampler.beginSubmission(submissionEncoder);
sampler.endSubmission(submissionEncoder, token);
assert.equal(token, 0);
assert.equal(submissionEncoder.passes.length, 2);
assert.equal(
  submissionEncoder.passes[0].timestampWrites.beginningOfPassWriteIndex,
  0,
);
assert.equal(submissionEncoder.passes[1].timestampWrites.endOfPassWriteIndex, 1);
const result = sampler.resolveFrame();
assert.ok(result);
assert.equal(await result, 3.5);
assert.equal(submissions.length, 1);
assert.equal(sampler.beginFrame(150), false);
assert.equal(sampler.beginFrame(200), true);
sampler.dispose();
assert.equal(querySet.destroyed, true);
assert.ok(buffers.every((buffer) => buffer.destroyed));

const viewportSource = await readFile(new URL('../src/components/FlameViewport.tsx', import.meta.url), 'utf8');
const solverSource = await readFile(new URL('../src/simulation/FlameMacSolver.ts', import.meta.url), 'utf8');
const hudSource = await readFile(new URL('../src/components/PerformanceHud.tsx', import.meta.url), 'utf8');
assert.match(viewportSource, /trackTimestamp: capabilities\.timestampQuery/);
assert.match(viewportSource, /GPU_TIMESTAMP_RESOLVE_INTERVAL_MS = 500/);
assert.match(viewportSource, /gpuTimestampSampler\?\.beginFrame\(timeMilliseconds\)/);
assert.match(viewportSource, /beginForcedFrame/);
assert.match(viewportSource, /captureGpuPassProfile/);
assert.match(viewportSource, /renderer\.resolveTimestampsAsync\(THREE\.TimestampQuery\.RENDER\)/);
assert.match(solverSource, /gpuTimestampSampler\?\.beginSubmission\(encoder\)/);
assert.match(solverSource, /gpuTimestampSampler\?\.endSubmission\(encoder, timestampStart\)/);
assert.match(solverSource, /runFrame\(/);
assert.match(viewportSource, /sim\.solver\.runFrame\(/);
assert.match(hudSource, /<dt>Frametime rAF<\/dt>[\s\S]*frameIntervalP50Ms[\s\S]*frameIntervalP95Ms/);
assert.match(hudSource, /FT \{formatMs\(slice\.frameIntervalP50Ms \|\| slice\.frameIntervalMs\)\}/);

const expandedHudStart = hudSource.indexOf('function PerformanceHudExpanded');
const sharedGpuRows = hudSource.indexOf('<GpuTimingRows', expandedHudStart);
const volumeOnlyRows = hudSource.indexOf('{isVolume && (', sharedGpuRows);
assert.ok(expandedHudStart >= 0 && sharedGpuRows > expandedHudStart);
assert.ok(
  volumeOnlyRows > sharedGpuRows,
  'les lignes GPU communes doivent précéder les détails spécifiques à Volume3D',
);
assert.match(hudSource, /<dt>GPU compute<\/dt>[\s\S]*gpuComputeP50Ms[\s\S]*gpuComputeP95Ms/);
assert.match(hudSource, /<dt>GPU render<\/dt>[\s\S]*gpuRenderP50Ms[\s\S]*gpuRenderP95Ms/);
assert.match(hudSource, /<dt>Timestamp GPU<\/dt>[\s\S]*gpuTimingSamples/);
assert.match(hudSource, /CPU submission proxy \$\{formatMs\(slice\.simulationCpuMs\)\}/);
assert.match(hudSource, /CPU submission proxy \$\{formatMs\(slice\.renderCpuMs\)\}/);
assert.match(hudSource, /data-timing-source=\{gpuReady \? 'timestamp-query' : 'unavailable'\}/);
assert.match(hudSource, /const gpuReady = slice\.gpuTimingStatus === 'active' && slice\.gpuTimingSamples > 0/);
assert.doesNotMatch(hudSource, /mapAsync|resolveTimestampsAsync|copyBufferToBuffer/);

console.log('[planar-gpu-timing:behavior] query pairs basse fréquence, somme multi-soumission, lifecycle, wiring r185 et parité HUD Planar vérifiés.');
