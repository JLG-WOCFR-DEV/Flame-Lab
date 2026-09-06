#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  VISUAL_INTERACTION_RESOLVE_METHOD,
  applyVisualInteractionContributions,
  visualInteractionContribution,
} from '../src/interactions/visualInteractionModel.ts';

assert.equal(VISUAL_INTERACTION_RESOLVE_METHOD, 'local-visual-interaction-resolve-v1');

const base = { density: 0.8, temperature: 4, age: 1.5 };
const ignition = visualInteractionContribution({
  kind: 'ignition',
  distance: 0,
  radius: 0.45,
  amountPerSecond: 1,
}, 1 / 120);
const water = visualInteractionContribution({
  kind: 'water',
  distance: 0,
  radius: 0.45,
  amountPerSecond: 1,
}, 1 / 120);
const fuel = visualInteractionContribution({
  kind: 'liquid-fuel',
  distance: 0,
  radius: 0.45,
  amountPerSecond: 1,
}, 1 / 120);

const ignited = applyVisualInteractionContributions(base, [ignition]);
assert.ok(ignited.temperature > base.temperature);
assert.ok(ignited.density > base.density);
assert.ok(ignited.age < base.age);

const cooled = applyVisualInteractionContributions(base, [water]);
assert.ok(cooled.temperature < base.temperature);
assert.ok(cooled.density < base.density);
assert.equal(cooled.age, base.age);

const fueled = applyVisualInteractionContributions(base, [fuel]);
assert.ok(fueled.density > base.density);
assert.ok(fueled.temperature > base.temperature);
assert.ok(
  fueled.temperature - base.temperature < ignited.temperature - base.temperature,
  'cold visual fuel must add far less heat than ignition',
);

const outside = visualInteractionContribution({
  kind: 'water',
  distance: 0.5,
  radius: 0.45,
  amountPerSecond: 4,
}, 1 / 120);
assert.equal(outside.influence, 0);
assert.deepEqual(applyVisualInteractionContributions(base, [outside]), base);

const saturated = applyVisualInteractionContributions(
  { density: 0.01, temperature: 0.02, age: 2 },
  Array.from({ length: 8 }, () => water),
);
assert.deepEqual(saturated, { density: 0, temperature: 0, age: 0 });
assert.ok(Object.values(saturated).every(Number.isFinite));

console.log('[visual-interactions:behavior] chaleur, refroidissement et fuel VFX locaux bornés vérifiés.');
