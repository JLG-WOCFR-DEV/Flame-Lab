// C1: pure frame governor + startup orchestration/lifecycle (no GPU claims).
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { FlameCore, resolveDprCap } from '../src/core/FlameCore.ts';
import { FlameSolver } from '../src/core/sim/FlameSolver.ts';
import { FlameVolumeRenderer } from '../src/core/render/FlameVolumeRenderer.ts';
import { createGridSpec, GRID_TIERS } from '../src/core/sim/gridSpec.ts';
import { RENDER_PROFILES } from '../src/core/renderProfiles.ts';
import { BRASIER_60_POLICY, createQualityState, octaveProbeHoldMs, qualityBoundsForProfile, rearmQualityRetries, renderScaleDrop, resetQualityTiming, updateQuality, QUALITY_OCTAVE_MAX_FAILURES, QUALITY_OCTAVE_PROBE_MAX_MS, QUALITY_OCTAVE_PROBE_MS, RENDER_SCALE_MAX_STEP, RENDER_SCALE_STEP } from '../src/core/quality.ts';
import { getPreset } from '../src/core/presets.ts';
import { Lens, LensGuard, MAX_DISC, blurAtInfinity, blurDisc, blursIn, stepExposure, wantedExposure } from '../src/core/lens.ts';
import { LENS_TAPS, lensTaps } from '../src/core/render/LensNode.ts';
import { requestedHdr, requestedLens } from '../src/core/engine/select.ts';
import { HDR_FULL, HDR_KNEE, hdrGain } from '../src/core/render/hdrOutput.ts';
import { createToolSession } from '../src/core/tools.ts';
import { DEFAULT_RENDER } from '../src/core/render/flameShading.ts';
import { studioRenderOverrides } from '../src/app/studioProfiles.ts';

const series = (ms, duration) => Array.from({ length: Math.ceil(duration / ms) }, () => ms);
const settings = ({ raySteps, renderScale, pressureCycles, maxSubsteps }) => ({ raySteps, renderScale, pressureCycles, maxSubsteps });
const initial = createQualityState('M', { raySteps: 128, renderScale: 1, pressureCycles: 2 });

// HDR: the URL may force or refuse it; the gain leaves ACES alone below the knee and whenever the image is held in SDR.
assert.deepEqual(['', '?hdr=on', '?hdr=off', '?hdr=x'].map(requestedHdr), [null, 'on', 'off', null]);
assert.deepEqual([hdrGain(0, 2), hdrGain(HDR_KNEE, 2), hdrGain(HDR_FULL, 2), hdrGain(100, 2), hdrGain(100, 1)], [1, 1, 2, 2, 1]);
assert.ok(hdrGain(1.3, 2) > 1.2 && hdrGain(HDR_KNEE * 1.05, 2) < 1.01, 'a torch shines, without a step at the knee');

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
// A 57 Hz plateau is slow for the high-quality Brasier. Its normal governor
// recovers all ceilings on a fast adapter and ignores a single missed frame.
{
  const start = createQualityState('M', { raySteps: 96, renderScale: 1, pressureCycles: 2, detailOctaves: 2 });
  const update = (state, ms, duration) => updateQuality(state, series(ms, duration), BRASIER_60_POLICY);
  assert.deepEqual(settings(updateQuality(start, [50], BRASIER_60_POLICY)), settings(start));
  const slow = update(start, 1000 / 57, 6000);
  assert.ok(slow.renderScale < start.renderScale);
  const settled = update(slow, 1000 / 60, 1000);
  assert.deepEqual(settings(update(settled, 1000 / 60, 7000)), settings(settled));
  const floor = update(start, 40, 30000);
  assert.deepEqual([floor.raySteps, floor.renderScale, floor.detailOctaves, floor.suggestedTier], [48, 0.5, 0, 'S']);
  const recovered = update(floor, 1000 / 60, 240000);
  assert.deepEqual(settings(recovered), settings(start));
  assert.equal(recovered.detailOctaves, 2);
}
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

// C83: the render-scale step follows the overload. Near the budget it stays 0.1; at a
// mean of 2× the budget it cuts about 29 % of the scale, never more than 0.3, with the
// same hysteresis and 1 Hz limit. Recovery still climbs by 0.1.
{
  assert.equal(renderScaleDrop({ renderScale: 1, samples: [] }), RENDER_SCALE_STEP);
  assert.equal(renderScaleDrop({ renderScale: 1, samples: series(18.5, 500) }), RENDER_SCALE_STEP, 'neutral band');
  assert.equal(renderScaleDrop({ renderScale: 1, samples: series(1000 / 30, 500) }), 0.3);
  assert.equal(renderScaleDrop({ renderScale: 0.85, samples: series(25, 500) }), 0.15);
  assert.equal(renderScaleDrop({ renderScale: 0.4, samples: series(1000 / 30, 500) }), RENDER_SCALE_STEP, 'never under one step');
  assert.equal(renderScaleDrop({ renderScale: 1, samples: series(100, 500) }), RENDER_SCALE_MAX_STEP, 'bounded');
  const heavy = createQualityState('M', { raySteps: 128, renderScale: 1, pressureCycles: 1 });
  let state = updateQuality(heavy, series(1000 / 30, 2600));
  assert.equal(state.maxSubsteps, 1);
  assert.equal(state.renderScale, 1, 'the double step still goes first');
  state = updateQuality(state, series(1000 / 30, 2600));
  assert.equal(state.renderScale, 0.7, 'one proportional step instead of three');
  const mild = updateQuality(updateQuality(heavy, series(20, 2600)), series(20, 2600));
  assert.equal(mild.renderScale, 0.9, 'a mild overload keeps the step of before');
  const recovered = updateQuality(state, series(1000 / 60, 3100));
  assert.equal(recovered.renderScale, 0.8, 'recovery climbs by 0.1');
}

// C83 review: closed loop with a step cost, 33.3 ms at the ceiling and 16.7 ms just under it
// (sub-steps and pressure already at 1). The pre-C83 governor alternated 1 → 0.9 → 1 every
// ~3 s. The first proportional drop may overshoot once (1 → 0.7), but a slowdown right after
// a recovery must return to the level that held: no later swing wider than 0.1, and the
// failed level is retried after 4, 8 then 16 s instead of every 3 s.
function closedLoop(state, cost, durationMs, policy) {
  const changes = [];
  let overloadedMs = 0;
  for (let t = 0; t < durationMs;) {
    const ms = cost(state, t);
    const next = updateQuality(state, [ms], policy);
    t += ms;
    if (ms > 1000 / 55) overloadedMs += ms;
    if (next.lastChangeMs !== state.lastChangeMs) changes.push({ at: next.elapsedMs, ...settings(next), detailOctaves: next.detailOctaves });
    state = next;
  }
  return { state, changes, overloadedMs };
}
{
  const profile = createQualityState('M', { raySteps: 128, renderScale: 1, pressureCycles: 1, maxSubsteps: 1 }, { minRaySteps: 32, maxRaySteps: 256, minRenderScale: 0.35 });
  const missedVsync = (q) => q.renderScale > 0.65 ? 1000 / 30 : 1000 / 60;
  const reference = closedLoop(profile, missedVsync, 60000);
  const brasier = closedLoop(profile, missedVsync, 60000, BRASIER_60_POLICY);
  assert.ok(brasier.overloadedMs < reference.overloadedMs / 2, 'fewer missed refreshes when a lower scale sustains 60 Hz');
  const { changes } = closedLoop(profile, (q) => q.renderScale >= 1 ? 1000 / 30 : 1000 / 60, 120000);
  const scales = changes.map((c) => c.renderScale);
  assert.deepEqual(scales.slice(0, 5), [0.7, 0.8, 0.9, 1, 0.9], 'one proportional overshoot, then back to the level that held');
  const later = scales.slice(4);
  assert.ok(later.every((scale) => scale === 0.9 || scale === 1), `no swing wider than the reference: ${later}`);
  const retries = changes.filter((c) => c.renderScale === 1).map((c) => c.at).slice(1);
  const gaps = retries.slice(1).map((at, i) => at - retries[i]);
  assert.ok(gaps.length >= 3 && gaps.every((gap, i) => i === 0 || gap >= gaps[i - 1] - 50), `retries back off: ${gaps}`);
  assert.ok(gaps.at(-1) >= 16000, 'retry hold capped at 16 s');
  assert.ok(changes.filter((c) => c.renderScale === 1).length <= 10, 'fewer overloaded retries than the reference (≈ 40 in 120 s)');
  // Same for Équilibré (default bounds, recipe ceiling 0.75) under overload.
  const balanced = createQualityState('M', { raySteps: 96, renderScale: 0.75, pressureCycles: 1, maxSubsteps: 1 });
  const loop = closedLoop(balanced, (q) => q.renderScale >= 0.75 ? 1000 / 30 : 1000 / 60, 120000);
  const balancedScales = loop.changes.map((c) => c.renderScale);
  assert.equal(balancedScales[0], 0.55, 'proportional first drop');
  const afterClimb = balancedScales.slice(balancedScales.indexOf(0.75));
  assert.ok(afterClimb.length > 2 && afterClimb.every((scale) => scale === 0.65 || scale === 0.75), `Équilibré: ${afterClimb}`);
  assert.ok(loop.changes.every((c) => c.detailOctaves === 1), 'a one-octave ceiling is never governed');
  // A slowdown long after a recovery (load change) is a fresh overload: normal step, memory cleared.
  let held = updateQuality(updateQuality(updateQuality(profile, series(1000 / 30, 2600)), series(1000 / 60, 3100)), series(1000 / 60, 10000));
  assert.equal(held.renderScale, 1); assert.equal(held.lastDirection, 1);
  held = updateQuality(held, series(1000 / 30, 2600));
  assert.equal(held.renderScale, 0.7, 'outside the revert window the proportional step applies');
  assert.equal(held.failed, null);
}

