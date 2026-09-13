#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  FUEL_HEAT_RELEASE,
  FUEL_IGNITION_TEMPERATURE,
  FUEL_MAX,
  FUEL_REACTION_METHOD,
  FUEL_SOOT_YIELD,
  applyFuelReaction,
  fuelReactionExtent,
  sanitizeFuelReactionSample,
} from '../src/interactions/fuelReactionModel.ts';

assert.equal(FUEL_REACTION_METHOD, 'visual-fuel-reaction-v1');

const coldFuel = sanitizeFuelReactionSample({ density: 0.1, temperature: 0.2, age: 1, fuel: 2 });
assert.equal(fuelReactionExtent(coldFuel, 0, 1 / 120), 0);
assert.deepEqual(applyFuelReaction(coldFuel, 0, 1 / 120), coldFuel);

for (const fuel of [0.0009, 0.001, 0.01, 0.02]) {
  assert.equal(fuelReactionExtent({ density: 0, temperature: 0, age: 0, fuel }, 1, 1 / 120), 0,
    'neighbor ignition requires fuel strictly above the GPU spread threshold');
}
assert.ok(fuelReactionExtent({ density: 0, temperature: 0, age: 0, fuel: 0.0201 }, 1, 1 / 120) > 0);
assert.equal(fuelReactionExtent({ density: 0, temperature: 2, age: 0, fuel: 0.0009 }, 1, 1 / 120), 0);
assert.ok(fuelReactionExtent({ density: 0, temperature: 2, age: 0, fuel: 0.001 }, 0, 1 / 120) > 0,
  'local ignition includes the GPU minimum fuel boundary');
assert.equal(fuelReactionExtent({ density: 0, temperature: NaN, age: 0, fuel: 1 }, 1, 1 / 120),
  fuelReactionExtent({ density: 0, temperature: 0, age: 0, fuel: 1 }, 1, 1 / 120));

const hot = applyFuelReaction({ density: 0.2, temperature: 2.4, age: 0.4, fuel: 3 }, 0, 1 / 60);
assert.ok(hot.fuel < 3, 'hot cells must consume fuel');
assert.ok(hot.temperature > 2.4, 'consumed fuel must add heat');
assert.ok(hot.density > 0.2, 'consumed fuel must add smoke density');
assert.ok(hot.fuel >= 0 && hot.temperature <= 12);
assert.ok((hot.temperature - 2.4) >= (3 - hot.fuel) * FUEL_HEAT_RELEASE - 1e-6);

const spread = applyFuelReaction(
  { density: 0.05, temperature: FUEL_IGNITION_TEMPERATURE - 0.2, age: 0.2, fuel: 1.5 },
  1.2,
  1 / 60,
);
assert.ok(spread.fuel < 1.5, 'a hot neighbour must light a cold fuel trail');
assert.ok(spread.density >= 0.05 + (1.5 - spread.fuel) * FUEL_SOOT_YIELD - 1e-6);

const empty = applyFuelReaction({ density: 0, temperature: 8, age: 0, fuel: 0 }, 8, 1 / 30);
assert.equal(empty.fuel, 0);
assert.equal(empty.temperature, 8);

const clamped = sanitizeFuelReactionSample({ fuel: 99, temperature: 40, density: -2 });
assert.equal(clamped.fuel, FUEL_MAX);
assert.equal(clamped.temperature, 12);
assert.equal(clamped.density, 0);

console.log('[fuel-reaction:behavior] inflammation locale, front voisin et bornes fuel vérifiés.');
