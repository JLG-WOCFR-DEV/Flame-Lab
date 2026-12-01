import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installBenchTrace } from '../../src/core-app/trace.ts';
import { gpuSample } from '../../src/core-app/traceSamples.ts';
import { rangeTiming } from '../../src/core-app/traceTiming.ts';
import { computeSection } from '../../src/core-app/traceTsl.ts';
import { stats, correlation, summarize } from './trace-analysis.mjs';
import { frameBudget, roundOrder, summarizeBudget, waitForCampaignLock, withTimeout } from './render-budget-analysis.mjs';
import { installPageHarness } from './render-budget-harness.mjs';

globalThis.document = { hidden: false };
globalThis.window = { devicePixelRatio: 1 };
globalThis.GPUBufferUsage = { QUERY_RESOLVE: 1, COPY_SRC: 2, MAP_READ: 4, COPY_DST: 8 };
globalThis.GPUMapMode = { READ: 1 };
let maps = 0, resolves = 0;
globalThis.GPUBuffer = class {
  constructor({ size }) { this.data = new ArrayBuffer(size); }
  async mapAsync() { maps++; }
  getMappedRange(offset = 0, size = this.data.byteLength) { return this.data.slice(offset, offset + size); }
  unmap() {} destroy() {}
};
const canvas = () => ({ width: 1280, height: 900, clientWidth: 1280, clientHeight: 900, style: {},
  getAttribute: () => null, removeAttribute() {}, setAttribute() {} });
