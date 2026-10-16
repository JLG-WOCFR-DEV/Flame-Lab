#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  VOLUME_DOMAIN_LIMITS,
  VOLUME_DOMAIN_PRESETS,
  VOLUME_FLOOR_Y,
  fitVolumeDomainToEmitterBounds,
  sanitizeVolumeDomain,
} from '../src/volume/domain.ts';

const almostEqual = (actual, expected, epsilon = 1e-12) => {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `expected ${actual} to be within ${epsilon} of ${expected}`,
  );
};

const standard = sanitizeVolumeDomain(VOLUME_DOMAIN_PRESETS.standard.values);
assert.deepEqual(
  {
    width: standard.width,
    height: standard.height,
    depth: standard.depth,
    centerX: standard.centerX,
    centerZ: standard.centerZ,
    bottomOffset: standard.bottomOffset,
  },
  {
    width: 12,
    height: 12,
    depth: 24,
    centerX: 0,
    centerZ: 0,
    bottomOffset: 0,
  },
);
almostEqual(standard.bottomY, VOLUME_FLOOR_Y);
almostEqual(standard.centerY, VOLUME_FLOOR_Y + 6);
almostEqual(standard.diagonal, Math.hypot(12, 12, 24));

const clamped = sanitizeVolumeDomain({
  domainWidth: Number.POSITIVE_INFINITY,
  domainHeight: -100,
  domainDepth: 1_000,
  domainCenterX: -1_000,
  domainCenterZ: 1_000,
  domainBottomOffset: Number.NaN,
});
assert.equal(clamped.width, VOLUME_DOMAIN_PRESETS.standard.values.domainWidth);
assert.equal(clamped.height, VOLUME_DOMAIN_LIMITS.height.min);
assert.equal(clamped.depth, VOLUME_DOMAIN_LIMITS.depth.max);
assert.equal(clamped.centerX, VOLUME_DOMAIN_LIMITS.centerX.min);
assert.equal(clamped.centerZ, VOLUME_DOMAIN_LIMITS.centerZ.max);
assert.equal(clamped.bottomOffset, VOLUME_DOMAIN_PRESETS.standard.values.domainBottomOffset);

const fitted = fitVolumeDomainToEmitterBounds([4, 2, 6], [3, 5, -2]);
assert.deepEqual(fitted, {
  miniatureDomain: false,
  domainWidth: 8,
  domainHeight: 12,
  domainDepth: 12,
  domainCenterX: 3,
  domainCenterZ: -2,
  domainBottomOffset: 2.7,
  showDomainBounds: true,
});

const oversized = fitVolumeDomainToEmitterBounds([100, 100, 100], [100, 100, -100]);
assert.equal(oversized.domainWidth, VOLUME_DOMAIN_LIMITS.width.max);
assert.equal(oversized.domainHeight, VOLUME_DOMAIN_LIMITS.height.max);
assert.equal(oversized.domainDepth, VOLUME_DOMAIN_LIMITS.depth.max);
assert.equal(oversized.domainCenterX, VOLUME_DOMAIN_LIMITS.centerX.max);
assert.equal(oversized.domainCenterZ, VOLUME_DOMAIN_LIMITS.centerZ.min);
assert.equal(oversized.domainBottomOffset, VOLUME_DOMAIN_LIMITS.bottomOffset.max);

const invalidFit = fitVolumeDomainToEmitterBounds(
  [Number.NaN, Number.NaN, Number.NaN],
  [Number.NaN, Number.NaN, Number.NaN],
);
assert.deepEqual(invalidFit, {
  miniatureDomain: false,
  domainWidth: 12,
  domainHeight: 12,
  domainDepth: 24,
  domainCenterX: 0,
  domainCenterZ: 0,
  domainBottomOffset: 0,
  showDomainBounds: true,
});

console.log('[domain:behavior] presets, sanitization, clamping and emitter fit verified.');
