#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  DEFAULT_HIGH_QUALITY_CAPTURE_RAY_STEPS,
  MAX_VOLUME_RAY_STEPS,
  MIN_VOLUME_RAY_STEPS,
} from '../src/volume/renderQualityLimits.ts';
import { sanitizeHighQualityCaptureOptions } from '../src/volume/highQualityCapture.ts';
import { VOLUME_QUALITY_PROFILES } from '../src/volume/quality.ts';

assert.equal(MIN_VOLUME_RAY_STEPS, 8);
assert.equal(MAX_VOLUME_RAY_STEPS, 256);
assert.equal(DEFAULT_HIGH_QUALITY_CAPTURE_RAY_STEPS, 96);
assert.equal(VOLUME_QUALITY_PROFILES.low.defaultRaySteps, 16);
assert.equal(VOLUME_QUALITY_PROFILES.safe.defaultRaySteps, 40);
assert.equal(VOLUME_QUALITY_PROFILES.balanced.defaultRaySteps, 56);
assert.equal(VOLUME_QUALITY_PROFILES.reference.defaultRaySteps, 64);
assert.equal(VOLUME_QUALITY_PROFILES.high.defaultRaySteps, 80);
assert.equal(
  VOLUME_QUALITY_PROFILES.balanced.shadowsEnabled,
  false,
  'Balanced must keep the render-only second shadow raymarch out of interactive editing',
);
assert.equal(VOLUME_QUALITY_PROFILES.reference.shadowsEnabled, true);
assert.equal(VOLUME_QUALITY_PROFILES.high.shadowsEnabled, true);
assert(
  Object.values(VOLUME_QUALITY_PROFILES).every(
    (profile) => profile.defaultRaySteps < MAX_VOLUME_RAY_STEPS,
  ),
  '256 steps remains a manual opt-in budget and is never selected by a quality profile',
);

const defaults = {
  raySteps: 22,
  renderScale: 0.52,
  denoise: false,
  denoiseStrength: 0.36,
};
assert.equal(
  sanitizeHighQualityCaptureOptions({ raySteps: 999 }, defaults).raySteps,
  MAX_VOLUME_RAY_STEPS,
  'capture requests are bounded by the shared authoring limit',
);
assert.equal(
  sanitizeHighQualityCaptureOptions({}, { ...defaults, raySteps: 192 }).raySteps,
  192,
  'an explicitly authored high ray budget is preserved',
);

const threeLightingModel = await readFile(
  new URL('../node_modules/three/src/nodes/functions/VolumetricLightingModel.js', import.meta.url),
  'utf8',
);
assert.match(
  threeLightingModel,
  /uniform\( 'int' \)\.onRenderUpdate\( \( \{ material \} \) => material\.steps \)/,
  'Three r185 must keep ray steps as a dynamic integer uniform',
);
assert.match(
  threeLightingModel,
  /Loop\( steps, \(\) => \{/,
  'Three r185 must loop over the dynamic step uniform',
);

console.log('[volume-raymarch:behavior] shared 8–256 authoring bounds and Three r185 dynamic loop verified.');