// C83 review: Ultra keeps its second detail octave while the budget holds and drops it under
// overload, after the sub-steps and the pressure cycles and before any pixel. Recovery restores
// it before the pressure cycles; an unaffordable octave is retried with the same backoff.
{
  const ultra = createQualityState('M', { raySteps: 128, renderScale: 1, pressureCycles: 2, maxSubsteps: 2, detailOctaves: 2 }, { minRaySteps: 32, maxRaySteps: 256, minRenderScale: 0.35 });
  assert.equal(ultra.detailOctaves, 2);
  assert.equal(updateQuality(ultra, series(1000 / 60, 30000)).detailOctaves, 2, 'held budget keeps two octaves');
  let state = updateQuality(ultra, series(1000 / 30, 2600));
  assert.deepEqual([state.maxSubsteps, state.pressureCycles, state.detailOctaves], [1, 2, 2]);
  state = updateQuality(state, series(1000 / 30, 2600));
  assert.deepEqual([state.pressureCycles, state.detailOctaves], [1, 2]);
  state = updateQuality(state, series(1000 / 30, 2600));
  assert.deepEqual([state.detailOctaves, state.renderScale], [1, 1], 'octave before resolution');
  state = updateQuality(state, series(1000 / 30, 2600));
  assert.deepEqual([state.detailOctaves, state.renderScale], [1, 0.7]);
  state = updateQuality(state, series(1000 / 60, 3100));
  assert.equal(state.renderScale, 0.8);
  // Closed loop: two octaves cost 33.3 ms, one octave holds 60 fps at the ceiling.
  const start = updateQuality(updateQuality(updateQuality(ultra, series(1000 / 30, 2600)), series(1000 / 30, 2600)), series(1000 / 30, 2600));
  assert.equal(start.detailOctaves, 1);
  const { changes, state: end } = closedLoop(start, (q) => q.detailOctaves >= 2 ? 1000 / 30 : 1000 / 60, 120000);
  assert.ok(changes.every((c) => c.renderScale === 1), 'the octave fallback costs no pixel');
  const restores = changes.filter((c) => c.detailOctaves === 2).map((c) => c.at);
  assert.ok(restores.length >= 3 && restores.length <= 10, `octave retries: ${restores.length}`);
  assert.ok(restores.slice(2).every((at, i) => at - restores[i + 1] >= 8000), 'octave retries back off');
  assert.ok(end.pressureCycles === 2 || end.detailOctaves === 1);
  // Inert defaults: no ceiling given means one octave, never changed (wasm, approx engines).
  assert.equal(createQualityState('M').detailOctaves, 1);
  assert.equal(createQualityState('M', { detailOctaves: 0 }).detailOctaves, 0);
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
    compileComputeAsync: async (nodes) => { calls.push(['compileComputeAsync', nodes]); await compute(); },
    // What PassNode.compileAsync() reads and sets: the target its scene is compiled for.
    samples: 0, target: null, getRenderTarget: () => renderer.target, setRenderTarget: (target) => { renderer.target = target; },
    getMRT: () => null, setMRT() {}, getOutputBufferType: () => THREE.HalfFloatType, getDrawingBufferSize: (size) => size.set(64, 64),
    compute: (nodes) => calls.push(['compute', nodes]),
    compileAsync: async (scene) => { calls.push(['compileAsync', scene, renderer.target]); await compile(scene); },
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
    stepBrushes: [], frameIntervals: [0],
    toolStepInput: { tool: 'none', active: false, point: [0, 0, 0], cameraForward: [0, 0, -1], domainHeight: 1, room: 0 },
    metrics: { fps: 0, frameIntervalMs: 0, cpuFrameMs: 0, substeps: 0, droppedSeconds: 0, simulationTime: 0, activity: { fire: 0, jet: 0 } },
    qualityState: createQualityState('M'), startupTimings: {}, performancePrefix: `C1-test-${Math.random()}`,
    updateFireLight() { calls.push(['fire-light']); },
  });
  return { core, solver, volume, calls, jitterFrames };
}

{
  // Reuse is verified on the actual encoder, without a GPU or timing claim.
  const { core, solver } = harness();
  const batch = solver.stepBatch, packed = solver.packedBrushes;
  const uniforms = solver.brushSlots.map((slot) => slot.v.map((node) => node.value));
  let submits = 0;
  const compareBatch = (nodes) => {
    assert.equal(nodes, batch);
    const p = solver.passes;
    const expected = [];
    if (submits === 0 || submits === 3) expected.push(...p.clear);
    if (submits === 0 || submits === 4) expected.push(...p.solid);
    expected.push(p.curl, p.advectScalars);
    if (solver.maccormack) expected.push(p.maccormack, p.reactFromC);
    else expected.push(p.reactFromB);
    expected.push(p.advectVelocity, p.divergence);
    for (let i = 0; i < solver.pressureCycles; i++) expected.push(...p.vCycle);
    expected.push(p.project);
    assert.deepEqual(nodes, expected, 'unchanged dispatch order and count');
    submits++;
  };
  core.renderer.compute = compareBatch;
  try {
    core.advanceTools(1 / 60);
    solver.step(1 / 60);
    solver.maccormack = false;
    solver.pressureCycles = 2;
    solver.step(1 / 60);
    solver.setCombustion({ burnRate: 7 });
    solver.setFlow({ wind: [1, 2, 3], buoyancy: 4 });
    solver.step(1 / 60);
    assert.equal(solver.combustionUniforms.burnRate.value, 7);
    assert.equal(solver.flowUniforms.buoyancy.value, 4);
    assert.deepEqual(solver.flowUniforms.wind.value.toArray(), [1, 2, 3]);
    solver.reset(); solver.step(1 / 60);
    solver.setSolidMask(new Uint8Array(solver.grid.cellCount)); solver.step(1 / 60);
    // Constructor interception targets the hot path only; harness/assertions
    // allocate freely. An accidental packBrushes() default buffer fails here.
    const Float32 = globalThis.Float32Array;
    globalThis.Float32Array = new Proxy(Float32, { construct() { assert.fail('Float32Array allocation inside step'); } });
    try {
      for (let i = 0; i < 100; i++) solver.step(1 / 60);
    } finally { globalThis.Float32Array = Float32; }
    assert.equal(solver.packedBrushes, packed);
    for (let s = 0; s < uniforms.length; s++) for (let k = 0; k < uniforms[s].length; k++) {
      assert.equal(solver.brushSlots[s].v[k].value, uniforms[s][k]);
    }
  } finally { core.dispose(); }
}

