#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  VISUAL_INTERACTION_RESOLVE_METHOD,
  applyVisualInteractionContributions,
  flamethrowerConeRadius,
  visualInteractionCapsuleInfluence,
  visualInteractionContribution,
} from '../src/interactions/visualInteractionModel.ts';

assert.equal(VISUAL_INTERACTION_RESOLVE_METHOD, 'local-visual-interaction-resolve-v3');

const base = { density: 0.8, temperature: 4, age: 1.5, fuel: 0.4 };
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
assert.ok(cooled.fuel < base.fuel);
assert.equal(cooled.age, base.age);

const fueled = applyVisualInteractionContributions(base, [fuel]);
assert.ok(fueled.fuel > base.fuel, 'liquid fuel must deposit unburnt fuel');
assert.ok(
  fueled.temperature - base.temperature < 0.05,
  'cold visual fuel must not auto-ignite',
);
assert.ok(fueled.density >= base.density);

const flamethrower = visualInteractionContribution({
  kind: 'flamethrower',
  distance: 0,
  radius: 0.45,
  amountPerSecond: 1,
}, 1 / 120);
const sprayed = applyVisualInteractionContributions(base, [flamethrower]);
assert.ok(sprayed.fuel > base.fuel);
assert.ok(sprayed.temperature > base.temperature);
assert.ok(sprayed.fuel > ignited.fuel, 'the jet carries visual fuel; Allumer does not');

const alongJet = visualInteractionCapsuleInfluence({
  kind: 'flamethrower',
  distance: 0.04,
  radius: 0.45,
  amountPerSecond: 1,
  alongAxis: 2.4,
  streamLength: 4,
});
const besideJet = visualInteractionCapsuleInfluence({
  kind: 'flamethrower',
  distance: 1.1,
  radius: 0.45,
  amountPerSecond: 1,
  alongAxis: 2.4,
  streamLength: 4,
});
assert.ok(alongJet > 0.5, 'the flamethrower cone stays open along its axis');
assert.ok(besideJet < 0.05, 'the flamethrower cone must not fill a side sphere');

const midRadius = flamethrowerConeRadius(0.45, 0.4);
const tipRadius = flamethrowerConeRadius(0.45, 1);
assert.ok(midRadius < 0.45 * 0.18, 'the barrel stays collimated');
assert.ok(tipRadius > midRadius * 4, 'the stream mushrooms at impact');
assert.ok(tipRadius < 0.45 * 1.7, 'the mushroom stays bounded');

const behindJet = visualInteractionCapsuleInfluence({
  kind: 'flamethrower',
  distance: 0.2,
  radius: 0.45,
  amountPerSecond: 1,
  alongAxis: -0.6,
  streamLength: 4,
});
const pastTip = visualInteractionCapsuleInfluence({
  kind: 'flamethrower',
  distance: 0.04,
  radius: 0.45,
  amountPerSecond: 1,
  alongAxis: 4.6,
  streamLength: 4,
});
assert.equal(behindJet, 0, 'the jet must not ignite behind the nozzle');
assert.ok(pastTip < 0.05, 'the cone must fade past the impact');

const core = visualInteractionContribution({
  kind: 'flamethrower',
  distance: 0.02,
  radius: 0.45,
  amountPerSecond: 1,
  alongAxis: 0.4,
  streamLength: 4,
}, 1 / 120);
const impact = visualInteractionContribution({
  kind: 'flamethrower',
  distance: 0.02,
  radius: 0.45,
  amountPerSecond: 1,
  alongAxis: 3.9,
  streamLength: 4,
}, 1 / 120);
assert.ok(core.temperatureAdded > impact.temperatureAdded, 'the core stays hotter than the impact plume');
assert.ok(impact.densityAdded > core.densityAdded, 'smoke gathers toward the impact mushroom');

const outside = visualInteractionContribution({
  kind: 'water',
  distance: 0.5,
  radius: 0.45,
  amountPerSecond: 4,
}, 1 / 120);
assert.equal(outside.influence, 0);
assert.deepEqual(applyVisualInteractionContributions(base, [outside]), base);

const saturated = applyVisualInteractionContributions(
  { density: 0.01, temperature: 0.02, age: 2, fuel: 0.05 },
  Array.from({ length: 8 }, () => water),
);
assert.deepEqual(saturated, { density: 0, temperature: 0, age: 0, fuel: 0 });
assert.ok(Object.values(saturated).every(Number.isFinite));

console.log('[visual-interactions:behavior] chaleur, refroidissement et fuel VFX locaux bornés vérifiés.');
