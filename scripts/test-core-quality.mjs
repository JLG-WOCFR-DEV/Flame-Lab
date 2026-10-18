// C1: pure frame governor + startup orchestration/lifecycle (no GPU claims).
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { FlameCore } from '../src/core/FlameCore.ts';
import { FlameSolver } from '../src/core/sim/FlameSolver.ts';
import { FlameVolumeRenderer } from '../src/core/render/FlameVolumeRenderer.ts';
import { createGridSpec, GRID_TIERS } from '../src/core/sim/gridSpec.ts';
import { createQualityState, resetQualityTiming, updateQuality } from '../src/core/quality.ts';
import { getPreset } from '../src/core/presets.ts';
import { createToolSession } from '../src/core/tools.ts';

const series = (ms, duration) => Array.from({ length: Math.ceil(duration / ms) }, () => ms);
const settings = ({ raySteps, renderScale, pressureCycles, maxSubsteps }) => ({ raySteps, renderScale, pressureCycles, maxSubsteps });
const initial = createQualityState('M', { raySteps: 128, renderScale: 1, pressureCycles: 2 });

// Stable refresh, including 120 Hz, keeps the recipe ceilings unchanged.
for (const ms of [1000 / 60, 1000 / 120]) {
  const state = updateQuality(initial, series(ms, 12000));
  assert.deepEqual(settings(state), settings(initial));
  assert.equal(state.suggestedTier, null);
  assert.ok(state.samples.length <= 512);
}
// Short stalls and the neutral band cannot change quality or flap it.
assert.deepEqual(settings(updateQuality(initial, series(35, 1990))), settings(initial));
let neutral = updateQuality(initial, series(17.6, 15000));
assert.deepEqual(settings(neutral), settings(initial));
let burst = initial;
for (let i = 0; i < 12; i++) {
  burst = updateQuality(burst, [...series(35, 700), ...series(1000 / 60, 1500)]);
}
assert.deepEqual(settings(burst), settings(initial), 'intermittent slow bursts never meet hysteresis');
// A median alone hides one missed refresh out of three (60/60/30 Hz).
// The mean frame budget must still lower quality after sustained jank.
const missedRefreshes = Array.from({ length: 240 }, (_, i) => i % 3 === 2 ? 1000 / 30 : 1000 / 60);
assert.equal(updateQuality(initial, missedRefreshes).maxSubsteps, 1, 'regular missed refreshes consume the frame budget');

// Sustained overload first drops the catch-up double step (anti 30 fps
// lock), then saves dispatches, then pixels, then ray samples.
const degraded = updateQuality(initial, series(30, 2600));
assert.equal(degraded.maxSubsteps, 1);
assert.equal(degraded.pressureCycles, 2);
assert.equal(degraded.renderScale, 1);
const degradedTwice = updateQuality(degraded, series(30, 2600));
assert.equal(degradedTwice.pressureCycles, 1);
assert.equal(degradedTwice.maxSubsteps, 1);
const frozen = structuredClone(initial);
assert.deepEqual(updateQuality(initial, [30, 30]), updateQuality(updateQuality(initial, [30]), [30]));
assert.deepEqual(initial, frozen, 'input state is immutable');
const input = Object.freeze(series(30, 20000));
assert.deepEqual(updateQuality(initial, input), input.reduce((state, ms) => updateQuality(state, [ms]), initial), 'series chunking is irrelevant');

