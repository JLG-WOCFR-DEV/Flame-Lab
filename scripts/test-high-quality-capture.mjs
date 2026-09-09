#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  HIGH_QUALITY_CAPTURE_METHOD,
  sanitizeHighQualityCaptureOptions,
} from '../src/volume/highQualityCapture.ts';

const defaults = {
  raySteps: 22,
  renderScale: 0.52,
  denoise: false,
  denoiseStrength: 0.36,
};

const high = sanitizeHighQualityCaptureOptions({}, defaults);
assert.equal(high.method, HIGH_QUALITY_CAPTURE_METHOD);
assert.equal(high.raySteps, 96);
assert.equal(high.renderScale, 1);
assert.equal(high.denoise, true);
assert.equal(high.denoiseStrength, 0.4);
assert.equal(high.seed, 0x464c);

const bounded = sanitizeHighQualityCaptureOptions({
  raySteps: 999,
  renderScale: 3,
  denoise: false,
  denoiseStrength: -4,
  seed: 999_999,
}, defaults);
assert.equal(bounded.raySteps, 256);
assert.equal(bounded.renderScale, 1);
assert.equal(bounded.denoise, false);
assert.equal(bounded.denoiseStrength, 0);
assert.equal(bounded.seed, 65_535);

const authoredMaximum = sanitizeHighQualityCaptureOptions({}, {
  ...defaults,
  raySteps: 256,
  denoise: true,
  denoiseStrength: 0.7,
});
assert.equal(authoredMaximum.raySteps, 256);
assert.equal(authoredMaximum.denoiseStrength, 0.7);

const withStill = sanitizeHighQualityCaptureOptions({
  still: { framing: 'contain', background: 'transparent', width: 1280, height: 720 },
}, defaults);
assert.equal(withStill.still.framing, 'contain');
assert.equal(withStill.still.background, 'transparent');
assert.equal(withStill.still.width, 1280);

console.log('[high-quality-capture:behavior] fixed seed, HQ defaults and hard bounds verified.');
