#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  describesSoftwareWebGpuAdapter,
  hybridSubstepCapForProfile,
  shouldPreferLowQuality,
  VOLUME_QUALITY_PROFILES,
  VOLUME_SURVIVAL_QUALITY,
} from '../src/volume/quality.ts';
import { isVolumeQuality, VOLUME_QUALITY_VALUES } from '../src/types.ts';
import { VOLUME_QUALITY_OPTIONS } from '../src/components/volumeQualityOptions.ts';
import { MIN_VOLUME_RAY_STEPS } from '../src/volume/renderQualityLimits.ts';

assert.equal(VOLUME_SURVIVAL_QUALITY, 'low');
assert.ok(isVolumeQuality('low'));
assert.deepEqual([...VOLUME_QUALITY_VALUES], ['low', 'safe', 'balanced', 'reference', 'high']);
assert.equal(VOLUME_QUALITY_OPTIONS[0]?.id, 'low');
assert.equal(VOLUME_QUALITY_OPTIONS[0]?.label, 'Économe');

const low = VOLUME_QUALITY_PROFILES.low;
const safe = VOLUME_QUALITY_PROFILES.safe;
assert.equal(low.role, 'interactive');
assert.equal(low.studioFloorFilm, false);
assert.equal(low.environmentIbl, false);
assert.equal(low.interactionParticles, false);
assert.equal(low.shadowsEnabled, false);
assert.equal(low.cheapVolumeSampling, true);
assert.equal(low.maxPixelRatio, 1);
assert.equal(low.defaultBloom, false);
assert.equal(low.defaultDenoise, false);
assert.equal(low.defaultTemporalDenoise, false);
assert.equal(safe.defaultTemporalDenoise, true);
assert.equal(VOLUME_QUALITY_PROFILES.balanced.defaultTemporalDenoise, true);
assert.equal(VOLUME_QUALITY_PROFILES.reference.defaultTemporalDenoise, false);
assert.equal(VOLUME_QUALITY_PROFILES.high.defaultTemporalDenoise, false);
assert.equal(low.maxSimulationSubsteps, 1);
assert.equal(hybridSubstepCapForProfile(low, 4), 1);
assert.equal(hybridSubstepCapForProfile(safe, 4), 4);
assert.ok(low.defaultRaySteps >= MIN_VOLUME_RAY_STEPS);
assert.equal(low.defaultRaySteps, 16);
assert.deepEqual([...low.grid], [40, 40, 80]);
assert.ok(
  low.grid[0] * low.grid[1] * low.grid[2]
    < safe.grid[0] * safe.grid[1] * safe.grid[2],
);
assert.ok(low.estimatedWorkingSetMiB < safe.estimatedWorkingSetMiB * 0.4);
assert.ok(safe.studioFloorFilm);
assert.ok(safe.environmentIbl);
assert.ok(safe.interactionParticles);

assert.equal(
  shouldPreferLowQuality({ quality: 'safe', adapterIsFallback: true }),
  true,
);
assert.equal(
  shouldPreferLowQuality({
    quality: 'safe',
    adapterIsFallback: true,
    qualityPinnedByQuery: true,
  }),
  false,
);
assert.equal(
  shouldPreferLowQuality({ quality: 'balanced', adapterIsFallback: true }),
  false,
);
assert.equal(
  shouldPreferLowQuality({ quality: 'low', adapterIsFallback: true }),
  false,
);
assert.equal(
  shouldPreferLowQuality({ quality: 'safe', adapterIsFallback: false }),
  false,
);
assert.equal(
  describesSoftwareWebGpuAdapter('google inc.', 'swiftshader device', 'SwiftShader'),
  true,
);
assert.equal(
  describesSoftwareWebGpuAdapter('apple', 'apple m4', 'Apple M4'),
  false,
);
assert.equal(
  shouldPreferLowQuality({
    quality: 'safe',
    adapterIsFallback: false,
    adapterDescription: 'Google SwiftShader',
  }),
  true,
);
assert.equal(
  shouldPreferLowQuality({
    quality: 'safe',
    adapterIsFallback: false,
    deviceMemoryGiB: 2,
  }),
  true,
);
assert.equal(
  shouldPreferLowQuality({
    quality: 'safe',
    adapterIsFallback: false,
    deviceMemoryGiB: 8,
  }),
  false,
);
assert.equal(
  shouldPreferLowQuality({
    quality: 'balanced',
    adapterIsFallback: false,
    adapterDescription: 'llvmpipe',
    deviceMemoryGiB: 1,
  }),
  false,
);
assert.equal(
  shouldPreferLowQuality({
    quality: 'safe',
    adapterIsFallback: false,
    adapterDescription: 'Microsoft Basic Render Driver',
    qualityPinnedByQuery: true,
  }),
  false,
);

console.log('[volume-quality-low:behavior] profil Économe, flags de survie et repli auto vérifiés.');