function fixture(engineId, supported = true, steps = 2) {
  let tick = 1000000n, active = -1, nativeRanges = [], paused = false, time = 5;
  const device = { features: new Set(supported ? ['timestamp-query'] : []),
    queue: { submit() {}, async onSubmittedWorkDone() {} },
    createBuffer: d => new GPUBuffer(d),
    createQuerySet: ({ count }) => ({ ticks: Array(count).fill(0n), destroy() {} }),
    createCommandEncoder() {
      const pass = (d = {}) => {
        if (d.timestampWrites) {
          const { querySet, beginningOfPassWriteIndex: a, endOfPassWriteIndex: b } = d.timestampWrites;
          querySet.ticks[a] = tick; tick += 1000000n; querySet.ticks[b] = tick;
        }
        return { end() {} };
      };
      return { beginComputePass: pass, beginRenderPass: pass,
        resolveQuerySet(q, start, count, target, at) { resolves++; new BigUint64Array(target.data, at, count).set(q.ticks.slice(start, start + count)); },
        copyBufferToBuffer(src, a, dst, b, size) { new Uint8Array(dst.data, b, size).set(new Uint8Array(src.data, a, size)); }, finish() {} };
    },
  };
  const listeners = new Set();
  const core = { engineId, canvas: canvas(), framingOffset: 0, scene: { name: 'scene' }, volume: { volumeScene: { name: 'volume' } },
    camera: { aspect: 1 }, setFramingOffset(value) { this.framingOffset = value; }, getCameraPose: () => ({ position: [1,1,1], target: [0,0,0], fov: 40 }),
    renderParams: { raySteps: 96, renderScale: 0.5, bloomStrength: 0.45 },
    qualityState: { raySteps: 96, renderScale: 0.5, pressureCycles: 1, maxSubsteps: 2, ceiling: {} },
    get quality() { return this.qualityState; }, get isPaused() { return paused; },
    setPaused(v) { paused = v; }, setRenderParams(p) { Object.assign(this.renderParams, p); },
    onMetrics(cb) { listeners.add(cb); return () => listeners.delete(cb); },
    frame() {
      if (!paused) for (let i = 0; i < steps; i++) { this.renderer.compute([{}]); time += 1 / 60; }
      this.renderer.compute({});
      // C125: the decor light field is one array of passes, like a solver step, but it is light:
      // it runs on paused frames too (TSL engine only).
      if (engineId === 'tsl') this.renderer.compute(['emission', 'clusters', 'lights', 'visibility', 'irradiance'].map((name) => ({ name: `core/decor-${name}` })));
      for (const object of [this.scene, this.volume.volumeScene, { name: 'core/temporal-volume' }, { name: 'Bloom [ High Pass ]' }, { name: 'output' }]) this.renderer.render(object);
      for (const cb of listeners) cb({ substeps: paused ? 0 : steps, simulationTime: time });
    },
  };
  const nativePass = (section, kind) => {
    if (active < 0) return;
    nativeRanges.push({ frameIndex: active, section, kind, uid: `${section}:${nativeRanges.length}`, startNs: String(tick), endNs: String(tick + 1000000n) }); tick += 1000000n;
  };
  core.renderer = { backend: { device, trackTimestamp: false },
    setPixelRatio() {}, setSize() {},
    compute(nodes) { device.createCommandEncoder().beginComputePass({}).end(); nativePass(Array.isArray(nodes) ? 'simulation' : 'light', 'compute'); },
    render(object) { device.createCommandEncoder().beginRenderPass({ colorAttachments: [] }).end();
      nativePass(object === core.scene ? 'scene' : object === core.volume.volumeScene ? 'raymarch' : object.name.startsWith('Bloom') ? 'bloom' : object.name.startsWith('core/temporal') ? 'temporal' : 'composition', 'render'); },
  };
  if (engineId === 'wasm') core.diagnostics = { supported, reset() { nativeRanges = []; }, beginFrame(i) { active = i; }, endFrame() { active = -1; },
    async read() { await new GPUBuffer({size: 8}).mapAsync(); return nativeRanges; }, resize() {}, dispose() {} };
  return core;
}
assert.throws(() => installBenchTrace(fixture('tsl'), new URLSearchParams()));
assert.throws(() => installBenchTrace(fixture('wasm'), new URLSearchParams('trace=1&traceRaySteps=NaN')));
// C83: the governor caps an unheld march at 128 steps. 129–256 are honoured only held
// (traceFreeze=1), and the conditions publish the requested and the effective budgets.
{
  const governed = () => {
    const core = fixture('tsl');
    core.setRenderParams = function (p) {
      Object.assign(this.renderParams, p);
      if (p.raySteps !== undefined) {
        this.qualityState = { ...this.qualityState, raySteps: Math.min(128, p.raySteps), ceiling: { detailOctaves: 2 } };
        this.renderParams.raySteps = this.qualityState.raySteps;
      }
    };
    return core;
  };
  for (const steps of [128, 192, 256]) {
    const core = governed(), trace = installBenchTrace(core, new URLSearchParams(`trace=1&traceFreeze=1&traceRaySteps=${steps}`));
    assert.equal(trace.conditions.raySteps, steps);
    assert.equal(trace.conditions.effectiveRaySteps, steps, `${steps} pas tenus sous gel`);
    assert.equal(core.quality.raySteps, steps);
    assert.equal(core.quality.detailOctaves, 2, 'octaves held at the requested ceiling');
    trace.dispose();
  }
  const unheld = installBenchTrace(governed(), new URLSearchParams('trace=1&traceRaySteps=128'));
  assert.equal(unheld.conditions.effectiveRaySteps, 128); unheld.dispose();
  for (const steps of [129, 192, 256]) {
    assert.throws(() => installBenchTrace(governed(), new URLSearchParams(`trace=1&traceRaySteps=${steps}`)), /exige traceFreeze=1/);
  }
  assert.throws(() => installBenchTrace(governed(), new URLSearchParams('trace=1&traceFreeze=1&traceRaySteps=257')), /hors bornes/);
}
// C83 review: the render-budget total is the union of nested/overlapping passes.
{
  const ns = (ms) => String(BigInt(Math.round(ms * 1e6)));
  const r = (uid, start, end, extra = {}) => ({ uid, startNs: ns(start), endNs: ns(end), ...extra });
  const nested = frameBudget([r('render:0', 0, 10), r('render:1', 2, 5)]);
  assert.equal(nested.unionMs, 10, 'outer [0,10] + inner [2,5] is 10 ms, not 3 + 5 = 8');
  assert.equal(nested.sumMs, 13);
  assert.equal(frameBudget([r('c:0', 0, 3), r('c:1', 5, 6)]).unionMs, 4);
  assert.equal(frameBudget([r('c:0', 0, 4), r('c:1', 3, 7), r('c:2', 6, 8)]).unionMs, 8);
  const ranges = [
    r('raymarch:1', 2, 9, { frameIndex: 0, kind: 'render', section: 'raymarch' }), r('composition:0', 0, 10, { frameIndex: 0, kind: 'render', section: 'composition' }),
    r('simulation:2', 11, 14, { frameIndex: 0, kind: 'compute', section: 'simulation' }),
    r('raymarch:4', 102, 107, { frameIndex: 1, kind: 'render', section: 'raymarch' }), r('composition:3', 100, 110, { frameIndex: 1, kind: 'render', section: 'composition' }),
    r('simulation:5', 111, 113, { frameIndex: 1, kind: 'compute', section: 'simulation' }),
  ];
  const calls = [0, 1].flatMap((f) => [{ f, kind: 'render', label: 'Render Pipeline' }, { f, kind: 'render', label: 'Scene' }, { f, kind: 'compute', label: 'array[49]' }]);
  const summary = summarizeBudget(ranges, calls);
  assert.equal(summary.frames, 2); assert.equal(summary.mismatches, 0);
  assert.deepEqual([summary.unionMedianMs, summary.marchMedianMs], [13, 7]);
  assert.equal(summary.durationMedianByLabel['composition/Render Pipeline'], 10);
  assert.deepEqual(roundOrder(['base', 'a', 'b'], 0), ['base', 'a', 'b']);
  assert.deepEqual(roundOrder(['base', 'a', 'b'], 1), ['b', 'a', 'base'], 'B/A: the witness goes last');
  await assert.rejects(withTimeout(new Promise(() => {}), 10, 'bloquée'), /bloquée/);
  assert.equal(await withTimeout(Promise.resolve(3), 1000, 'x'), 3);
}
// C83 second review: the budget harness never lets the field advance between the warm-up,
// the field hash and the window, nor after it. CPU double of the studio frame loop: a
// free-running frame takes up to two steps; the display keeps calling frame() during the
// asynchronous field and timestamp reads (on 75c122e the window then opened at step 32 or 34
// after a hash taken at step 30, and covered 121 to 139 steps for 120 recorded).
{
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const params = { raySteps: 128, renderScale: 1, lightSteps: 28, fireGlow: 1, multiScatter: 1, detailOctaves: 2, floorShadow: 1, sharpen: 0.3,
    emptySpaceSkip: 1, lightUpdateStride: 1 };
  const solver = { maccormack: true, pressureCycles: 2, simulationTime: 0, grid: { dims: [8, 8, 8] } };
  const core = {
    renderer: { compute() {}, render() {} }, canvas: { width: 1280, height: 900 }, renderProfile: 'ultra', presetId: 'bois', gridTier: 'M',
    isRunning: true, deviceLost: false, accumulator: 0, lastTime: 0,
    qualityState: { raySteps: 128, renderScale: 1, pressureCycles: 2, maxSubsteps: 2, detailOctaves: 2, ceiling: {} },
    get quality() { return this.qualityState; },
    volume: { params: { ...params }, setParams(p) { Object.assign(this.params, p); },
      bloomPass: { scale: 0.5, getResolutionScale() { return this.scale; } }, setBloomScale(scale) { this.bloomPass.scale = scale; } },
    solver, solverForTools: solver,
    resetSimulation() { solver.simulationTime = 0; this.accumulator = 0; },
    frame(t) {
      const interval = Math.min(0.1, (t - this.lastTime) / 1000); this.lastTime = t;
      if (this.stallOnce) { this.stallOnce = false; return; } // a stalled frame: no step
      this.qualityState = this.qualityState;
      this.accumulator += interval;
      for (let n = 0; this.accumulator >= 1 / 60 && n < this.qualityState.maxSubsteps; n++) { solver.simulationTime += 1 / 60; this.accumulator -= 1 / 60; }
      if (this.accumulator >= 1 / 60) this.accumulator %= 1 / 60;
    },
  };
  const field = () => new Uint8Array(64).fill(Math.round(solver.simulationTime * 60) % 251);
  const diag = { supported: true, beginFrame() {}, endFrame() {}, reset() {},
    async readField() { await sleep(30); return { scalars: field() }; }, async read() { await sleep(30); return []; } };
  const previousWindow = globalThis.window, previousDocument = globalThis.document;
  globalThis.window = { __FLAME_CORE__: core }; globalThis.document = { visibilityState: 'visible' };
  let now = 0, pumping = true;
  const pump = (async () => { while (pumping) { core.frame(now += 1000 / 30); await sleep(1); } })();
  try {
    const meta = await installPageHarness(0.75, { diag });
    assert.equal(meta.supported, true);
    const runs = [];
    for (const v of [{}, { solver: { pressureCycles: 1 } }, { render: { detailOctaves: 1 } }, { bloomScale: 0.5 }]) {
      await sleep(20); // free-running frames between windows
      runs.push(await window.__C83__.run({ v, frames: 40, warm: 30 }));
    }
    for (const run of runs) {
      assert.deepEqual(run.steps, { warm: 30, start: 30, end: 70, afterRead: 70 }, 'window opens at the hashed step and nothing advances after it');
      assert.equal(run.field.steps, 30);
      assert.ok(run.substeps.length === 40 && run.substeps.every((n) => n === 1));
      assert.equal(run.simulationTime * 60, 70);
    }
    assert.equal(new Set(runs.map((run) => run.field.hash)).size, 1, 'same field for every variant');
    // Parameters are read inside the window, before the solver and look are restored.
    assert.deepEqual([runs[0].solver.pressureCycles, runs[1].solver.pressureCycles, runs[2].solver.pressureCycles], [2, 1, 2]);
    assert.deepEqual([runs[0].params.detailOctaves, runs[2].params.detailOctaves], [2, 1]);
    assert.deepEqual([core.solver.pressureCycles, core.volume.params.detailOctaves], [2, 2], 'restored after the window');
    // C83 third review: the bloom resolution is part of the effective settings (variant bloom50).
    assert.deepEqual(runs.map((run) => run.bloomScale), [0.75, 0.75, 0.75, 0.5], 'bloom scale published from the window');
    assert.equal(core.volume.bloomPass.getResolutionScale(), 0.75, 'bloom scale restored after the window');
    // Held between windows: no frame advances the field.
    const held = solver.simulationTime;
    await sleep(40);
    assert.equal(solver.simulationTime, held);
    // A divergence rejects the window: a frame that takes no step, a field that moves while hashed.
    core.stallOnce = false;
    diag.reset = () => { core.stallOnce = true; };
    await assert.rejects(window.__C83__.run({ v: {}, frames: 40, warm: 30 }), /Divergence : fenêtre close au pas 69 au lieu de 70/);
    diag.reset = () => {};
    const stepNow = diag.readField;
    diag.readField = async () => { solver.simulationTime += 1 / 60; return stepNow(); };
    await assert.rejects(window.__C83__.run({ v: {}, frames: 40, warm: 30 }), /Divergence : le champ a avancé/);
    diag.readField = stepNow;
  } finally {
    pumping = false; await pump;
    globalThis.window = previousWindow; globalThis.document = previousDocument;
  }
}
// The lock wait is bounded with a clear message; other lock errors pass through.
{
  let tries = 0;
  const busy = async () => { tries += 1; throw new Error('Campagne GPU déjà active : autre (pid 1).'); };
  await assert.rejects(waitForCampaignLock(busy, { timeoutMs: 30, pollMs: 10 }), /Verrou GPU toujours tenu après 0 s : campagne abandonnée/);
  assert.ok(tries >= 2);
  await assert.rejects(waitForCampaignLock(async () => { throw new Error('EACCES'); }, { timeoutMs: 1000, pollMs: 10 }), /EACCES/);
  let free = 0;
  assert.equal(await waitForCampaignLock(async () => { if (free++ < 2) throw new Error('Campagne GPU déjà active'); return 'release'; }, { timeoutMs: 1000, pollMs: 5 }), 'release');
}
// C125: section of a compute submission. Solver steps are arrays of passes; the light volume and
// the occupancy are single passes; the decor light field is an array of `core/decor-*` passes.
{
  const decor = ['emission', 'clusters', 'lights', 'visibility', 'irradiance'].map((name) => ({ name: `core/decor-${name}` }));
  assert.equal(computeSection(decor), 'light');
  assert.equal(computeSection({ name: 'core/light-volume' }), 'light');
  assert.equal(computeSection([{ name: 'core/advect' }, { name: 'core/pressure' }]), 'simulation');
  assert.equal(computeSection([{}]), 'simulation');
  assert.equal(computeSection([]), 'simulation');
  // A mixed array is not the field: never hide solver work under light.
  assert.equal(computeSection([...decor, { name: 'core/advect' }]), 'simulation');
  assert.equal(computeSection([null, undefined]), 'simulation');
}
let raw;
for (const engine of ['tsl', 'wasm']) {
  const core = fixture(engine), original = core.frame;
  const trace = installBenchTrace(core, new URLSearchParams('trace=1&traceFreeze=1&traceMaxSubsteps=1'));
  assert.equal(trace.conditions.engine, engine);
  core.frame(0); assert.equal((await trace.snapshot()).frames.length, 0, 'No implicit window');
  const before = maps, beforeResolves = resolves;
  await trace.reset();
  core.frame(1000); core.frame(1017);
  assert.equal(maps, before); assert.equal(resolves, beforeResolves, 'No resolve while rendering');
  const reading = trace.snapshot();
  await assert.rejects(trace.reset(), /en cours/);
  raw = await reading;
  assert.equal(raw.frames.length, 2); assert.equal(raw.gpu.length, 2); assert.deepEqual(raw.errors, []);
  assert.equal(raw.gpu[0].simulationMs, 2, 'Both substeps retained');
  for (const s of Object.values(raw.gpu[0].sections)) assert.equal(s.status, 'present');
  assert.equal(raw.readbacks.outsideSnapshot, 0); assert.equal(raw.readbacks.snapshot, 1);
  assert.deepEqual(await trace.snapshot(), raw, 'Repeated snapshot never maps twice');
  core.qualityState = { ...core.quality, maxSubsteps: 2, raySteps: 48, elapsedMs: 700 };
  assert.equal(core.quality.maxSubsteps, 1); assert.equal(core.quality.raySteps, 96); assert.equal(core.quality.elapsedMs, 700);
  await trace.reset(); core.setPaused(true); core.frame(2000);
  const paused = await trace.snapshot();
  assert.deepEqual(paused.gpu[0].sections.simulation, {status:'absent', ms:null});
  assert.equal(paused.gpu[0].simulationMs, null);
  // C125: a paused frame still refreshes the decor light; that time is light, never simulation.
  assert.deepEqual(paused.gpu[0].compute.map((pass) => pass.name), engine === 'tsl' ? ['light', 'light'] : ['light']);
  assert.equal(paused.gpu[0].lightMs, engine === 'tsl' ? 2 : 1);
  await trace.reset(); document.hidden = true; core.frame(3000); document.hidden = false;
  assert.match((await trace.snapshot()).errors[0], /masqué/);
  await trace.reset();
  for (let i = 0; i <= trace.conditions.maxFrames; i++) core.frame(4000 + i * 17);
  const bounded = await trace.snapshot();
  assert.equal(bounded.frames.length, 600); assert.equal(bounded.gpu.length, 600);
  assert.equal(bounded.droppedRecords, 1); assert.deepEqual(bounded.errors, []);
  trace.dispose(); trace.dispose(); assert.equal(core.frame, original);
  for (const [supported, requested] of [[false,true],[true,false]]) {
    const f = fixture(engine, supported), t = installBenchTrace(f, new URLSearchParams(`trace=1&traceGpu=${requested ? 1 : 0}`));
    const n = maps; await t.reset(); f.frame(4000); const r = await t.snapshot();
    assert.equal(maps, n); assert.deepEqual(r.gpu, []); assert.equal(t.conditions.gpuSupported, supported);
    await t.reset(); f.frame(4017); assert.equal((await t.snapshot()).frames.length, 1);
    assert.equal(maps, n); t.dispose();
  }
}
const overlap = [{ uid:'a', startNs:'1000000', endNs:'3000000' }, { uid:'b', startNs:'2000000', endNs:'4000000' }, { uid:'c', startNs:'5000000', endNs:'6000000' }];
assert.deepEqual(rangeTiming(overlap), {unionMs:4,spanMs:5});
const s = gpuSample(raw.frames[0], overlap.map(r => ({...r, frameIndex:0, section:'bloom', kind:'render'})), 42);
assert.equal(s.totalMs,4); assert.equal(s.renderPassSumMs,5); assert.equal(s.sections.scene.ms,null);
assert.throws(() => gpuSample(raw.frames[0],[{...overlap[0],section:'scene',kind:'render',startNs:'0'}],42),/invalides/);
assert.equal(stats([1,2,3,4]).median,2.5); assert.equal(correlation([1,2,3],[2,4,6]),1);
assert.equal(summarize({...raw,rafTimestampsMs:[1000,1017,1034]}).joined.length,2);
const wasm = readFileSync('crates/flame-wasm/src/engine.rs','utf8');
assert.ok(wasm.indexOf('timestamps.resolve(') > wasm.indexOf('pub fn trace_read('));
assert.doesNotMatch(wasm.slice(wasm.indexOf('pub fn render('),wasm.indexOf('pub fn trace_supported(')), /map_async|resolve_query_set/);
console.log('trace: PASS — TSL and wasm CPU doubles, explicit windows, both substeps, absent sections, union, no frame resolve/map, repeated snapshot, disposal.');
