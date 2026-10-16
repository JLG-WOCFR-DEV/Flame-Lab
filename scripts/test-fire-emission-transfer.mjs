import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const root = process.cwd();
const {
  FIRE_FOOT_FLOOR_GAIN,
  FIRE_FOOT_ROLLOFF_METHOD,
  FIRE_TEMPERATURE_SOFT_KNEE,
  FIRE_TEMPERATURE_TRANSFER_METHOD,
  FIRE_TONGUE_METHOD,
  SMOKE_COLUMN_FLOOR_GAIN,
  SMOKE_COLUMN_GAP_METHOD,
  fireFootEmissionGain,
  fireTongueRadiance,
  normalizeFireTemperature,
  smokeColumnFloorGain,
} = await import(pathToFileURL(join(root, 'src/volume/fireEmissionTransfer.ts')).href);

assert.equal(FIRE_TEMPERATURE_TRANSFER_METHOD, 'soft-knee-rational-v1');
assert.equal(FIRE_TEMPERATURE_SOFT_KNEE, 2);
assert.equal(normalizeFireTemperature(-1), 0);
assert.equal(normalizeFireTemperature(0), 0);
assert.equal(normalizeFireTemperature(Number.NaN), 0);
assert.equal(normalizeFireTemperature(10), 5 / 6);

const modelTemperatures = [0, 0.25, 1, 2, 4, 8, 10, 12];
const responses = modelTemperatures.map((temperature) => normalizeFireTemperature(temperature));
for (let index = 0; index < responses.length; index += 1) {
  assert.ok(Number.isFinite(responses[index]), 'response must stay finite');
  assert.ok(responses[index] >= 0 && responses[index] < 1, 'response must stay in [0, 1)');
  if (index > 0) {
    assert.ok(responses[index] > responses[index - 1], 'response must be strictly monotonic');
  }
}

const defaultGlowPower = 6 - 3.6;
assert.ok(
  normalizeFireTemperature(10) ** defaultGlowPower < 1,
  'default hot-source radiance factor must remain bounded',
);

assert.equal(FIRE_FOOT_ROLLOFF_METHOD, 'hot-core-floor-band-v1');
assert.equal(fireFootEmissionGain(Number.NaN, 1), 1);
assert.equal(fireFootEmissionGain(0, Number.NaN), 1);
assert.equal(fireFootEmissionGain(0, 0), 1, 'cold smoke on the floor stays uncapped');
assert.equal(fireFootEmissionGain(2, 1), 1, 'hot core above the band is full');
assert.ok(Math.abs(fireFootEmissionGain(0, 1) - FIRE_FOOT_FLOOR_GAIN) < 1e-6);
const braiseLook = normalizeFireTemperature(3.4);
const brasierLook = normalizeFireTemperature(12);
assert.ok(fireFootEmissionGain(0, braiseLook, 14) > 0.85, 'low braise keeps its floor glow');
assert.equal(fireFootEmissionGain(0, brasierLook, 0), 1, 'unlit smoke is not capped');
assert.ok(fireFootEmissionGain(0, brasierLook) < 0.12, 'brasier foot is calmed');
assert.ok(fireFootEmissionGain(0.4, brasierLook) < 0.35, 'the lower seed stays dim');
assert.ok(fireFootEmissionGain(1.7, brasierLook) > 0.95, 'above the seed the core is full');
assert.ok(
  fireFootEmissionGain(0.2, brasierLook) > fireFootEmissionGain(0, brasierLook),
  'the cap lifts with height',
);

assert.equal(FIRE_TONGUE_METHOD, 'cool-tongue-shoulder-v1');
assert.equal(fireTongueRadiance(Number.NaN, 2), 0);
assert.equal(fireTongueRadiance(0.4, Number.NaN), 0);
assert.equal(fireTongueRadiance(0.4, 2, Number.NaN), 0);

const torchePower = 6 - 3.7;
for (const look of [0.05, 0.1, 0.2, 0.35, 0.55, 0.8]) {
  const crushed = look ** torchePower;
  assert.ok(
    Math.abs(fireTongueRadiance(look, torchePower, 0) - crushed) < 1e-9,
    'unlit smoke stays on the power curve',
  );
}
const tongue = fireTongueRadiance(0.28, torchePower, 36);
const tongueCrushed = 0.28 ** torchePower;
assert.ok(tongue > tongueCrushed * 1.4, 'a lit cooling tongue is brighter than look^power');
for (const look of [0.6, 0.75, 0.9]) {
  assert.ok(
    Math.abs(fireTongueRadiance(look, torchePower, 40) - look ** torchePower) < 1e-9,
    'the hot core is unchanged',
  );
}
const braiseLookTongue = normalizeFireTemperature(3.4);
assert.ok(
  Math.abs(fireTongueRadiance(braiseLookTongue, 6 - 4.05, 14) - braiseLookTongue ** (6 - 4.05)) < 1e-9,
  'low braise does not grow a torch tongue',
);
for (const power of [1, 1.95, torchePower, 5]) {
  for (const intensity of [0, 14, 40]) {
    let previous = -1;
    for (let step = 0; step <= 40; step += 1) {
      const radiance = fireTongueRadiance(step / 40, power, intensity);
      assert.ok(Number.isFinite(radiance) && radiance >= 0, 'tongue radiance stays finite');
      assert.ok(radiance + 1e-9 >= previous, `tongue radiance stays monotonic (p=${power}, i=${intensity})`);
      previous = radiance;
    }
  }
}

assert.equal(SMOKE_COLUMN_GAP_METHOD, 'buoyant-smoke-floor-gap-v1');
assert.equal(smokeColumnFloorGain(Number.NaN, 0.8, 0), 1);
assert.equal(smokeColumnFloorGain(0, Number.NaN, 0), 1);
const coldSmoke = normalizeFireTemperature(0.22);
const columnLook = normalizeFireTemperature(8.4);
assert.equal(smokeColumnFloorGain(0, coldSmoke, 0), 1, 'cold smoke stays on the plate');
assert.ok(
  Math.abs(smokeColumnFloorGain(0, columnLook, 0) - SMOKE_COLUMN_FLOOR_GAIN) < 1e-6,
  'a hot unlit column keeps only a thin floor contact',
);
assert.ok(smokeColumnFloorGain(0.8, columnLook, 0) > 0.98, 'the column is full above the gap');
assert.equal(smokeColumnFloorGain(0, columnLook, 36), 1, 'a lit flame is not lifted off the plate');
assert.equal(smokeColumnFloorGain(0, normalizeFireTemperature(3.4), 14), 1, 'low braise stays on the floor');
let previousGap = -1;
for (let step = 0; step <= 20; step += 1) {
  const gain = smokeColumnFloorGain(step / 10, columnLook, 0);
  assert.ok(gain + 1e-9 >= previousGap, 'the column gap opens upward');
  previousGap = gain;
}

console.log('[fire-emission-transfer:behavior] bounded monotonic soft-knee response verified.');
