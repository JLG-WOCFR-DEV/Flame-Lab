#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  JET_BUOYANCY_HOLD_END,
  JET_BUOYANCY_HOLD_METHOD,
  JET_BUOYANCY_HOLD_START,
  horizontalJetBuoyancyHold,
} from '../src/volume/jetBuoyancyHold.ts';

assert.equal(JET_BUOYANCY_HOLD_METHOD, 'horizontal-momentum-buoyancy-hold-v1');
assert.equal(horizontalJetBuoyancyHold(0), 1);
assert.equal(horizontalJetBuoyancyHold(-3), 1);
assert.equal(horizontalJetBuoyancyHold(Number.NaN), 1);
assert.equal(horizontalJetBuoyancyHold(JET_BUOYANCY_HOLD_START), 1);
assert.ok(horizontalJetBuoyancyHold(JET_BUOYANCY_HOLD_END) < 0.01);
assert.ok(
  horizontalJetBuoyancyHold(6) < horizontalJetBuoyancyHold(3),
  'faster horizontal flow must loft less',
);
assert.ok(horizontalJetBuoyancyHold(18) < 0.01, 'a directed jet holds its axis');

console.log('[jet-buoyancy-hold:behavior] rest campfire loft vs directed-jet hold verified.');
