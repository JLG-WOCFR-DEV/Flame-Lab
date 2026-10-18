import assert from 'node:assert/strict';
import {
  TONE_LUT_METHOD,
  clampToneLut,
  toneLutContrast,
  toneLutLabel,
  toneLutLift,
} from '../src/volume/toneLut.ts';

assert.equal(TONE_LUT_METHOD, 'aces-contrast-lift-v1');
assert.equal(clampToneLut(0.5), 0.5);
assert.equal(clampToneLut(-2), 0);
assert.equal(clampToneLut(4), 1);
assert.equal(clampToneLut('nope'), 0.5);

assert.equal(toneLutContrast(0.5), 1);
assert.equal(toneLutLift(0.5), 0);
assert.ok(toneLutContrast(0) < 1);
assert.ok(toneLutContrast(1) > 1);
assert.ok(toneLutLift(0) > 0);
assert.ok(toneLutLift(1) < 0);

assert.equal(toneLutLabel(0.1), 'Doux');
assert.equal(toneLutLabel(0.5), 'Neutre');
assert.equal(toneLutLabel(0.9), 'Contrasté');

console.log('[tone-lut:behavior] clamp, identity at 0.5, labels verified.');
