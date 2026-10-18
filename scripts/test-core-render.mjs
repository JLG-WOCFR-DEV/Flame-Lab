// C14: CPU mirror/admission tests. GPU compilation and look need the browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three/webgpu';
import { boundedTemporalBlend, resolveTemporalSample, TemporalHistory } from '../src/core/render/temporalBlend.ts';
import { TemporalVolumeNode } from '../src/core/render/TemporalVolumeNode.ts';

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