{
  const previousDocument = globalThis.document;
  globalThis.document = { hidden: false };
  const { core, solver } = harness();
  core.fireLight = new THREE.PointLight();
  core.updateFireLight = FlameCore.prototype.updateFireLight;
  let firstMetrics, firstActivity;
  let frames = 0;
  core.onMetrics((metrics) => {
    firstMetrics ??= metrics;
    firstActivity ??= metrics.activity;
    assert.equal(metrics, firstMetrics, 'metrics view reused');
    assert.equal(metrics.activity, firstActivity, 'activity view reused');
    frames++;
  });
  const combined = core.stepBrushes, input = core.toolStepInput, intervals = core.frameIntervals;
  try {
    core.setToolInput({ tool: 'lance', active: true, point: [0, 0.5, 0], cameraForward: [0, 0, -1] });
    core.start();
    for (let i = 0; i < 12; i++) core.renderer.animationLoop(core.lastTime + 20);
    assert.equal(firstActivity.jet, 1);
    assert.ok(firstActivity.fire > 1);
    assert.ok(core.fireLight.intensity > 0);
    assert.equal(solver.brushes, combined);
    core.setToolInput(null);
    for (let i = 0; i < 60; i++) core.renderer.animationLoop(core.lastTime + 20);
    assert.equal(core.toolBrushes.length, 0);
    assert.deepEqual(solver.brushes, core.preset.brushes, 'final tail removes every tool from solver');
    assert.equal(firstActivity.fire, 1);
    assert.equal(firstActivity.jet, 0);
    assert.equal(core.stepBrushes, combined);
    assert.equal(core.toolStepInput, input);
    assert.equal(core.frameIntervals, intervals);
    assert.equal(frames, 72);
    core.setPaused(true);
    const time = solver.simulationTime;
    core.renderer.animationLoop(core.lastTime + 20);
    assert.equal(solver.simulationTime, time);
    assert.equal(frames, 73);
  } finally { core.dispose(); globalThis.document = previousDocument; }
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
  // C206: compiled, never run, and each kernel once.
  const warmed = calls.find(([name]) => name === 'compileComputeAsync')[1];
  assert.ok(!calls.some(([name]) => name === 'computeAsync')); assert.equal(new Set(warmed).size, warmed.length);
  for (const pass of volume.warmupPasses()) assert.ok(warmed.includes(pass), `missing ${pass.name}`);
  for (const pass of Object.values(solver.passes).flat()) assert.ok(warmed.includes(pass), `missing ${pass.name}`);
  assert.deepEqual(calls.filter(([name]) => name === 'compileAsync').map(([, scene]) => scene), [core.scene, volume.volumeScene]);
  // For the target of its own pass, not for the screen: otherwise the first image compiles everything again.
  assert.deepEqual(calls.filter(([name]) => name === 'compileAsync').map(([, , target]) => target), [volume.scenePass.renderTarget, volume.volumePass.renderTarget]);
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
  assert.ok(calls.some(([name]) => name === 'compileComputeAsync'));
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
{
  // C72: a scene reset restarts the jitter sequence and drops the temporal history,
  // whatever number of frames was rendered before it.
  const run = async (framesBefore) => {
    const { core } = harness();
    await core.warmup();
    core.motionPreference.matches = false;
    for (let i = 0; i < framesBefore; i += 1) core.renderVolume();
    let historyResets = 0;
    const resetHistory = core.volume.temporalPass.resetHistory.bind(core.volume.temporalPass);
    core.volume.temporalPass.resetHistory = () => { historyResets += 1; resetHistory(); };
    core.resetSimulation();
    const frame = core.volume.frame;
    core.dispose();
    return { frame, historyResets };
  };
  const few = await run(2), many = await run(37);
  assert.deepEqual(few, many, 'frames rendered before a reset do not shift the jitter sequence');
  assert.equal(few.frame, 1, 'the frame rendered by a stopped reset uses jitter frame 0');
  assert.equal(few.historyResets, 1);
}
{
  // C83 review: the frame loop applies the governed octave to the raymarch, and a look patch
  // (setRenderParams) sets the octave ceiling instead of being overridden by the governor.
  const previousDocument = globalThis.document;
  globalThis.document = { hidden: false };
  const { core, volume } = harness();
  try {
    core.setRenderParams({ detailOctaves: 2, raySteps: 128, renderScale: 1 });
    assert.equal(core.quality.ceiling.detailOctaves, 2);
    assert.equal(volume.params.detailOctaves, 2);
    core.setRenderParams({ raySteps: 112 });
    assert.equal(core.quality.ceiling.detailOctaves, 2, 'a step patch keeps the octave ceiling');
    await core.warmup();
    core.start();
    let now = core.lastTime;
    // 33 ms frames: sub-steps, then the octave go before any pixel.
    for (let i = 0; i < 200 && volume.params.detailOctaves === 2; i++) core.renderer.animationLoop(now += 1000 / 30);
    assert.equal(volume.params.detailOctaves, 1, 'governed octave reaches the raymarch');
    assert.equal(volume.params.renderScale, 1);
    for (let i = 0; i < 400 && volume.params.detailOctaves === 1; i++) core.renderer.animationLoop(now += 1000 / 60);
    assert.equal(volume.params.detailOctaves, 2, 'recovered octave reaches the raymarch');
  } finally { core.dispose(); globalThis.document = previousDocument; }
}
{
  // C83 second review: on an Ultra settled under overload, an octave-only look patch keeps the
  // governor's current values (scale, steps, sub-steps, pressure) and the profile bounds; it
  // only moves the octave ceiling. On 0c270a9 it rebuilt the governor: 0.35 → 1, 32 → 128 steps,
  // 1 → 2 sub-steps and cycles, floor 0.35 → 0.5.
  const previousDocument = globalThis.document;
  globalThis.document = { hidden: false };
  const { core, volume, solver } = harness();
  try {
    const profileBounds = { minRaySteps: 32, maxRaySteps: 256, minRenderScale: 0.35 };
    core.qualityState = createQualityState('M', { raySteps: 128, renderScale: 1, pressureCycles: 2, maxSubsteps: 2, detailOctaves: 2 }, profileBounds);
    core.applyQuality();
    await core.warmup();
    core.start();
    let now = core.lastTime;
    for (let i = 0; i < 2000 && !(core.quality.renderScale === 0.35 && core.quality.raySteps === 32); i++) core.renderer.animationLoop(now += 200);
    const settled = core.quality;
    assert.deepEqual([settled.renderScale, settled.raySteps, settled.maxSubsteps, settled.pressureCycles, settled.detailOctaves], [0.35, 32, 1, 1, 1]);
    core.setRenderParams({ detailOctaves: 1 });
    const kept = core.quality;
    assert.deepEqual([kept.renderScale, kept.raySteps, kept.maxSubsteps, kept.pressureCycles, kept.detailOctaves], [0.35, 32, 1, 1, 1],
      'an octave patch keeps the governed values');
    assert.deepEqual(kept.bounds, profileBounds, 'an octave patch keeps the profile bounds');
    assert.equal(kept.ceiling.detailOctaves, 1);
    assert.deepEqual([kept.ceiling.renderScale, kept.ceiling.raySteps, kept.ceiling.pressureCycles, kept.ceiling.maxSubsteps], [1, 128, 2, 2]);
    assert.deepEqual([volume.params.renderScale, volume.params.raySteps, volume.params.detailOctaves, solver.pressureCycles], [0.35, 32, 1, 1]);
    // Raising the octave ceiling applies it at once and keeps the rest; no stale memory restores
    // an octave above a lowered ceiling.
    core.setRenderParams({ detailOctaves: 2 });
    assert.deepEqual([core.quality.renderScale, core.quality.raySteps, core.quality.detailOctaves, core.quality.ceiling.detailOctaves], [0.35, 32, 2, 2]);
    assert.equal(core.quality.stable, null);
    core.setRenderParams({ detailOctaves: 1 });
    for (let i = 0; i < 600; i++) core.renderer.animationLoop(now += i % 2 ? 1000 / 60 : 1000 / 30);
    assert.ok(core.quality.detailOctaves <= 1 && volume.params.detailOctaves <= 1, 'the governor never exceeds the octave ceiling');
    // A new step or scale ceiling restarts from it but keeps the profile bounds (floor 0.35).
    core.setRenderParams({ raySteps: 112 });
    assert.deepEqual([core.quality.raySteps, core.quality.renderScale], [112, 1]);
    assert.deepEqual(core.quality.bounds, profileBounds, 'a step patch keeps the profile bounds');
    // Look patches the governor does not depend on leave it untouched.
    const before = core.quality;
    core.setRenderParams({ lightSteps: 12, fireGlow: 0.5 });
    assert.equal(core.quality, before);
  } finally { core.dispose(); globalThis.document = previousDocument; }
}
{
  // C83 second review: 30 fps with two octaves, 60 with one. Ultra used to retry the second
  // octave forever (≈ 2.5 s of overloaded frames every 18.5 s, ~14 % of the time). After three
  // consecutive failures for the same scene and profile, the octave is no longer retried, while
  // the other settings still recover; a reset (or a new recipe, grid or profile) re-arms it.
  const profileBounds = { minRaySteps: 32, maxRaySteps: 256, minRenderScale: 0.35 };
  const ultra = createQualityState('M', { raySteps: 128, renderScale: 1, pressureCycles: 2, maxSubsteps: 2, detailOctaves: 2 }, profileBounds);
  const cost = (q) => q.detailOctaves >= 2 ? 1000 / 30 : 1000 / 60;
  // C83 third review: once suspended, the octave is probed after 60, 120, 240 s… of a cadence
  // held without degradation, which keeps a permanent overload near 0 % of the time.
  const { changes, state } = closedLoop(ultra, cost, 600000);
  const restores = changes.filter((c, i) => i > 0 && c.detailOctaves === 2 && changes[i - 1].detailOctaves === 1);
  const drops = changes.filter((c, i) => i > 0 && c.detailOctaves === 1 && changes[i - 1].detailOctaves === 2);
  const early = restores.slice(0, QUALITY_OCTAVE_MAX_FAILURES), probes = restores.slice(QUALITY_OCTAVE_MAX_FAILURES);
  assert.ok(early.at(-1).at < 40000, `three quick retries first: ${early.map((c) => c.at)}`);
  assert.equal(probes.length, 3, `probes after the suspension in 600 s: ${probes.map((c) => c.at)}`);
  probes.forEach((probe, i) => {
    const lastDrop = drops[QUALITY_OCTAVE_MAX_FAILURES + i].at; // drops[0] is the first degradation, then one per failure
    const hold = QUALITY_OCTAVE_PROBE_MS * 2 ** i;
    assert.ok(probe.at - lastDrop >= hold && probe.at - lastDrop < hold + 3000, `probe ${i + 1} after ${probe.at - lastDrop} ms of stable cadence (${hold} expected)`);
  });
  assert.equal(state.octaveFailures, QUALITY_OCTAVE_MAX_FAILURES + probes.length, 'each failed probe doubles the next hold');
  const late = closedLoop(ultra, cost, 120000).overloadedMs, all = closedLoop(ultra, cost, 600000).overloadedMs;
  const share = (all - late) / 480000;
  assert.ok(share < 0.015, `overloaded after the first 120 s: ${(share * 100).toFixed(2)} % (75c122e: 13.7 %)`);
  console.log(`core-quality: permanent overload, 600 s: ${(all / 1000).toFixed(1)} s overloaded, ${((all - late) / 1000).toFixed(2)} s after 120 s (${(share * 100).toFixed(2)} %), probes at ${probes.map((c) => (c.at / 1000).toFixed(1)).join(', ')} s`);
  assert.deepEqual([state.detailOctaves, state.renderScale, state.raySteps, state.pressureCycles, state.maxSubsteps], [1, 1, 128, 2, 2],
    'the other settings recover to their ceiling');
  assert.ok(changes.every((c) => c.renderScale === 1), 'the octave fallback costs no pixel');
  assert.equal(octaveProbeHoldMs(QUALITY_OCTAVE_MAX_FAILURES + 20), QUALITY_OCTAVE_PROBE_MAX_MS, 'probe hold capped');
  assert.equal(octaveProbeHoldMs(QUALITY_OCTAVE_MAX_FAILURES - 1), 0);
  // A load spike while the octave is suspended: scale drops, then everything but the octave
  // recovers, and a degradation restarts the stable hold.
  let spiked = updateQuality(state, series(1000 / 20, 9000));
  assert.ok(spiked.renderScale < 1);
  const spikeHold = octaveProbeHoldMs(spiked.octaveFailures);
  const recovered = closedLoop(spiked, cost, spikeHold - 5000);
  spiked = recovered.state;
  assert.deepEqual([spiked.detailOctaves, spiked.renderScale, spiked.raySteps, spiked.pressureCycles, spiked.maxSubsteps], [1, 1, 128, 2, 2]);
  assert.ok(recovered.changes.every((c) => c.detailOctaves === 1), 'no probe before a full stable hold after the spike');
  // Re-armed: the octave is tried again.
  const rearmed = rearmQualityRetries(spiked);
  assert.equal(rearmed.octaveFailures, 0);
  assert.equal(updateQuality(rearmed, series(1000 / 60, 3100)).detailOctaves, 2, 're-armed octave retried');
  // Consecutive failures only: an octave that held between two failures restarts the count.
  let phase = 'fail';
  let held = createQualityState('M', { raySteps: 128, renderScale: 1, pressureCycles: 2, maxSubsteps: 2, detailOctaves: 2 }, profileBounds);
  let failures = 0, t = 0, heldOnce = false;
  while (t < 900000 && !(heldOnce && held.octaveFailures === QUALITY_OCTAVE_MAX_FAILURES)) {
    const ms = held.detailOctaves >= 2 && phase === 'fail' ? 1000 / 30 : 1000 / 60;
    const next = updateQuality(held, [ms]);
    t += ms;
    if (next.octaveFailures > held.octaveFailures) failures += 1;
    if (failures === 2 && !heldOnce) { phase = 'hold'; }
    if (phase === 'hold' && next.octaveFailures === 0 && held.octaveFailures === 2) { heldOnce = true; phase = 'fail'; }
    held = next;
  }
  assert.ok(heldOnce, 'the held octave reset the failure count');
  assert.equal(failures, 2 + QUALITY_OCTAVE_MAX_FAILURES, 'after a held octave, three new consecutive failures are needed');
  assert.equal(held.octaveFailures, QUALITY_OCTAVE_MAX_FAILURES);
  // Inert for a one-octave ceiling (Équilibré, Détaillé, wasm, approx).
  assert.equal(closedLoop(createQualityState('M', { raySteps: 96, renderScale: 0.75 }), cost, 60000).state.octaveFailures, 0);
}
{
  // C83 third review: a transient overload. Two octaves cost 33 ms until 40 s, then the machine
  // holds them. The third retry fails at 29.7 s; 75c122e retried for ever, the second review
  // stayed at one octave until 600 s. The suspended octave is now probed after 60 s of stable
  // cadence and kept.
  const ultra = createQualityState('M', { raySteps: 128, renderScale: 1, pressureCycles: 2, maxSubsteps: 2, detailOctaves: 2 }, { minRaySteps: 32, maxRaySteps: 256, minRenderScale: 0.35 });
  const transient = (q, t) => q.detailOctaves >= 2 && t < 40000 ? 1000 / 30 : 1000 / 60;
  const { changes, state } = closedLoop(ultra, transient, 600000);
  const octaves = changes.filter((c, i) => i === 0 || c.detailOctaves !== changes[i - 1].detailOctaves);
  const back = octaves.findLast((c) => c.detailOctaves === 2);
  assert.ok(back && back.at > 40000 && back.at < 40000 + QUALITY_OCTAVE_PROBE_MS + 30000, `two octaves back at ${back?.at} ms`);
  assert.ok(changes.filter((c) => c.at > back.at).every((c) => c.detailOctaves === 2), 'kept once the machine holds it');
  assert.deepEqual([state.detailOctaves, state.renderScale, state.raySteps, state.pressureCycles, state.maxSubsteps], [2, 1, 128, 2, 2]);
  console.log(`core-quality: transient overload until 40 s: two octaves back at ${(back.at / 1000).toFixed(1)} s and kept to 600 s`);
}
{
  // The real FlameCore reset re-arms the octave retries.
  const { core } = harness();
  try {
    core.qualityState = { ...createQualityState('M', { detailOctaves: 2 }), detailOctaves: 1, octaveFailures: QUALITY_OCTAVE_MAX_FAILURES };
    core.resetSimulation();
    assert.equal(core.quality.octaveFailures, 0, 'resetSimulation re-arms the octave');
    assert.equal(core.quality.detailOctaves, 1, 'a reset keeps the governed values');
  } finally { core.dispose(); }
}
{
  // C83 third review: Brasier, the studio's default document, at 30 fps. A direct load of
  // Équilibré settles at its default floor (0.5 / 48 steps). Through Ultra or Détaillé and
  // back, setRenderProfile() kept the profile bounds (floor 0.35 / 32): it must apply the
  // bounds build() gives the destination profile, and reach the same state as a direct load.
  // Real build(), setRenderProfile(), setRenderParams() and frame loop, as the studio calls them.
  const previousDocument = globalThis.document, previousWindow = globalThis.window;
  globalThis.document = { hidden: false };
  globalThis.window = { devicePixelRatio: 1 };
  const brasier = getPreset('brasier');
  const sceneDocument = { preset: 'brasier', render: { ...DEFAULT_RENDER, ...brasier.render } };
  const load = async () => {
    const built = harness();
    const { core } = built;
    core.resize = () => {};
    core.renderProfileId = 'balanced';
    core.build(brasier, false);
    core.volume.render = () => {};
    core.setRenderParams(studioRenderOverrides(sceneDocument, 'balanced'));
    await core.warmup();
    core.start();
    let now = core.lastTime;
    built.run = (ms, n) => { for (let i = 0; i < n; i++) core.renderer.animationLoop(now += ms); };
    return built;
  };
  const select = (core, profile) => {
    core.setRenderProfile(profile);
    core.setRenderParams(studioRenderOverrides(sceneDocument, profile));
  };
  const snapshot = (core) => {
    const q = core.quality;
    return {
      settings: [q.renderScale, q.raySteps, q.pressureCycles, q.maxSubsteps, q.detailOctaves], ceiling: q.ceiling, bounds: q.bounds,
      suggestedTier: q.suggestedTier, octaveFailures: q.octaveFailures, render: { ...core.volume.params },
      solver: [core.solver.maccormack, core.solver.pressureCycles], bloomScale: core.volume.bloomPass.getResolutionScale(),
    };
  };
  const direct = await load();
  try {
    const loaded = snapshot(direct.core);
    assert.deepEqual(loaded.bounds, { minRaySteps: 48, maxRaySteps: 128, minRenderScale: 0.5 }, 'direct load: default bounds');
    direct.run(1000 / 30, 1800);
    const settled = snapshot(direct.core);
    assert.deepEqual(settled.settings.slice(0, 2), [0.5, 48], 'direct load settles at 0.5 / 48 steps');
    for (const via of ['ultra', 'detailed']) {
      const trip = await load();
      try {
        trip.run(1000 / 30, 300);
        select(trip.core, via);
        assert.equal(trip.core.quality.ceiling.raySteps, 96, `Brasier / ${via} after a profile switch`);
        trip.run(1000 / 30, 900);
        assert.deepEqual(trip.core.quality.bounds, { minRaySteps: 32, maxRaySteps: 256, minRenderScale: 0.35 }, `${via}: profile bounds`);
        select(trip.core, 'balanced');
        assert.deepEqual(snapshot(trip.core), loaded, `Équilibré → ${via} → Équilibré: same bounds and state as a direct load`);
        trip.run(1000 / 30, 1800);
        assert.deepEqual(snapshot(trip.core), settled, `Équilibré → ${via} → Équilibré settles like a direct load (0.5 / 48)`);
      } finally { trip.core.dispose(); }
    }
  } finally { direct.core.dispose(); globalThis.document = previousDocument; globalThis.window = previousWindow; }
}
console.log('core-quality: OK (governor, pause, resets, reduced motion, parallel preparation, drain on errors/cancellation; CPU only)');

// C125: one light model of the fire at a time, chosen by the profile and the recipe; 'point' is the rollback.
{
  const calls = [];
  const make = (preset, profile, extra = {}) => Object.assign(Object.create(FlameCore.prototype), {
    preset: typeof preset === 'string' ? getPreset(preset) : preset, renderProfileId: profile, fireLightOverride: null, fireModel: 'point',
    fireLight: new THREE.PointLight(), fireField: { visible: false, intensity: 0 },
    volume: { setDecorLight: (on, stride, step) => { assert.equal(step, 1 / 60); calls.push([on, stride]); } }, solver: { simulationTime: 1 },
    running: true, paused: false, disposed: false, warming: false, exportRun: null, toolBrushes: [], carried: null, ...extra,
  });
  const state = (core) => [core.fireLightModel, core.fireField.visible, core.fireField.intensity, core.fireLight.visible];
  // Équilibré, Détaillé, Ultra: the field, at the recipe's gain; the point light leaves the scene.
  for (const profile of ['balanced', 'detailed', 'ultra']) {
    const core = make('bois', profile);
    core.applyFireLightModel();
    assert.deepEqual(state(core), ['field', true, getPreset('bois').decorLight, false], profile);
    assert.deepEqual(calls.pop(), [true, profile === 'balanced' ? 2 : 1]);
    // In the field model the CPU estimate is idle: no point light, whatever the brushes.
    core.fireLight.intensity = 5; core.updateFireLight();
    assert.equal(core.fireLight.intensity, 0);
  }
  // Fluide (and the approximated profile): the CPU point light of before, no field pass.
  for (const profile of ['fluid', 'approx']) {
    const core = make('bois', profile);
    core.applyFireLightModel();
    assert.deepEqual(state(core), ['point', false, 0, true], profile);
    assert.deepEqual(calls.pop(), [false, 1]);
    core.updateFireLight();
    assert.ok(core.fireLight.intensity > 0, 'the point light of before still follows the brushes');
  }
  // Forced models: 'point' wins over every profile, 'field' turns it on in Fluide, null gives the choice back.
  const forced = make('bois', 'balanced');
  forced.setFireLightModel('point');
  assert.deepEqual(state(forced), ['point', false, 0, true]);
  forced.setFireLightModel(null);
  assert.deepEqual(state(forced), ['field', true, getPreset('bois').decorLight, false]);
  const fluid = make('bois', 'fluid');
  fluid.setFireLightModel('field');
  assert.deepEqual(state(fluid), ['field', true, getPreset('bois').decorLight, false]);
  assert.throws(() => fluid.setFireLightModel('soleil'), /Modèle de lumière inconnu/);
  // The model forced at creation (`?fireLight=`) is an ordinary override: it holds across profiles until null.
  const born = make('bois', 'ultra', { fireLightOverride: 'point' });
  born.applyFireLightModel();
  assert.deepEqual(state(born), ['point', false, 0, true]);
  born.renderProfileId = 'balanced'; born.applyFireLightModel();
  assert.deepEqual(state(born), ['point', false, 0, true]);
  born.setFireLightModel(null);
  assert.deepEqual(state(born), ['field', true, getPreset('bois').decorLight, false]);
  // A recipe gain of 0 keeps the point light; an absent one takes the default.
  const off = make({ ...getPreset('bois'), decorLight: 0 }, 'ultra');
  off.applyFireLightModel();
  assert.deepEqual(state(off), ['point', false, 0, true]);
  const plain = make({ ...getPreset('bois'), decorLight: undefined }, 'balanced');
  plain.applyFireLightModel();
  assert.deepEqual(state(plain), ['field', true, 1, false]);
  // A carried tool keeps the point light for its pilot only (a heat brush: no flame in the volume).
  const carried = make('couloir', 'balanced', { carried: { state: { pilot: true, nozzle: [1, 2, 3] }, jet: null } });
  carried.applyFireLightModel();
  assert.deepEqual(state(carried), ['field', true, 60, true]);
  carried.updateFireLight();
  assert.ok(carried.fireLight.intensity > 0 && carried.fireLight.intensity < 1);
  assert.deepEqual(carried.fireLight.position.toArray(), [1, 2 + getPreset('couloir').worldHeight * 0.12, 3]);
  carried.carried.state.pilot = false; carried.updateFireLight();
  assert.equal(carried.fireLight.intensity, 0);
  // A core built without its constructor (CPU harnesses) has no field light: nothing to apply.
  Object.create(FlameCore.prototype).applyFireLightModel();
  console.log('core-quality C125: OK (light model per profile and recipe, forced models, pilot light; CPU only)');
}

// C126: the heat haze is the recipe's gain in Détaillé and Ultra, nothing elsewhere; `off` is the rollback.
{
  const gains = [];
  const make = (preset, profile, extra = {}) => Object.assign(Object.create(FlameCore.prototype), {
    preset: typeof preset === 'string' ? getPreset(preset) : preset, renderProfileId: profile, heatHazeOverride: null, hazeStill: false,
    volume: { setHeatHaze: (gain) => gains.push(gain), get heatHazeGain() { return gains.at(-1) ?? 0; } },
    running: true, paused: false, disposed: false, warming: false, exportRun: null, ...extra,
  });
  const applied = (core) => { core.applyHeatHaze(); return gains.pop(); };
  // Basique, Fluide, Équilibré: gain 0, so the composition of before and no deviation pass.
  for (const profile of ['approx', 'fluid', 'balanced']) assert.equal(applied(make('brasier', profile)), 0, profile);
  // Détaillé and Ultra: the recipe's gain.
  for (const profile of ['detailed', 'ultra']) {
    assert.equal(applied(make('bois', profile)), getPreset('bois').heatHaze, profile);
    assert.equal(applied(make('bougie', profile)), getPreset('bougie').heatHaze, profile);
    assert.equal(applied(make('brasier', profile)), getPreset('brasier').heatHaze, profile);
  }
  // A recipe without a gain takes the default; a gain of 0 draws none in any profile.
  assert.equal(applied(make({ ...getPreset('bois'), heatHaze: undefined }, 'ultra')), 1);
  assert.equal(applied(make({ ...getPreset('bois'), heatHaze: 0 }, 'ultra')), 0);
  // Forced: 'off' wins over every profile, 'on' shows it in the profiles that have none, null gives the choice back.
  const forced = make('bois', 'detailed');
  forced.setHeatHazeMode('off'); assert.equal(gains.pop(), 0);
  forced.setHeatHazeMode(null); assert.equal(gains.pop(), getPreset('bois').heatHaze);
  const balanced = make('bois', 'balanced');
  balanced.setHeatHazeMode('on'); assert.equal(gains.pop(), getPreset('bois').heatHaze);
  balanced.setHeatHazeMode(null); assert.equal(gains.pop(), 0);
  assert.throws(() => balanced.setHeatHazeMode('brume'), /Mode de distorsion inconnu/);
  // Forced at creation (`?heatHaze=`): an ordinary override, held across profiles until null.
  const born = make('bois', 'ultra', { heatHazeOverride: 'off' });
  assert.equal(applied(born), 0);
  born.renderProfileId = 'detailed'; assert.equal(applied(born), 0);
  // Reduced motion: no haze, even forced on.
  assert.equal(applied(make('bois', 'ultra', { hazeStill: true })), 0);
  assert.equal(applied(make('bois', 'balanced', { hazeStill: true, heatHazeOverride: 'on' })), 0);
  assert.equal(make('bois', 'ultra').heatHazeGain, 0);
  // A core built without its constructor and without a haze-capable volume (CPU harnesses): nothing to apply.
  Object.assign(Object.create(FlameCore.prototype), { preset: getPreset('bois'), volume: {} }).applyHeatHaze();
  // Not governed: a governor that holds the scene under its ceiling (the Brasier in Détaillé on the
  // reference machine: render scale 0.75 for 0.85, one sub-step) keeps the haze at the recipe's gain.
  const held = createQualityState('M', { raySteps: 96, renderScale: 0.85 });
  assert.equal(applied(make('brasier', 'detailed', { qualityState: { ...held, renderScale: 0.75, maxSubsteps: 1 } })), getPreset('brasier').heatHaze);
  console.log('core-quality C126: OK (heat haze per profile and recipe, forced modes, reduced motion, not governed; CPU only)');
}

// C127: the detail noise is read in its lattices in Détaillé and Ultra, in the 64³ volume elsewhere; 'volume' is the rollback.
{
  const sources = [];
  const make = (profile, extra = {}) => Object.assign(Object.create(FlameCore.prototype), {
    preset: getPreset('bois'), renderProfileId: profile, detailNoiseOverride: null,
    volume: { setDetailLattice: (on) => sources.push(on), get detailLattice() { return sources.at(-1) ?? false; } },
    running: true, paused: false, disposed: false, warming: false, exportRun: null, ...extra,
  });
  const applied = (core) => { core.applyDetailNoise(); return sources.pop(); };
  // Basique and Fluide (no detail octave): the volume; Équilibré (C168), Détaillé and Ultra: the lattices.
  for (const profile of ['approx', 'fluid']) assert.equal(applied(make(profile)), false, profile);
  for (const profile of ['balanced', 'detailed', 'ultra']) assert.equal(applied(make(profile)), true, profile);
  // Forced: 'volume' wins over every profile, 'lattice' reads the lattices in the profiles that do not, null gives the choice back.
  const forced = make('ultra');
  forced.setDetailNoise('volume'); assert.equal(sources.at(-1), false); assert.equal(forced.detailNoise, 'volume');
  forced.setDetailNoise(null); assert.equal(sources.at(-1), true); assert.equal(forced.detailNoise, 'lattice');
  const fluid = make('fluid');
  fluid.setDetailNoise('lattice'); assert.equal(sources.at(-1), true);
  fluid.setDetailNoise(null); assert.equal(sources.at(-1), false);
  assert.throws(() => fluid.setDetailNoise('texture'), /Source du bruit de détail inconnue/);
  // C168: Équilibré reads the lattices; 'volume' gives back the kernel of before.
  const balanced = make('balanced');
  balanced.setDetailNoise('volume'); assert.equal(sources.at(-1), false);
  balanced.setDetailNoise(null); assert.equal(sources.at(-1), true);
  // Forced at creation (`?detailNoise=`): an ordinary override, held across profiles until null.
  const born = make('ultra', { detailNoiseOverride: 'volume' });
  assert.equal(applied(born), false);
  born.renderProfileId = 'detailed'; assert.equal(applied(born), false);
  born.renderProfileId = 'fluid'; born.detailNoiseOverride = 'lattice'; assert.equal(applied(born), true);
  // A core built without its constructor and without a lattice-capable volume (CPU harnesses): nothing to apply.
  Object.assign(Object.create(FlameCore.prototype), { preset: getPreset('bois'), volume: {} }).applyDetailNoise();
  // Review of C127. A still scene is redrawn only when its march really changed: asking for the source already in
  // force draws nothing (a redraw moves the jitter of a stopped scene).
  let drawn = 0;
  const still = (profile, extra = {}) => make(profile, { running: false, renderFrame: () => { drawn += 1; }, ...extra });
  const stopped = still('ultra');
  stopped.applyDetailNoise(); const applied0 = sources.length;
  stopped.setDetailNoise('lattice'); assert.equal(drawn, 0, 'already the lattices: no redraw');
  stopped.setDetailNoise(null); assert.equal(drawn, 0);
  stopped.setDetailNoise('volume'); assert.equal(drawn, 1); assert.equal(stopped.detailNoise, 'volume');
  stopped.setDetailNoise('volume'); assert.equal(drawn, 1, 'a repeat draws nothing');
  stopped.setDetailNoise(null); assert.equal(drawn, 2); assert.equal(stopped.detailNoise, 'lattice');
  assert.ok(sources.length > applied0);
  // Paused counts as still; running does not draw by itself; an export and a warm-up never do.
  const paused = make('ultra', { running: true, paused: true, renderFrame: () => { drawn += 1; } });
  paused.applyDetailNoise(); paused.setDetailNoise('volume'); assert.equal(drawn, 3);
  for (const extra of [{ running: true }, { exportRun: {} }, { warming: true }, { disposed: true }]) {
    const core = still('ultra', extra); core.applyDetailNoise(); core.setDetailNoise('volume'); assert.equal(drawn, 3, JSON.stringify(extra));
  }
  // After a device loss nothing is built, nothing is given to the mesh, nothing is drawn: the choice is only remembered.
  const lost = still('ultra', { deviceLost: true });
  const count = sources.length;
  lost.setDetailNoise('volume'); lost.setDetailNoise('lattice'); lost.setDetailNoise(null); lost.applyDetailNoise();
  assert.equal(sources.length, count, 'no material asked of a lost device'); assert.equal(drawn, 3);
  lost.setDetailNoise('volume'); assert.equal(lost.detailNoiseOverride, 'volume');
  assert.throws(() => lost.setDetailNoise('texture'), /Source du bruit de détail inconnue/);
  // Détaillé now has a second octave to govern: dropped first under overload, before any pixel, like Ultra's.
  let quality = createQualityState('L', { raySteps: 128, renderScale: 0.85, pressureCycles: 1, detailOctaves: RENDER_PROFILES.detailed.detailOctaves });
  assert.equal(quality.detailOctaves, 2);
  const order = [];
  for (let frame = 0; frame < 600 && quality.renderScale === 0.85; frame += 1) {
    const next = updateQuality(quality, [33.3]);
    if (next.maxSubsteps !== quality.maxSubsteps) order.push('sub-steps');
    if (next.detailOctaves !== quality.detailOctaves) order.push(`octaves ${next.detailOctaves}`);
    if (next.renderScale !== quality.renderScale) order.push('scale');
    quality = next;
  }
  assert.deepEqual(order, ['sub-steps', 'octaves 1', 'scale']);
  console.log('core-quality C127: OK (detail noise source per profile, forced sources, redraw only on a change, device loss, second octave of Détaillé governed; CPU only)');

// C167: the flowmap reads its noise in the lattices whatever the profile; an explicit 'volume' still wins; off gives the profile's choice back.
{
  const lattice = [], flow = [];
  let drawn = 0;
  const make = (profile, extra = {}) => Object.assign(Object.create(FlameCore.prototype), {
    preset: getPreset('bois'), renderProfileId: profile, detailNoiseOverride: null, detailFlowOn: false,
    volume: {
      setDetailLattice: (on) => lattice.push(on), get detailLattice() { return lattice.at(-1) ?? false; },
      setDetailFlow: (on) => flow.push(on), get detailFlow() { return flow.at(-1) ?? false; },
    },
    running: false, paused: false, disposed: false, warming: false, exportRun: null, renderFrame: () => { drawn += 1; }, ...extra,
  });
  const balanced = make('fluid'); // a profile that reads the volume when the flowmap is off
  balanced.applyDetailNoise(); assert.deepEqual([lattice.at(-1), flow.at(-1)], [false, false]);
  balanced.setDetailFlow(true); assert.deepEqual([lattice.at(-1), flow.at(-1)], [true, true]); assert.equal(drawn, 1);
  assert.equal(balanced.detailFlow, true); assert.equal(balanced.detailNoise, 'lattice');
  balanced.setDetailFlow(true); assert.equal(drawn, 1, 'a repeat draws nothing');
  balanced.setDetailFlow(false); assert.deepEqual([lattice.at(-1), flow.at(-1)], [false, false]); assert.equal(drawn, 2);
  const rollback = make('fluid', { detailNoiseOverride: 'volume' });
  rollback.setDetailFlow(true); assert.deepEqual([lattice.at(-1), flow.at(-1)], [false, true]);
  const ultra = make('ultra');
  ultra.setDetailFlow(true); ultra.setDetailFlow(false); assert.equal(lattice.at(-1), true, 'Ultra keeps its lattices');
  assert.throws(() => ultra.setDetailFlow('on'), /Bascule du détail/);
  const lost = make('fluid', { deviceLost: true }); const before = lattice.length;
  lost.setDetailFlow(true); assert.equal(lattice.length, before, 'nothing built after a device loss');
  console.log('core-quality C167: OK (flowmap reads the lattices in every profile, volume override, redraw rules, device loss; CPU only)');
}
}

// C244: the lens of the camera (lens.ts), and its place in the picture (render/LensNode.ts).
{
  const near = (value, expected, slack, what) => assert.ok(Math.abs(value - expected) <= slack, `${what} : ${value} pour ${expected}`);
  // Thin lens: 33 mm wide open at f/1.2, focused at 2.3 m, 40° of field: f² / (N · 24 mm · (d − f)).
  const focal = 0.012 / Math.tan(20 * Math.PI / 180);
  near(blurAtInfinity(2.3, 40), focal ** 2 / (1.2 * 0.024 * (2.3 - focal)), 1e-12, 'flou à l’infini');
  assert.equal(blurAtInfinity(0.35, 40), MAX_DISC, 'de près, on ferme le diaphragme'); assert.equal(blurAtInfinity(0, 40), MAX_DISC); assert.equal(blurAtInfinity(NaN, 40), MAX_DISC);
  assert.equal(blurAtInfinity(60, 40), 0, 'une grande scène est nette partout');
  let last = Infinity; for (let d = 0.2; d < 100; d *= 1.1) { const b = blurAtInfinity(d, 40); assert.ok(b <= last && b >= 0 && b <= MAX_DISC); last = b; }
  assert.equal(blurDisc(2.3, 2.3, 0.01), 0); near(blurDisc(1e6, 2.3, 0.01), 0.01, 1e-6, 'loin'); assert.equal(blurDisc(0, 2.3, 0.01), MAX_DISC); assert.ok(blurDisc(1.5, 2.3, 0.01) > 0);
  // Exposure: 1 on the fire of the recipe; closes fast, opens slowly; bounded whatever it is given.
  assert.equal(wantedExposure(1, 0), 1); assert.ok(wantedExposure(2, 0) < 0.75 && wantedExposure(0, 0) === 1.35 && wantedExposure(1, 5) === 0.55); assert.ok(Number.isFinite(wantedExposure(NaN, NaN)));
  assert.ok(1 - stepExposure(1, 0.7, 0.1) > 2 * (stepExposure(1, 1.3, 0.1) - 1)); assert.equal(stepExposure(1, 0.5, 0), 1); near(stepExposure(1, 0.5, 60), 0.5, 1e-9, 'exposition atteinte');
  // Guard: a slow machine loses the blur after 3 s, a hitch does not; one second chance, then none until rearm.
  const play = (guard, fps, seconds) => { for (let t = 0; t < seconds; t += 1 / fps) guard.step(1 / fps); return guard.blurred; };
  const guard = new LensGuard();
  assert.equal(play(guard, 60, 60), true); assert.equal(play(guard, 24, 2), true, 'un à-coup'); assert.equal(play(guard, 60, 5), true); guard.step(3); guard.step(NaN); assert.equal(guard.blurred, true);
  assert.equal(play(guard, 40, 60), true); assert.equal(play(guard, 20, 6), false, 'la machine peine'); assert.equal(play(guard, 60, 25), false); assert.equal(play(guard, 60, 10), true, 'deuxième chance');
  assert.equal(play(guard, 20, 6), false); assert.equal(play(guard, 60, 300), false, 'plus de va-et-vient'); guard.rearm(); assert.equal(guard.blurred, true);
  // Off, nothing leaves the lens; on, the blur leaves by a fade and the exposure starts from 1.
  const lens = new Lens(); assert.equal(lens.tick(1 / 60, 2, 1), 1); assert.equal(lens.view(2.3, 40, 1).blur, 0); assert.equal(lens.blurred, false);
  lens.set(true); assert.equal(lens.view(2.3, 40, 1).blur, blurAtInfinity(2.3, 40)); assert.equal(lens.view(2.3, 40, 1).seed, 24); assert.equal(lens.view(2.3, 40, 1.02).seed, 24);
  lens.guard.blurred = false; lens.tick(0.2, 1, 0); const half = lens.view(2.3, 40, 1).blur; assert.ok(half > 0 && half < blurAtInfinity(2.3, 40)); for (let i = 0; i < 8; i += 1) lens.tick(0.2, 1, 0); assert.equal(lens.view(2.3, 40, 1).blur, 0);
  lens.rearm(false); assert.deepEqual([lens.blurred, lens.view(2.3, 40, 1).blur], [false, 0], 'Fluide garde l’image nette'); lens.rearm(true); assert.equal(lens.blurred, true);
  assert.deepEqual(Object.keys(RENDER_PROFILES).filter(blursIn), ['balanced', 'detailed', 'ultra']);
  // The taps cover the disc evenly, none outside.
  const taps = lensTaps(); assert.equal(taps.length, LENS_TAPS); assert.ok(taps.every((t) => t.length() < 1)); near(taps.reduce((s, t) => s + t.x, 0) / LENS_TAPS, 0, 0.03, 'centre'); near(taps.reduce((s, t) => s + t.lengthSq(), 0) / LENS_TAPS, 0.5, 0.01, 'disque plein');
  // The core: off by default; the switch swaps one composition, both ways, and gives everything back.
  assert.equal(requestedLens(''), 'on'); assert.equal(requestedLens('?objectif=off'), 'off'); assert.equal(requestedLens('?objectif=x'), 'on');
  const drawn = []; const core = Object.assign(Object.create(FlameCore.prototype), { lens: new Lens(), renderer: { toneMappingExposure: 0.8 }, volume: { setLens: (on) => drawn.push(on) }, running: true, paused: false });
  core.setLens(true); assert.deepEqual(core.lensLook, { on: true, blurred: true, spared: false }); core.lens.guard.blurred = false; assert.deepEqual(core.lensLook, { on: true, blurred: false, spared: true });
  core.setLens(false); assert.deepEqual([drawn, core.renderer.toneMappingExposure, core.lensLook.on], [[true, false], 1, false]);
  const volume = new FlameVolumeRenderer({ renderer: { compute() {} }, solver: new FlameSolver({ renderer: { compute() {} }, grid: createGridSpec('S', 1) }), scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(40, 1, 0.01, 100), params: {} });
  const plain = volume.pipeline.outputNode; volume.syncLens({ focus: 1, blur: 0.01, seed: 3 }); volume.setLens(false); assert.equal(volume.pipeline.outputNode, plain, 'éteint : la composition d’avant');
  volume.setLens(true); const filmed = volume.pipeline.outputNode; assert.notEqual(filmed, plain); volume.setLens(true); assert.equal(volume.pipeline.outputNode, filmed);
  const node = volume.lens; volume.setHeatHaze(1); assert.equal(volume.lens, node, 'l’air chaud garde l’objectif'); assert.ok(volume.heatHazeField); volume.setLens(false); assert.equal(node.disposed, true); assert.ok(volume.heatHazeField); volume.setHeatHaze(0); assert.equal(volume.heatHazeField, null); assert.equal(volume.pipeline.outputNode, plain, 'la composition d’avant, elle-même');
  volume.setLens(true); const owned = volume.lens; volume.dispose(); volume.dispose(); assert.equal(owned.disposed, true); volume.setLens(true); assert.equal(volume.lens, owned, 'plus rien après destruction');
  console.log('core-quality C244: OK (thin lens, exposure, guard, fade, composition swap, disposal; CPU only)');
}

// Profile quality bounds, FlameCore DPR cap and bounded lens delta time (CPU only).
{
  // Profile-aligned governor floors.
  assert.deepEqual(qualityBoundsForProfile('approx'), { minRaySteps: 32, maxRaySteps: 128, minRenderScale: 0.38 });
  assert.deepEqual(qualityBoundsForProfile('fluid'), { minRaySteps: 32, maxRaySteps: 128, minRenderScale: 0.45 });
  assert.deepEqual(qualityBoundsForProfile('balanced'), { minRaySteps: 48, maxRaySteps: 128, minRenderScale: 0.5 });
  assert.deepEqual(qualityBoundsForProfile('detailed'), { minRaySteps: 32, maxRaySteps: 256, minRenderScale: 0.35 });
  assert.deepEqual(qualityBoundsForProfile('ultra'), { minRaySteps: 32, maxRaySteps: 256, minRenderScale: 0.35 });
  assert.deepEqual(qualityBoundsForProfile(undefined), { minRaySteps: 48, maxRaySteps: 128, minRenderScale: 0.5 });

  // Fluid starts at 0.45 renderScale and 48 raySteps; overload keeps scale at 0.45, drops steps to 32, then suggests tier S.
  const fluidState = createQualityState('M', {
    raySteps: RENDER_PROFILES.fluid.raySteps,
    renderScale: RENDER_PROFILES.fluid.renderScale,
    pressureCycles: RENDER_PROFILES.fluid.pressureCycles,
    detailOctaves: RENDER_PROFILES.fluid.detailOctaves,
  }, qualityBoundsForProfile('fluid'));
  assert.equal(fluidState.renderScale, 0.45);
  assert.equal(fluidState.raySteps, 48);
  const overloadedFluid = updateQuality(fluidState, series(35, 15000));
  assert.equal(overloadedFluid.renderScale, 0.45, 'fluid floor preserves 0.45 renderScale');
  assert.equal(overloadedFluid.raySteps, 32, 'fluid steps reach profile minRaySteps');
  assert.equal(overloadedFluid.suggestedTier, 'S', 'fluid on tier M suggests tier S at floor');

  // BUG 1: DPR cap always honours both options.maxPixelRatio and the render profile cap.
  assert.equal(resolveDprCap('fluid'), 1);
  assert.equal(resolveDprCap('fluid', 2), 1, 'profile cap wins when caller cap is higher');
  assert.equal(resolveDprCap('balanced', 2), 1.5, 'balanced cap 1.5 wins over caller cap 2');
  assert.equal(resolveDprCap('ultra', 1), 1, 'caller cap wins when lower than profile cap');
  assert.equal(resolveDprCap('ultra', 2), 2);
  const previousWindow = globalThis.window;
  globalThis.window = { devicePixelRatio: 2 };
  try {
    const pixelRatios = [];
    const { core } = harness();
    core.maxPixelRatioOption = 2;
    core.renderer.setPixelRatio = (ratio) => pixelRatios.push(ratio);
    core.resize = () => {};
    core.setRenderProfile('fluid');
    assert.equal(pixelRatios.at(-1), 1, 'setRenderProfile caps DPR to fluid maxPixelRatio');
    core.setRenderProfile('balanced');
    assert.equal(pixelRatios.at(-1), 1.5, 'setRenderProfile caps DPR to balanced maxPixelRatio');
    core.dispose();
  } finally {
    globalThis.window = previousWindow;
  }

  // BUG 2: FlameCore animation loop passes bounded dt in [0, 0.1] to lens.tick.
  const previousDocument = globalThis.document;
  globalThis.document = { hidden: false };
  const { core } = harness();
  try {
    const seenDt = [];
    core.lens = new Lens();
    core.lens.set(true);
    const originalTick = core.lens.tick.bind(core.lens);
    core.lens.tick = (dt, fire, flash) => { seenDt.push(dt); return originalTick(dt, fire, flash); };
    core.start();
    const base = core.lastTime;
    core.renderer.animationLoop(base - 120);
    core.renderer.animationLoop(core.lastTime + 200);
    core.renderer.animationLoop(core.lastTime + 16);
    assert.deepEqual(seenDt, [0, 0.1, 0.016], 'lens.tick receives clamped non-negative interval');
    assert.ok(Number.isFinite(core.renderer.toneMappingExposure), 'exposure remains finite');
  } finally {
    core.dispose();
    globalThis.document = previousDocument;
  }
  console.log('core-quality: OK (profile bounds, DPR cap, bounded lens dt; CPU only)');
}
