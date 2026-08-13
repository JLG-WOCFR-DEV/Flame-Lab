import assert from 'node:assert/strict';
import {
  createDeterministicBakeFrames,
  createDeterministicBakeSidecar,
  deriveStraightAlphaPixels,
  sanitizeDeterministicBakeOptions,
} from '../src/volume/deterministicBake.ts';
import { createParameterVariationManifest } from '../src/volume/variationLab.ts';

const options = sanitizeDeterministicBakeOptions({
  frameCount: 4,
  fps: 24,
  startTime: 0.1,
  columns: 2,
  seed: 42,
});
const frames = createDeterministicBakeFrames(options, 1 / 120);
assert.deepEqual(frames.map((frame) => frame.simulationStep), [12, 17, 22, 27]);
const pixels = deriveStraightAlphaPixels(new Uint8ClampedArray([
  0, 0, 0, 255,
  128, 64, 0, 255,
]), 0);
assert.deepEqual([...pixels.slice(0, 4)], [0, 0, 0, 0]);
assert.deepEqual([...pixels.slice(4, 7)], [255, 128, 0]);
assert.equal(pixels[7], 128);
const sidecar = createDeterministicBakeSidecar({
  applicationVersion: 'test',
  options,
  frameSize: [64, 32],
  camera: { position: [1, 2, 3], quaternion: [0, 0, 0, 1], fov: 52 },
  controlsFingerprint: 'abc',
  frames,
  generatedAt: '2026-01-01T00:00:00.000Z',
});
assert.deepEqual(sidecar.atlasSize, [128, 64]);

const variationInput = {
  seed: 42,
  count: 4,
  simulationTime: 1.5,
  camera: { position: [1, 2, 3], quaternion: [0, 0, 0, 1], fov: 52 },
  parameters: [
    { key: 'buoyancy', minimum: 0.5, maximum: 2 },
    { key: 'turbulence', minimum: 0, maximum: 1 },
  ],
};
const first = createParameterVariationManifest(variationInput);
const second = createParameterVariationManifest(variationInput);
assert.deepEqual(first, second);
assert.equal(new Set(first.variations.map((item) => item.overrides.buoyancy)).size, 4);
console.log('[deterministic-bake:behavior] schedule, alpha, sidecar and fixed-seed variations verified.');
