import assert from 'node:assert/strict';
import { Matrix4 } from 'three';
import { TemporalViewHistory } from '../src/volume/temporalViewHistory.ts';
import { sanitizeVolumeControls } from '../src/scene/sceneDocument.ts';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
// Same real-config loader as the existing scene-library behavior test.
const source = await readFile(new URL('../src/components/volumeControlConfig.ts', import.meta.url), 'utf8');
const code = stripTypeScriptTypes(source.replace("'../volume/domain'", JSON.stringify(new URL('../src/volume/domain.ts', import.meta.url).href)));
const { DEFAULT_VOLUME_CONTROLS } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const history = new TemporalViewHistory();
const world = new Matrix4(), projection = new Matrix4();
const update = (width = 1280, height = 900, scale = .65) =>
  history.update(world.elements, projection.elements, width, height, scale);
assert.equal(update(), true, 'first image never admits history');
assert.equal(update(), false, 'fixed camera admits history');
world.elements[12] = 1e-6; assert.equal(update(), false, 'sub-epsilon camera noise');
world.elements[12] = .01; assert.equal(update(), true, 'camera translation resets');
assert.equal(update(), false, 'weight is restored on the next held frame');
world.makeRotationY(.01); assert.equal(update(), true, 'continuous orbit resets every changed frame');
world.makeRotationY(.02); assert.equal(update(), true);
projection.elements[0] = 1.2; assert.equal(update(), true, 'FOV/projection resets');
assert.equal(update(1281), true); assert.equal(update(1281), false);
assert.equal(update(1281, 901), true);
assert.equal(update(1281, 901, .5), true, 'adaptive render scale resets');
history.reset(); assert.equal(update(1281, 901, .5), true, 'scene/reset invalidation');
assert.equal(DEFAULT_VOLUME_CONTROLS.temporalDenoise, false, 'serialized legacy default is untouched');
assert.equal(sanitizeVolumeControls({}, { ...DEFAULT_VOLUME_CONTROLS, temporalDenoise: true }).temporalDenoise,
  false, 'missing old-scene field must not inherit the new live profile');
assert.equal(sanitizeVolumeControls({ temporalDenoise: 'true' }, { ...DEFAULT_VOLUME_CONTROLS, temporalDenoise: true }).temporalDenoise, false);
assert.equal(sanitizeVolumeControls({ temporalDenoise: true }, DEFAULT_VOLUME_CONTROLS).temporalDenoise, true);
console.log('[temporal-view-history] fixed view, orbit, FOV, viewport, scale and explicit reset PASS; CPU only.');
