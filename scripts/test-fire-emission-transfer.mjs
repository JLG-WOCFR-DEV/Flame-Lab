import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const root = process.cwd();
const {
  FIRE_TEMPERATURE_SOFT_KNEE,
  FIRE_TEMPERATURE_TRANSFER_METHOD,
  normalizeFireTemperature,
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

console.log('[fire-emission-transfer:behavior] bounded monotonic soft-knee response verified.');