for (const tier of GRID_TIERS) {
  let state = createQualityState(tier, { raySteps: 128, renderScale: 1, pressureCycles: 2 });
  let lastChange = -Infinity;
  for (const ms of series(30, 60000)) {
    const next = updateQuality(state, [ms]);
    if (JSON.stringify(settings(next)) !== JSON.stringify(settings(state)) || next.suggestedTier !== state.suggestedTier) {
      assert.ok(next.elapsedMs - lastChange >= 2000, 'each change needs fresh hysteresis and respects 1 Hz limit');
      lastChange = next.elapsedMs;
    }
    assert.ok(next.raySteps >= 48 && next.raySteps <= 128);
    assert.ok(next.renderScale >= 0.5 && next.renderScale <= 1);
    assert.ok(next.pressureCycles === 1 || next.pressureCycles === 2);
    assert.ok(next.maxSubsteps === 1 || next.maxSubsteps === 2);
    assert.equal(next.tier, tier, 'tier is never switched automatically');
    state = next;
  }
  assert.deepEqual(settings(state), { raySteps: 48, renderScale: 0.5, pressureCycles: 1, maxSubsteps: 1 });
  assert.equal(state.suggestedTier, tier === 'S' ? null : GRID_TIERS[GRID_TIERS.indexOf(tier) - 1]);
  const recovered = updateQuality(state, series(1000 / 60, 60000));
  assert.deepEqual(settings(recovered), settings(initial), 'sustained headroom restores ceiling');
  assert.equal(recovered.suggestedTier, null);
}

// Invalid samples and background gaps break a trend instead of lowering quality.
for (const gap of [NaN, Infinity, -1, 0, 1000]) {
  const state = updateQuality(initial, [...series(30, 1800), gap, ...series(30, 1800)]);
  assert.deepEqual(settings(state), settings(initial));
}
assert.equal(resetQualityTiming(degraded).samples.length, 0);
assert.deepEqual(settings(resetQualityTiming(degraded)), settings(degraded));
assert.deepEqual(settings(createQualityState('M', { raySteps: Infinity, renderScale: -4, pressureCycles: 8 })), {
  raySteps: 96, renderScale: 0.5, pressureCycles: 2, maxSubsteps: 2,
});

// Use real frozen classes to verify the C1 bridge, and fake only the device.
// This validates orchestration and cleanup, never shader compilation or pixels.
function harness(compute = async () => {}, compile = async () => {}) {
  const calls = [];
  const renderer = {
    computeAsync: async (nodes) => { calls.push(['computeAsync', nodes]); await compute(); },
    compute: (nodes) => calls.push(['compute', nodes]),
    compileAsync: async (scene) => { calls.push(['compileAsync', scene]); await compile(scene); },
    backend: { device: { queue: { onSubmittedWorkDone: async () => { calls.push(['fence']); } } } },
    setAnimationLoop: (callback) => { renderer.animationLoop = callback; },
    dispose: () => calls.push(['dispose-renderer']),
  };
  const solver = new FlameSolver({ renderer, grid: createGridSpec('S', 1) });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const volume = new FlameVolumeRenderer({ renderer, solver, scene, camera });
  assert.equal(typeof solver.syncUniforms, 'function');
  assert.ok(volume.lightPass.isComputeNode);
  assert.equal(typeof volume.frame, 'number');
  const jitterFrames = [];
  // Mirrors FlameVolumeRenderer.render(): the jitter frame is 0 while frozen.
  volume.render = (time) => { jitterFrames.push(volume.jitterFrozen ? 0 : volume.frame++); calls.push(['render', time]); };
  const core = Object.assign(Object.create(FlameCore.prototype), {
    renderer, solver, volume, scene, camera,
    propGroup: new THREE.Group(), extraProps: new THREE.Group(), keyLight: new THREE.DirectionalLight(),
    controls: { target: new THREE.Vector3(), update() { calls.push(['controls']); }, dispose() {} }, resizeObserver: { disconnect() {} },
    listeners: new Set(), motionPreference: { matches: true },
    running: false, paused: false, accumulator: 0, lastTime: 0, tier: 'S', preset: getPreset('bois'),
    toolBrushes: [], toolSession: createToolSession(), toolInput: null,
    metrics: { fps: 0, frameIntervalMs: 0, cpuFrameMs: 0, substeps: 0, droppedSeconds: 0, simulationTime: 0 },
    qualityState: createQualityState('M'), startupTimings: {}, performancePrefix: `C1-test-${Math.random()}`,
    updateFireLight() { calls.push(['fire-light']); },
  });
  return { core, solver, volume, calls, jitterFrames };
}

