import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installBenchTrace } from '../../src/core-app/trace.ts';
import { rangeTiming } from '../../src/core-app/traceTiming.ts';
import { stats, correlation, summarize } from './trace-analysis.mjs';

globalThis.document = { hidden: false };
function fixture(supported = true, substeps = 1) {
  let loop, ratio = 1, resolves = 0, paused = false;
  const listeners = new Set(), pendingEntries = { compute: new Map(), render: new Map() };
  const pool = () => ({ timestamps: new Map(), queryOffsets: new Map(), resultBuffer: { data: new ArrayBuffer(0), getMappedRange() { return this.data; } } });
  let lastUid;
  const backend = { trackTimestamp: false,
    timestampQueryPool: { compute: pool(), render: pool() },
    getTimestampUID: () => lastUid };
  const timestamp = (type, uid, ms) => {
    const pool = backend.timestampQueryPool[type];
    pool.queryOffsets.set(uid, pool.queryOffsets.size * 2);
    pendingEntries[type].set(uid, ms);
  };
  const renderer = { backend, info: { frame: 100, compute: { frameCalls: 0 }, render: { frameCalls: 0 } },
    hasFeature: () => supported,
    getPixelRatio: () => ratio, setPixelRatio: (v) => { ratio = v; },
    domElement: { clientWidth: 1280, clientHeight: 900, style: {}, getAttribute: () => null, removeAttribute() {}, setAttribute() {} },
    setAnimationLoop: async (cb) => { loop = cb; },
    compute(nodes) {
      this.info.compute.frameCalls++;
      lastUid = `${Array.isArray(nodes) && !nodes.isComputeNode ? 'r:0' : `c:${this.info.compute.frameCalls}`}:undefined:f${this.info.frame}`;
      if (backend.trackTimestamp) timestamp('compute', backend.getTimestampUID(), Array.isArray(nodes) ? 2 : 0.5);
    },
    async resolveTimestampsAsync(type) {
      assert.equal(backend.trackTimestamp, true);
      resolves++;
      const entries = new Map(pendingEntries[type]);
      pendingEntries[type].clear();
      backend.timestampQueryPool[type].queryOffsets.clear();
      await Promise.resolve();
      const times = new BigUint64Array(entries.size * 2);
      let cursor = 1000000n, i = 0;
      for (const ms of entries.values()) { times[i++] = cursor; cursor += BigInt(ms * 1e6); times[i++] = cursor; }
      backend.timestampQueryPool[type].resultBuffer.data = times.buffer;
      backend.timestampQueryPool[type].resultBuffer.getMappedRange();
      backend.timestampQueryPool[type].timestamps = entries;
      return 999; // Deliberately unrelated: must use UID durations, not this.
    },
  };
  const core = { renderer, renderParams: { raySteps: 96, renderScale: 0.75, bloomStrength: 0.6 },
    qualityState: { raySteps: 96, renderScale: 0.75, pressureCycles: 1, maxSubsteps: 2, ceiling: {} },
    get quality() { return this.qualityState; }, get isPaused() { return paused; },
    setPaused(v) { paused = v; }, setRenderParams(patch) { Object.assign(this.renderParams, patch); },
    volume: { bloomPass: { updateBefore() {}, strength: { value: 0.6 } } },
    onMetrics(cb) { listeners.add(cb); return () => listeners.delete(cb); },
  };
  const run = (t) => {
    renderer.info.frame++;
    renderer.info.compute.frameCalls = renderer.info.render.frameCalls = 0;
    loop?.(t);
  };
  const batch = [{}];
  const callback = () => {
    if (!paused) for (let i = 0; i < substeps; i++) renderer.compute(batch);
    renderer.compute({});
    renderer.info.render.frameCalls = 2;
    if (backend.trackTimestamp) for (let n = 0; n < 2; n++) timestamp('render', `r:${n}:id:f${renderer.info.frame}`, 0.25);
    for (const cb of listeners) cb({ substeps: paused ? 0 : substeps, simulationTime: 5 });
  };
  return { core, renderer, backend, run, callback, resolves: () => resolves };
}

