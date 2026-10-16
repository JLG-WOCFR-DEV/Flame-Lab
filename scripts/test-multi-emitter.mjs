import assert from 'node:assert/strict';
import {
  advanceEmitterLifecycle,
  allocateEmitterSampleBudget,
  beginExtinction,
  beginIgnition,
  sanitizeEmitterSettings,
  isEmitterSourceActive,
} from '../src/volume/multiEmitter.ts';

const exact = allocateEmitterSampleBudget([
  { id: 'a', requested: 512, enabled: true },
  { id: 'b', requested: 256, enabled: true },
], 1024);
assert.equal(exact.get('a'), 512);
assert.equal(exact.get('b'), 256);

const constrained = allocateEmitterSampleBudget([
  { id: 'a', requested: 4096, enabled: true },
  { id: 'b', requested: 2048, enabled: true },
  { id: 'c', requested: 512, enabled: true },
  { id: 'off', requested: 4096, enabled: false },
], 4096);
assert.equal([...constrained.values()].reduce((sum, value) => sum + value, 0), 4096);
assert.equal(constrained.get('off'), 0);
assert.ok(constrained.get('a') > constrained.get('b'));
assert.ok(constrained.get('b') > constrained.get('c'));

const settings = sanitizeEmitterSettings({
  smokeDensity: Number.NaN,
  temperature: Infinity,
  surfaceEmissionRate: -4,
  surfaceSampleCount: 1,
  motionBoost: 4,
  windStrength: -2,
  autoRotate: true,
  ignitionDuration: 0,
  extinctionDuration: 0,
  timelineEnabled: true,
  igniteAt: 4,
  extinguishAt: 2,
});
assert.equal('vfxSeedShape' in settings, false, 'old sources serialize no new setting');
assert.deepEqual(sanitizeEmitterSettings({ ...settings, vfxSeedShape: undefined }), settings);
assert.equal(sanitizeEmitterSettings({ ...settings, vfxSeedShape: 'upward-disc-v1' }).vfxSeedShape, 'upward-disc-v1');
for (const vfxSeedShape of [null, false, true, 1, 'upward-disc-v2', {}]) {
  assert.throws(() => sanitizeEmitterSettings({ ...settings, vfxSeedShape }), /VFX inconnue/);
}
assert.equal(isEmitterSourceActive({ settings: {}, envelope: 1 }), true);
for (const state of ['cold', 'spent', 'unavailable']) {
  assert.equal(isEmitterSourceActive({ settings: { floorFilmSource: {} }, envelope: 1, floorFilmSourceState: state }), false,
    'a lifecycle envelope cannot keep a finite source active after its hot stock is gone');
}
assert.equal(isEmitterSourceActive({ settings: { floorFilmSource: {} }, envelope: 1, floorFilmSourceState: 'active' }), true);
assert.equal(settings.smokeDensity, 0);
assert.equal(settings.temperature, 0);
assert.equal(settings.surfaceEmissionRate, 0);
assert.equal(settings.surfaceSampleCount, 128);
assert.equal(settings.motionBoost, 0.5);
assert.equal(settings.windStrength, 0);
assert.ok(settings.extinguishAt > settings.igniteAt);

let runtime = beginIgnition({ state: 'off', envelope: 0 });
runtime = advanceEmitterLifecycle(runtime, { ...settings, ignitionDuration: 1 }, 0.25);
assert.equal(runtime.state, 'igniting');
assert.equal(runtime.envelope, 0.25);
runtime = advanceEmitterLifecycle(runtime, { ...settings, ignitionDuration: 1 }, 0.75);
assert.deepEqual(runtime, { state: 'burning', envelope: 1 });
runtime = beginExtinction(runtime);
runtime = advanceEmitterLifecycle(runtime, { ...settings, extinctionDuration: 2 }, 1);
assert.equal(runtime.state, 'extinguishing');
assert.equal(runtime.envelope, 0.5);
runtime = advanceEmitterLifecycle(runtime, { ...settings, extinctionDuration: 2 }, 1);
assert.deepEqual(runtime, { state: 'off', envelope: 0 });

// Engine records use `lifecycle`, not `state`. Mapping must keep burning envelopes alive.
function mapRecordLifecycle(record) {
  return {
    state: record.lifecycle ?? record.state ?? 'off',
    envelope: Number.isFinite(record.envelope) ? record.envelope : 0,
  };
}
const burningRecord = { lifecycle: 'burning', envelope: 1 };
const advanced = advanceEmitterLifecycle(
  mapRecordLifecycle(burningRecord),
  { ...settings, ignitionDuration: 0.65, extinctionDuration: 1.1 },
  1 / 120,
);
assert.deepEqual(advanced, { state: 'burning', envelope: 1 });
// Passing the raw engine record (missing `state`) incorrectly extinguishes.
const wrongShape = advanceEmitterLifecycle(
  burningRecord,
  { ...settings, ignitionDuration: 0.65, extinctionDuration: 1.1 },
  1 / 120,
);
assert.equal(wrongShape.state, 'off');
assert.equal(wrongShape.envelope, 0);

console.log('[multi-emitter:behavior] sample budgeting, sanitization and lifecycle verified.');