{
  // Drive the real animation callback; only the GPU and DOM visibility are doubles.
  const previousDocument = globalThis.document;
  globalThis.document = { hidden: false };
  const { core, solver, volume, calls } = harness();
  try {
    await core.warmup();
    assert.equal(core.isPaused, false);
    core.start();
    const loop = core.renderer.animationLoop;
    const metrics = [];
    core.onMetrics((value) => metrics.push(value));
    let now = core.lastTime;
    const frame = () => loop(now += 20);
    let toolSteps = 0;
    const advanceTools = core.advanceTools.bind(core);
    core.advanceTools = (dt) => { toolSteps++; advanceTools(dt); };
    frame();
    const time = solver.simulationTime;
    assert.ok(time > 1 / 60);
    assert.ok(toolSteps > 0);
    assert.ok(core.accumulator > 0);
    assert.ok(core.quality.samples.length > 0);
    core.setPaused(true);
    assert.equal(core.isPaused, true);
    assert.equal(core.isRunning, true, 'pause preserves the animation loop');
    assert.equal(core.renderer.animationLoop, loop);
    assert.equal(core.accumulator, 0);
    assert.equal(core.quality.samples.length, 0, 'pause discards the previous governor trend');
    toolSteps = 0;
    calls.length = 0;
    for (let i = 0; i < 10; i++) frame();
    assert.equal(solver.simulationTime, time, 'paused frames never step the real solver');
    assert.equal(toolSteps, 0, 'paused frames never advance tools');
    assert.equal(core.accumulator, 0, 'paused wall time never accumulates');
    assert.equal(calls.filter(([name]) => name === 'compute').length, 0);
    assert.equal(calls.filter(([name]) => name === 'controls').length, 10);
    assert.equal(calls.filter(([name]) => name === 'fire-light').length, 10);
    assert.equal(calls.filter(([name]) => name === 'render').length, 10);
    assert.ok(calls.filter(([name]) => name === 'render').every(([, renderedTime]) => renderedTime === time));
    assert.equal(metrics.length, 11, 'paused rendering keeps metrics live');
    assert.equal(metrics.at(-1).simulationTime, time);
    assert.equal(metrics.at(-1).substeps, 0);
    assert.equal(metrics.at(-1).droppedSeconds, 0);
    assert.ok(core.quality.samples.length > 0, 'the governor still samples paused rendering');
    core.setPaused(true);
    assert.ok(core.quality.samples.length > 0, 'an unchanged pause does not discard governor history');
    core.setPaused(false);
    assert.equal(core.quality.samples.length, 0, 'resume discards pause timing');
    frame();
    assert.ok(solver.simulationTime > time, 'resume steps again without catch-up');
    assert.equal(metrics.at(-1).substeps, 1);
    assert.equal(toolSteps, 1);
    core.setPaused(true);
    core.stop(); core.start();
    assert.equal(core.isPaused, true, 'lifecycle stop/start preserves pause');
    core.stop();
    core.setPreset('bougie');
    assert.equal(core.isPaused, true, 'preset rebuild preserves pause on the same core');
    core.setTier('M');
    assert.equal(core.isPaused, true, 'tier rebuild preserves pause on the same core');
    // The rebuild creates a real volume renderer; keep GPU rendering doubled.
    core.volume.render = volume.render;
    await core.warmup();
    assert.equal(core.isPaused, true, 'pipeline warmup preserves pause');
    core.start();
    const seededTime = core.solver.simulationTime;
    core.renderer.animationLoop(core.lastTime + 20);
    assert.equal(core.solver.simulationTime, seededTime, 'the rebuilt paused core renders without live steps');
  } finally {
    core.dispose();
    globalThis.document = previousDocument;
  }
}
{
  const { core, solver, volume, calls, jitterFrames } = harness();
  const first = core.warmup();
  assert.equal(core.warmup(), first, 'warmup is shared by concurrent callers');
  await first;
  assert.equal(core.warmup(), first, 'warmup is idempotent');
  const warmed = calls.find(([name]) => name === 'computeAsync')[1];
  for (const pass of Object.values(solver.passes).flat()) assert.ok(warmed.includes(pass), `missing ${pass.name}`);
  assert.deepEqual(calls.filter(([name]) => name === 'compileAsync').map(([, scene]) => scene), [core.scene, volume.volumeScene]);
  assert.equal(calls.filter(([name]) => name === 'render').length, 2, 'pipeline warmup then clean seed frame');
  assert.equal(solver.simulationTime, 1 / 60, 'warmup scratch does not advance live time');
  assert.deepEqual(jitterFrames, [0, 0], 'reduced motion freezes temporal jitter');
  core.motionPreference.matches = false;
  core.renderVolume(); core.renderVolume();
  // The frozen pattern does not advance the counter: jitter resumes from 0.
  assert.deepEqual(jitterFrames.slice(-2), [0, 1], 'jitter resumes when preference changes');
  assert.equal(Object.keys(core.startupTimings).length, 5);
  core.dispose(); core.dispose();
  assert.equal(calls.filter(([name]) => name === 'dispose-renderer').length, 1);
  await assert.rejects(core.warmup(), /détruit/);
}
{
  const { core, solver, calls } = harness();
  await core.warmup();
  core.start(); core.stop();
  assert.equal(core.isRunning, false);
  const step = solver.step.bind(solver);
  solver.step = () => assert.fail('paused reset must never step the simulation');
  calls.length = 0;
  core.resetSimulation();
  assert.deepEqual(calls.map(([name]) => name), ['compute', 'controls', 'fire-light', 'render'], 'stopped reset clears before rendering');
  assert.deepEqual(calls[0][1].map((pass) => pass.name), [
    'core/clear-velocity', 'core/clear-scalars', ...solver.levels.map(() => 'core/mg-clear'),
  ], 'only velocity, scalar and pressure clears are encoded');
  assert.equal(calls.at(-1)[1], 0, 'empty frame is rendered at time zero');
  assert.equal(solver.simulationTime, 0, 'paused reset does not advance time');
  assert.equal(solver.clearPending, false, 'immediate clear consumes the pending reset');
  solver.step = step;
  calls.length = 0;
  core.start();
  solver.step(1 / 60);
  assert.ok(calls[0][1].every((pass) => !solver.passes.clear.includes(pass)), 'resume does not repeat the clear');
  assert.equal(solver.simulationTime, 1 / 60);
  core.dispose();
  const disposedCalls = calls.length;
  assert.throws(() => solver.clearNow(), /détruit/);
  assert.equal(calls.length, disposedCalls, 'disposed solver never submits a clear');
}
{
  const previousDocument = globalThis.document;
  globalThis.document = { hidden: false };
  const { core, solver, calls } = harness();
  try {
    await core.warmup();
    core.start();
    core.setPaused(true);
    solver.step = () => assert.fail('paused reset and subsequent rendering must never step');
    calls.length = 0;
    core.resetSimulation();
    assert.equal(core.isRunning, true);
    assert.equal(core.isPaused, true);
    assert.deepEqual(calls.map(([name]) => name), ['compute'], 'paused reset immediately clears fields without a replacement render');
    assert.deepEqual(calls[0][1], solver.passes.clear);
    assert.equal(solver.clearPending, false);
    core.renderer.animationLoop(core.lastTime + 20);
    assert.deepEqual(calls.map(([name]) => name), ['compute', 'controls', 'fire-light', 'render']);
    assert.equal(calls.at(-1)[1], 0, 'the next paused render shows the empty scene at time zero');
    assert.equal(solver.simulationTime, 0);
  } finally {
    core.dispose();
    globalThis.document = previousDocument;
  }
}
{
  const { core, solver, calls } = harness();
  await core.warmup();
  core.start();
  const step = solver.step.bind(solver);
  solver.step = () => assert.fail('running reset must wait for the next simulation step');
  calls.length = 0;
  core.resetSimulation();
  assert.equal(core.isRunning, true);
  assert.deepEqual(calls, [], 'running reset encodes no compute or render');
  assert.equal(solver.simulationTime, 0);
  assert.equal(solver.clearPending, true);
  solver.step = step;
  solver.step(1 / 60);
  assert.deepEqual(calls[0][1].slice(0, solver.passes.clear.length), solver.passes.clear, 'next step starts with the deferred clear');
  assert.equal(solver.clearPending, false);
  assert.equal(solver.simulationTime, 1 / 60);
  core.dispose();
}
{
  let finishCompute;
  const { core, solver, calls } = harness(() => new Promise((resolve) => { finishCompute = resolve; }));
  const pending = core.warmup();
  const warmingCalls = calls.length;
  core.resetSimulation();
  assert.equal(calls.length, warmingCalls, 'reset during warmup only marks the clear');
  assert.equal(solver.clearPending, true);
  assert.equal(solver.simulationTime, 0);
  core.dispose(); core.dispose();
  assert.equal(calls.filter(([name]) => name === 'dispose-renderer').length, 0, 'resources survive in-flight compilation');
  finishCompute();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(calls.filter(([name]) => name === 'dispose-renderer').length, 1, 'cancelled startup releases once');
  assert.equal(calls.filter(([name]) => name === 'render').length, 0, 'cancelled startup never renders');
}
// C15: both branches own resources until settled, including errors/cancellation.
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};
const tick = () => new Promise((resolve) => setImmediate(resolve));
{
  const compute = deferred(), compile = deferred();
  const { core, calls } = harness(() => compute.promise, () => compile.promise);
  const pending = core.warmup();
  assert.ok(calls.some(([name]) => name === 'computeAsync'));
  assert.ok(calls.some(([name]) => name === 'compileAsync'), 'render compilation starts before compute finishes');
  assert.equal(calls.filter(([name]) => name === 'render').length, 0);
  compute.resolve();
  await tick();
  assert.equal(calls.filter(([name]) => name === 'render').length, 0, 'render waits for both branches');
  compile.resolve();
  await pending;
  assert.equal(calls.filter(([name]) => name === 'render').length, 2);
  assert.ok(core.startupPreparationMs >= 0);
  core.dispose();
}
for (const failed of ['compute', 'compile', 'abort']) {
  const compute = deferred(), compile = deferred();
  const { core, calls } = harness(() => compute.promise, () => compile.promise);
  const pending = core.warmup();
  // Observe the rejection immediately, while retaining control of both awaits.
  const observed = pending.catch((error) => error);
  const failure = new Error(`C15-${failed}`);
  if (failed === 'compute') compute.reject(failure);
  else if (failed === 'compile') compile.reject(failure);
  core.dispose(); core.dispose();
  if (failed === 'abort') compute.resolve();
  await tick();
  assert.equal(calls.filter(([name]) => name === 'dispose-renderer').length, 0, `${failed}: other branch still owns resources`);
  if (failed === 'compile') compute.resolve();
  else compile.resolve();
  const error = await observed;
  assert.ok(error === failure || error.name === 'AbortError');
  assert.equal(calls.filter(([name]) => name === 'dispose-renderer').length, 1);
  assert.equal(calls.filter(([name]) => name === 'render').length, 0);
}
console.log('core-quality: OK (governor, pause, resets, reduced motion, parallel preparation, drain on errors/cancellation; CPU only)');