assert.throws(() => installBenchTrace(fixture().core, new URLSearchParams()));
assert.throws(() => installBenchTrace(fixture().core, new URLSearchParams('trace=1&traceRaySteps=NaN')));
const f = fixture(), oldCompute = f.renderer.compute, oldLoop = f.renderer.setAnimationLoop;
const trace = installBenchTrace(f.core, new URLSearchParams('trace=1&traceFreeze=1&traceMaxSubsteps=1'));
await f.renderer.setAnimationLoop(f.callback);
f.run(1000);
assert.equal(f.backend.trackTimestamp, false, 'No timestamps left enabled between frames.');
assert.equal(f.resolves(), 2);
f.run(1510); // A pending resolve suppresses a second sample, even after 500 ms.
assert.equal(f.resolves(), 2);
await trace.snapshot();
f.run(1520);
const raw = await trace.snapshot();
assert.equal(f.resolves(), 4);
assert.deepEqual(raw.gpu.map((s) => [s.computeMs, s.renderMs, s.simulationMs, s.lightMs]), [[2.5, 0.5, 2, 0.5], [2.5, 0.5, 2, 0.5]]);
assert.deepEqual(raw.gpu.map((s) => s.frameId), [1, 3]);
assert.equal(raw.errors.length, 0);
assert.equal(raw.gpu[0].ranges.length, 4, 'Bounds copied from the existing mapping, with no additional resolve.');
const double = fixture(true, 2);
const doubleTrace = installBenchTrace(double.core, new URLSearchParams('trace=1'));
await double.renderer.setAnimationLoop(double.callback);
double.run(1000);
const doubleRaw = await doubleTrace.snapshot();
assert.equal(doubleRaw.errors.length, 0);
assert.equal(doubleRaw.gpu[0].simulationMs, 4, 'Both substeps retain distinct r185 array UIDs.');
doubleTrace.dispose();
assert.deepEqual(rangeTiming([{ uid: 'a', startNs: '0', endNs: '2000000' }, { uid: 'b', startNs: '1000000', endNs: '3000000' },
  { uid: 'c', startNs: '4000000', endNs: '5000000' }]), { unionMs: 4, spanMs: 5 });
assert.throws(() => rangeTiming([{ uid: 'a', startNs: '2', endNs: '1' }]));
assert.equal(raw.frames[0].threeFrame, 101);
f.core.qualityState = { ...f.core.quality, maxSubsteps: 2, raySteps: 48, elapsedMs: 700 };
assert.equal(f.core.quality.maxSubsteps, 1);
assert.equal(f.core.quality.raySteps, 96);
assert.equal(f.core.quality.elapsedMs, 700, 'Governor timing preserved while settings are held.');
globalThis.document.hidden = true;
f.run(2200);
assert.equal(f.resolves(), 4);
globalThis.document.hidden = false;
await trace.reset();
assert.equal((await trace.snapshot()).frames.length, 0);
trace.dispose(); trace.dispose();
assert.equal(f.renderer.compute, oldCompute);
assert.equal(f.renderer.setAnimationLoop, oldLoop);
f.run(3000);
assert.equal(f.resolves(), 4, 'Disposed wrapper must not resolve more timestamps.');

for (const query of ['trace=1&traceGpu=0', 'trace=1']) {
  const f = fixture(query.includes('traceGpu'));
  const t = installBenchTrace(f.core, new URLSearchParams(query));
  await f.renderer.setAnimationLoop(f.callback);
  f.run(1000); f.run(2000);
  assert.equal(f.resolves(), 0, 'Disabled/unsupported timing never reads back.');
  t.dispose();
}
const pausedFixture = fixture();
const pausedTrace = installBenchTrace(pausedFixture.core, new URLSearchParams('trace=1&tracePause=1'));
assert.equal(pausedFixture.core.isPaused, false, 'Common warmup precedes pause.');
await pausedTrace.reset();
assert.equal(pausedFixture.core.isPaused, true);
pausedTrace.dispose();
assert.equal(pausedFixture.core.isPaused, false);
assert.equal(stats([1, 2, 3, 4]).median, 2.5);
assert.equal(stats(Array.from({ length: 20 }, (_, i) => i + 1)).p95, 19);
assert.equal(correlation([1, 2, 3], [2, 4, 6]), 1);
assert.equal(correlation([1, 1, 1], [2, 4, 6]), null);
const summary = summarize({ ...raw, rafTimestampsMs: [1000, 1510, 1520, 1536.7] });
assert.equal(summary.joined[0].nextIntervalMs, 510, 'GPU work of frame N compared with following rAF, not only previous rAF.');
assert.equal(summary.histogram.above39, 1);
const bench = readFileSync(new URL('../../src/core-app/bench.ts', import.meta.url), 'utf8');
assert.match(bench, /if \(query\.get\('trace'\) === '1'\)\s*\{\s*const \{ installBenchTrace \} = await import/);
console.log('trace: PASS (sparse reads, pending/hidden/off/unsupported/dispose, UID frame association, held settings, warmed pause, statistics). CPU doubles only; real GPU campaign separate.');
