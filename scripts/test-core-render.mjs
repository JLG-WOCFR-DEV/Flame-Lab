// C14: CPU mirror/admission tests. GPU compilation and look need the browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { boundedTemporalBlend, resolveTemporalSample, TemporalHistory } from '../src/core/render/temporalBlend.ts';
import { TemporalVolumeNode } from '../src/core/render/TemporalVolumeNode.ts';
import { FlameVolumeRenderer } from '../src/core/render/FlameVolumeRenderer.ts';
import { DEFAULT_RENDER } from '../src/core/render/flameShading.ts';
import { BLUE_VISIBILITY_EPSILON, SOOT_VISIBILITY_EPSILON, OCCUPANCY_BLOCK,
  buildOccupancy, cellVisible, dilateOccupancy, cellExitDistance, maxCoarseCrossings,
  occupancyDims, skippedSamples, skipSupportsDetail } from '../src/core/render/emptySpace.ts';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} ≠ ${expected}`);
const taps = (pixel) => Array.from({ length: 9 }, () => [...pixel]);
const identity = () => new THREE.Matrix4().elements;
const history = () => new TemporalHistory([-0.5, 0, -0.5], [1, 2, 1]);
const update = (state, matrix = identity(), options = {}) => state.update(matrix,
  options.width ?? 640, options.height ?? 450, options.time ?? 1, options.blend ?? 0.8, options.reduced ?? false);

test('linear HDR and opacity use the same exponential weight, without clamping radiance to one', () => {
  const current = [4, 2, 0.5, 0.2], previous = [8, 4, 1, 0.6];
  const neighbourhood = taps(current);
  neighbourhood[0] = [10, 10, 10, 1];
  const result = resolveTemporalSample(current, previous, neighbourhood, 0.8);
  [7.2, 3.6, 0.9, 0.52].forEach((value, i) => near(result[i], value));
  assert.deepEqual(current, [4, 2, 0.5, 0.2]);
  assert.deepEqual(previous, [8, 4, 1, 0.6]);
});

test('3×3 bounds clamp every history channel; a vanished flame leaves no history in empty neighbourhoods', () => {
  const current = [2, 4, 6, 0.3];
  const neighbourhood = taps(current);
  neighbourhood[8] = [3, 3, 7, 0.4]; // diagonal participates
  const result = resolveTemporalSample(current, [100, -100, 50, 1], neighbourhood, 0.8);
  [2.8, 3.2, 6.8, 0.38].forEach((value, i) => near(result[i], value));
  assert.deepEqual(resolveTemporalSample([0, 0, 0, 0], [10, 8, 1, 1], taps([0, 0, 0, 0]), 0.95), [0, 0, 0, 0]);
});

test('rollback returns current exactly even with invalid unused history; weight has finite safe bounds', () => {
  const current = [5, 3, 1, 0.1];
  assert.deepEqual(resolveTemporalSample(current, [NaN, NaN, NaN, NaN], [], 0), current);
  for (const value of [NaN, Infinity, -1]) assert.equal(boundedTemporalBlend(value), 0);
  assert.equal(boundedTemporalBlend(1), 0.95);
  assert.equal(boundedTemporalBlend(0.8), 0.8);
});

test('stable jitter variance falls while exponential response and fixed colours stay correct', () => {
  const neighbourhood = taps([0, 0, 0, 0]);
  neighbourhood[0] = [2, 2, 2, 1];
  let previous = [1, 1, 1, 0.5], rawSquared = 0, resolvedSquared = 0;
  for (let frame = 0; frame < 100; frame++) {
    const value = frame % 2 ? 1.2 : 0.8;
    previous = resolveTemporalSample([value, value, value, 0.5], previous, neighbourhood, 0.8);
    if (frame >= 20) { rawSquared += (value - 1) ** 2; resolvedSquared += (previous[0] - 1) ** 2; }
  }
  assert.ok(resolvedSquared < rawSquared * 0.02);
  previous = [0, 0, 0, 0];
  for (let frame = 1; frame <= 8; frame++) {
    previous = resolveTemporalSample([1, 1, 1, 0.5], previous, neighbourhood, 0.8);
    near(previous[0], 1 - 0.8 ** frame);
  }
});

test('first frame, size/scale, simulated rewind, reduced motion and rollback all discard stale history', () => {
  const state = history();
  assert.equal(update(state), 0);
  assert.equal(update(state), 0.8);
  assert.equal(update(state, identity(), { width: 320 }), 0);
  assert.equal(update(state, identity(), { width: 320 }), 0.8);
  assert.equal(update(state, identity(), { width: 320, height: 225 }), 0);
  assert.equal(update(state, identity(), { time: 0 }), 0);
  assert.equal(update(state, identity(), { reduced: true }), 0);
  assert.equal(update(state, identity(), { reduced: true }), 0);
  assert.equal(update(state), 0);
  assert.equal(update(state), 0.8);
  assert.equal(update(state, identity(), { blend: 0 }), 0);
  assert.equal(update(state), 0);
  state.reset(); assert.equal(update(state), 0);
  // Recipe/tier rebuilds own a new state, never share the old one's samples.
  assert.equal(update(history()), 0);
});

test('translation, rotation, zoom and cumulative subpixel drift invalidate in volume pixel units', () => {
  const state = history(); update(state);
  const translated = identity(); translated[12] = 0.001; // 0.32px
  assert.equal(update(state, translated), 0.8);
  translated[12] = 0.002; assert.equal(update(state, translated), 0.8);
  translated[12] = 0.003; assert.equal(update(state, translated), 0); // cumulative 0.96px
  assert.equal(update(state, translated), 0.8);
  for (const matrix of [new THREE.Matrix4().makeRotationY(0.02), new THREE.Matrix4().makeScale(1.02, 1.02, 1)]) {
    assert.equal(update(state, matrix.elements), 0);
  }
  const crossing = identity(); crossing[15] = -1;
  assert.equal(update(state, crossing), 0);
});

test('effect bypass schedules no render, reduced motion too; owned targets/material dispose once', () => {
  const source = new THREE.Texture();
  const node = new TemporalVolumeNode({ value: source }, new THREE.PerspectiveCamera(), new THREE.Vector3(), new THREE.Vector3(1, 2, 1));
  const properties = {};
  node.setup({ getNodeProperties: () => properties, getSharedContext: () => ({}) });
  assert.equal(properties.inputNode, node.inputNode, 'outer graph renders the current volume even when resolve is bypassed');
  const events = [];
  for (const target of node.targets) target.addEventListener('dispose', () => events.push('target'));
  node.material.addEventListener('dispose', () => events.push('material'));
  const renderer = new Proxy({}, { get() { assert.fail('bypass must not access renderer'); } });
  node.prepare(1, 0, false); node.updateBefore({ renderer });
  assert.equal(node.output.value, source);
  node.prepare(1, 0.8, true); node.updateBefore({ renderer });
  assert.equal(node.output.value, source);
  node.dispose(); node.dispose(); node.updateBefore({ renderer });
  assert.deepEqual(events, ['target', 'target', 'material']);
  source.dispose();
});

test('occupancy visibility mirrors the three strict thresholds and responds to look edits', () => {
  const p = { sootExtinction: 8, heatFloor: 0.55, blueStrength: 0.03 }, h = 0.02;
  assert.equal(cellVisible(0.55, 0, 0, h, p), false);
  assert.equal(cellVisible(0.5501, 0, 0, h, p), true);
  const soot = SOOT_VISIBILITY_EPSILON / (p.sootExtinction * h);
  const reaction = BLUE_VISIBILITY_EPSILON / p.blueStrength;
  assert.equal(cellVisible(0, soot * 0.99, reaction * 0.99, h, p), false);
  assert.equal(cellVisible(0, soot * 1.01, 0, h, p), true);
  assert.equal(cellVisible(0, 0, reaction * 1.01, h, p), true);
  assert.equal(cellVisible(0, 4, 4, h, { ...p, sootExtinction: 0, blueStrength: 0 }), false);
  assert.equal(cellVisible(-1, -1, -1, h, p), false);
});

test('4³ max handles partial blocks, solids and 3³ dilation without wrapping or mutation', () => {
  const d = [17, 13, 9], cd = occupancyDims(d);
  assert.deepEqual(cd, [5, 4, 3]);
  const s = new Float32Array(d[0] * d[1] * d[2] * 4), solid = new Uint8Array(s.length / 4);
  const idx = (x, y, z) => x + d[0] * (y + d[1] * z);
  s[idx(16, 12, 8) * 4 + 1] = 1;
  solid[idx(0, 0, 0)] = 255;
  const raw = buildOccupancy(s, d, 0.1, DEFAULT_RENDER, solid);
  assert.equal(raw.reduce((a, b) => a + b), 2);
  assert.equal(raw[0], 1); assert.equal(raw.at(-1), 1);
  const dilated = dilateOccupancy(raw, cd);
  assert.equal(dilated.reduce((a, b) => a + b), 16);
  assert.equal(raw.reduce((a, b) => a + b), 2);
  const centre = new Float32Array(125); centre[62] = 1;
  assert.equal(dilateOccupancy(centre, [5, 5, 5]).reduce((a, b) => a + b), 27);
  const corner = new Float32Array(125); corner[0] = 1;
  assert.equal(dilateOccupancy(corner, [5, 5, 5]).reduce((a, b) => a + b), 8);
  assert.equal(skipSupportsDetail(7), true);
  for (const amplitude of [7.01, 8, Infinity, NaN]) assert.equal(skipSupportsDetail(amplitude), false);
  // Worst-case displacement + trilinear radius fits within one 4-cell halo.
  assert.ok(7 * 0.5 + 0.5 <= OCCUPANCY_BLOCK);
});

test('cell exit handles signed, parallel, boundary and corner rays; lattice and iteration budget stay bounded', () => {
  near(cellExitDistance([0.25, 1.5, 3.75], [1, 0, 0]), 0.75);
  near(cellExitDistance([0.25, 1.5, 3.75], [-1, 0, 0]), 0.25);
  near(cellExitDistance([0, 1, 2], [0, 0, 1]), 1);
  near(cellExitDistance([0, 1, 2], [-1, 0, 0]), 0);
  near(cellExitDistance([0.5, 0.5, 0.5], [1, -1, 1]), 0.5);
  assert.ok(Number.isFinite(cellExitDistance([0, 0, 0], [0, 0, 0])));
  for (const direction of [[1, 0, 0], [-1, 0, 0], [1, 0.7, -0.4]]) {
    const ds = 0.13, jitter = 0.37, start = [0.2, 1.2, 2.2];
    let sample = 0, iterations = 0;
    const d = [10, 10, 10];
    while (sample < 96) {
      const t = (sample + jitter) * ds;
      const p = start.map((v, a) => v + direction[a] * t);
      if (p.some((v) => v < 0 || v >= 10)) break;
      const distance = cellExitDistance(p, direction);
      const count = skippedSamples(distance, ds, 1);
      assert.ok(count >= 1);
      assert.ok(count * ds > distance);
      sample += count;
      assert.ok(++iterations <= 96 + maxCoarseCrossings(d));
    }
  }
  assert.equal(skippedSamples(0, 0.1, 1), 1);
});

test('renderer rollback dispatches only light; occupancy precedes light; owned passes dispose once', () => {
  const calls = [], owned = [];
  const solver = { grid: { dims: [16, 32, 16], cellSize: 0.1 },
    bounds: { min: new THREE.Vector3(-0.8, 0, -0.8), size: new THREE.Vector3(1.6, 3.2, 1.6) },
    scalars: new THREE.Storage3DTexture(16, 32, 16), solidMask: new THREE.Data3DTexture(), noise: new THREE.Data3DTexture() };
  const volume = new FlameVolumeRenderer({ renderer: { compute: (pass) => calls.push(pass.name) },
    solver, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera() });
  volume.pipeline.render = () => calls.push('render');
  for (const texture of [volume.occupancyRaw, volume.occupancy]) {
    assert.deepEqual([texture.format, texture.type, texture.minFilter], [THREE.RedFormat, THREE.FloatType, THREE.NearestFilter]);
    texture.addEventListener('dispose', () => owned.push(texture.name));
  }
  // The scene pass feeds the depth clip and composite; RenderPipeline does not free it.
  for (const [name, target] of [['scene', volume.scenePass.renderTarget], ['volume', volume.volumePass.renderTarget]]) {
    target.addEventListener('dispose', () => owned.push(name));
  }
  assert.equal(volume.params.emptySpaceSkip, 1);
  volume.render(1);
  assert.deepEqual(calls, ['core/occupancy-reduce', 'core/occupancy-dilate', 'core/light-volume', 'render']);
  calls.length = 0; volume.setParams({ emptySpaceSkip: 0 }); volume.render(1);
  assert.deepEqual(calls, ['core/light-volume', 'render']);
  calls.length = 0; volume.setParams({ emptySpaceSkip: 1, detailAmplitude: 8 }); volume.render(1);
  assert.deepEqual(calls, ['core/light-volume', 'render']);
  volume.dispose(); volume.dispose(); calls.length = 0; volume.render(1);
  assert.deepEqual(owned.sort(), ['core/occupancy', 'core/occupancy-raw', 'scene', 'volume']); assert.equal(calls.length, 0);
  solver.scalars.dispose(); solver.solidMask.dispose(); solver.noise.dispose();
});
