#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FLAME_FIELD_METHOD,
  FLAME_MAX,
  FLAME_MAX_DELTA_SECONDS,
  FLAME_OUTPUTS_OFF,
  FLAME_REFERENCE_LIFESPAN_SECONDS,
  FLAME_TEMPERATURE_MAX,
  stepAdvectedFlame,
} from '../src/volume/flameField.ts';
import { SIMULATION_STEP } from '../src/volume/volumeEngineConstants.ts';

let cases = 0;
function check(label, run) {
  try {
    run();
    cases += 1;
  } catch (error) {
    console.error(`[flame-field:behavior] FAIL: ${label}`);
    throw error;
  }
}

function near(actual, expected) {
  assert.ok(Number.isFinite(actual), `non-finite result: ${actual}`);
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
}

function finiteResult(result) {
  for (const value of Object.values(result)) {
    assert.ok(Number.isFinite(value), `non-finite result: ${value}`);
    assert.ok(value >= 0);
  }
  assert.ok(result.flame <= FLAME_MAX);
  assert.ok(result.temperature <= FLAME_TEMPERATURE_MAX);
}

check('versioned method, constants and immutable rollback', () => {
  assert.equal(FLAME_FIELD_METHOD, 'advected-flame-lifetime-outputs-v1');
  assert.equal(FLAME_MAX, 1);
  assert.equal(FLAME_REFERENCE_LIFESPAN_SECONDS, 1);
  assert.equal(FLAME_TEMPERATURE_MAX, 12);
  assert.equal(FLAME_MAX_DELTA_SECONDS, 1 / 30);
  assert.deepEqual(FLAME_OUTPUTS_OFF, {
    smokePerSecond: 0, heatTarget: 0, heatStrengthPerSecond: 0, expansionPerSecond: 0,
  });
  assert.ok(Object.isFrozen(FLAME_OUTPUTS_OFF));
});

check('large delta is capped, not interpreted as elapsed lifetime', () => {
  const input = {
    state: { flame: 1, density: 2.5, temperature: 6 },
    source: 0, lifespanSeconds: 1, gains: FLAME_OUTPUTS_OFF,
  };
  const result = stepAdvectedFlame({ ...input, deltaSeconds: 1 });
  near(result.flame, 29 / 30);
  assert.equal(result.density, 2.5);
  assert.equal(result.temperature, 6);
  assert.equal(result.divergence, 0);
  assert.deepEqual(result, stepAdvectedFlame({ ...input, deltaSeconds: 1 / 30 }));
  assert.equal(stepAdvectedFlame({ ...input, deltaSeconds: 1, lifespanSeconds: 1 / 30 }).flame, 0);
  const active = {
    ...input, state: { flame: 0.5 },
    gains: { smokePerSecond: 2, heatTarget: 4, heatStrengthPerSecond: 3, expansionPerSecond: 5 },
  };
  assert.deepEqual(
    stepAdvectedFlame({ ...active, deltaSeconds: 1 }),
    stepAdvectedFlame({ ...active, deltaSeconds: 1 / 30 }),
  );
});

check('120 fixed steps deplete linearly; the following step stays zero', () => {
  assert.equal(SIMULATION_STEP, 1 / 120);
  let state = { flame: 1, density: 2.5, temperature: 6 };
  for (let n = 1; n <= 120; n += 1) {
    state = stepAdvectedFlame({
      state, source: 0, deltaSeconds: SIMULATION_STEP,
      lifespanSeconds: FLAME_REFERENCE_LIFESPAN_SECONDS, gains: FLAME_OUTPUTS_OFF,
    });
    near(state.flame, Math.max(0, 1 - n / 120));
    assert.equal(state.density, 2.5);
    assert.equal(state.temperature, 6);
    assert.equal(state.divergence, 0);
  }
  assert.ok(state.flame < 1e-9);
  assert.equal(stepAdvectedFlame({ state, deltaSeconds: SIMULATION_STEP, lifespanSeconds: 1 }).flame, 0);
  let fractional = { flame: 0.5 };
  for (let n = 1; n <= 60; n += 1) {
    fractional = stepAdvectedFlame({ state: fractional, deltaSeconds: SIMULATION_STEP, lifespanSeconds: 1 });
    near(fractional.flame, Math.max(0, 0.5 - n / 120));
  }
});

check('maximum sourcing refreshes without accumulation', () => {
  const input = { deltaSeconds: 1 / 30, lifespanSeconds: 1 / 15, gains: FLAME_OUTPUTS_OFF };
  const first = stepAdvectedFlame({ ...input, state: { flame: 0 }, source: 1 });
  assert.equal(first.flame, 0.5);
  const second = stepAdvectedFlame({ ...input, state: first, source: 1 });
  assert.equal(second.flame, 0.5);
  assert.equal(stepAdvectedFlame({ ...input, state: second, source: 0.2 }).flame, 0);
  assert.equal(stepAdvectedFlame({ state: { flame: 5 }, source: 8, deltaSeconds: 0 }).flame, 1);
  assert.equal(stepAdvectedFlame({ state: { flame: 0 }, source: 8, deltaSeconds: 0 }).flame, 1);
});

check('non-finite cell inputs become zero', () => {
  const result = stepAdvectedFlame({
    state: { flame: NaN, density: NaN, temperature: Infinity }, source: NaN,
    deltaSeconds: SIMULATION_STEP, lifespanSeconds: 1,
    gains: { smokePerSecond: 2, heatTarget: 4, heatStrengthPerSecond: 100, expansionPerSecond: 3 },
  });
  assert.deepEqual(result, { flame: 0, density: 0, temperature: 0, divergence: 0 });
  finiteResult(result);
});

check('heat never pulls a hotter cell downward', () => {
  const result = stepAdvectedFlame({
    state: { flame: 1, temperature: 8 }, deltaSeconds: 1,
    gains: { heatTarget: 2, heatStrengthPerSecond: 10 },
  });
  assert.equal(result.temperature, 8);
  assert.equal(stepAdvectedFlame({
    state: { flame: 0, temperature: 8 }, deltaSeconds: SIMULATION_STEP,
    gains: { heatTarget: 12, heatStrengthPerSecond: 100 },
  }).temperature, 8);
});

check('upward heat pull approaches its target at the configured rate', () => {
  const input = { state: { flame: 1, temperature: 0 }, deltaSeconds: 1 / 30 };
  const hot = stepAdvectedFlame({ ...input, gains: { heatTarget: 4, heatStrengthPerSecond: 1000 } });
  assert.ok(hot.temperature > 3.9 && hot.temperature <= 4);
  near(stepAdvectedFlame({ ...input, gains: { heatTarget: 4, heatStrengthPerSecond: 100 } }).temperature,
    4 * (1 - Math.exp(-100 / 30)));
  assert.equal(stepAdvectedFlame({ ...input, gains: { heatTarget: 4, heatStrengthPerSecond: 0 } }).temperature, 0);
  near(stepAdvectedFlame({
    ...input, state: { flame: 0.5 }, gains: { heatTarget: 4, heatStrengthPerSecond: 100 },
  }).temperature, 2 * (1 - Math.exp(-100 / 30)));
});

check('heat target and input temperature are capped at 12', () => {
  const input = { state: { flame: 1, temperature: 0 }, deltaSeconds: 1 / 30 };
  const result = stepAdvectedFlame({ ...input, gains: { heatTarget: 100, heatStrengthPerSecond: 100 } });
  near(result.temperature, 12 * (1 - Math.exp(-100 / 30)));
  assert.ok(result.temperature <= 12);
  assert.deepEqual(result, stepAdvectedFlame({ ...input, gains: { heatTarget: 12, heatStrengthPerSecond: 100 } }));
  assert.equal(stepAdvectedFlame({ state: { temperature: 100 }, gains: FLAME_OUTPUTS_OFF }).temperature, 12);
});

check('soot parabola has zero endpoints, unit peak and symmetry', () => {
  const input = { deltaSeconds: 1 / 30, gains: { smokePerSecond: 2 } };
  for (const flame of [0, 1]) {
    assert.equal(stepAdvectedFlame({ ...input, state: { flame, density: 2 } }).density, 2);
  }
  near(stepAdvectedFlame({ ...input, state: { flame: 0.5, density: 2 } }).density, 2 + 1 / 15);
  const young = stepAdvectedFlame({ ...input, state: { flame: 0.75 } }).density;
  const old = stepAdvectedFlame({ ...input, state: { flame: 0.25 } }).density;
  near(young, 1 / 20);
  near(old, young);
});

check('zero delta preserves density and temperature, but still announces divergence', () => {
  const result = stepAdvectedFlame({
    state: { flame: 0.5, density: 2, temperature: 1 }, deltaSeconds: 0, lifespanSeconds: 1,
    gains: { smokePerSecond: 5, heatTarget: 12, heatStrengthPerSecond: 100, expansionPerSecond: 3 },
  });
  assert.deepEqual(result, { flame: 0.5, density: 2, temperature: 1, divergence: 1.5 });
});

check('expansion is a nonnegative rate, independent of delta', () => {
  assert.equal(stepAdvectedFlame({ state: { flame: 1 }, gains: { expansionPerSecond: -4 } }).divergence, 0);
  assert.equal(stepAdvectedFlame({ state: { flame: 0 }, gains: { expansionPerSecond: 3 } }).divergence, 0);
  assert.equal(stepAdvectedFlame({ state: { flame: 1 }, gains: { expansionPerSecond: 3 } }).divergence, 3);
  for (const deltaSeconds of [0, SIMULATION_STEP, 1 / 30]) {
    assert.equal(stepAdvectedFlame({
      state: { flame: 0.5 }, deltaSeconds, lifespanSeconds: 1, gains: { expansionPerSecond: 3 },
    }).divergence, 1.5);
  }
});

check('invalid lifespan skips depletion without erasing the field', () => {
  for (const lifespanSeconds of [0, -1, undefined, NaN, Infinity, -Infinity]) {
    const result = stepAdvectedFlame({ state: { flame: 0.4 }, source: 0.2, deltaSeconds: 1, lifespanSeconds });
    assert.equal(result.flame, 0.4);
  }
  assert.equal(stepAdvectedFlame({ state: { flame: 0.4 }, source: 0.8, deltaSeconds: 1, lifespanSeconds: 0 }).flame, 0.8);
});

check('zero gains preserve sanitized inputs while lifetime evolves', () => {
  const result = stepAdvectedFlame({
    state: { flame: 0.5, density: 2.5, temperature: 6 }, deltaSeconds: SIMULATION_STEP,
    lifespanSeconds: 1, gains: FLAME_OUTPUTS_OFF,
  });
  assert.equal(result.density, 2.5);
  assert.equal(result.temperature, 6);
  assert.equal(result.divergence, 0);
  near(result.flame, 0.5 - 1 / 120);
  assert.deepEqual(stepAdvectedFlame({
    state: { flame: -1, density: -2, temperature: -6 }, gains: FLAME_OUTPUTS_OFF,
  }), { flame: 0, density: 0, temperature: 0, divergence: 0 });
});

check('deterministic fresh results and immutable inputs', () => {
  const state = Object.freeze({ flame: 0.5, density: 2.5, temperature: 6 });
  const gains = Object.freeze({ smokePerSecond: 2, heatTarget: 12, heatStrengthPerSecond: 3, expansionPerSecond: 4 });
  const input = Object.freeze({ state, gains, source: 0.7, deltaSeconds: SIMULATION_STEP, lifespanSeconds: 1 });
  const first = stepAdvectedFlame(input);
  stepAdvectedFlame({ source: 1, gains: { expansionPerSecond: 8 } });
  const second = stepAdvectedFlame(input);
  assert.deepEqual(first, second);
  assert.notEqual(first, second);
  first.flame = 0;
  first.density = 0;
  assert.deepEqual(stepAdvectedFlame(input), second);
  assert.deepEqual(state, { flame: 0.5, density: 2.5, temperature: 6 });
  assert.deepEqual(gains, { smokePerSecond: 2, heatTarget: 12, heatStrengthPerSecond: 3, expansionPerSecond: 4 });
});

check('pure module has no rendering, engine or fuel imports', () => {
  const source = readFileSync(new URL('../src/volume/flameField.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /^\s*import\b/m);
  assert.doesNotMatch(source, /['"]three(?:\/[^'"]*)?['"]|['"]react(?:\/[^'"]*)?['"]|VolumeFireEngine|fuelReactionModel/);
});

check('outputs read sourced lifetime before complete depletion', () => {
  const result = stepAdvectedFlame({
    state: { flame: 0 }, source: 0.5, lifespanSeconds: 1 / 30, deltaSeconds: 1 / 30,
    gains: { smokePerSecond: 2, heatTarget: 4, heatStrengthPerSecond: 100, expansionPerSecond: 3 },
  });
  assert.equal(result.flame, 0);
  near(result.density, 1 / 15);
  near(result.temperature, 2 * (1 - Math.exp(-100 / 30)));
  assert.equal(result.divergence, 1.5);
});

check('source refreshes lifetime even at zero delta', () => {
  const result = stepAdvectedFlame({
    state: { flame: 0.2, density: 2, temperature: 6 }, source: 0.7, deltaSeconds: 0,
    lifespanSeconds: 1, gains: { expansionPerSecond: 3, smokePerSecond: 5, heatTarget: 12, heatStrengthPerSecond: 100 },
  });
  assert.equal(result.flame, 0.7);
  near(result.divergence, 2.1);
  assert.equal(result.density, 2);
  assert.equal(result.temperature, 6);
});

check('missing inputs, invalid gains and extreme finite arithmetic are safe', () => {
  const empty = { flame: 0, density: 0, temperature: 0, divergence: 0 };
  assert.deepEqual(stepAdvectedFlame({}), empty);
  assert.deepEqual(stepAdvectedFlame({ state: null, gains: null }), empty);
  assert.deepEqual(stepAdvectedFlame({ state: {}, gains: {} }), empty);
  const state = { flame: 0.5, density: 2.5, temperature: 6 };
  for (const invalid of [NaN, Infinity, -Infinity, -1]) {
    assert.deepEqual(stepAdvectedFlame({
      state, deltaSeconds: invalid, lifespanSeconds: 1,
      gains: { smokePerSecond: 5, heatTarget: 12, heatStrengthPerSecond: 100, expansionPerSecond: 3 },
    }), { ...state, divergence: 1.5 });
    const result = stepAdvectedFlame({
      state, deltaSeconds: SIMULATION_STEP, lifespanSeconds: 1,
      gains: { smokePerSecond: invalid, heatTarget: invalid, heatStrengthPerSecond: invalid, expansionPerSecond: invalid },
    });
    assert.deepEqual(result, stepAdvectedFlame({ state, deltaSeconds: SIMULATION_STEP, lifespanSeconds: 1, gains: FLAME_OUTPUTS_OFF }));
    finiteResult(result);
    assert.equal(stepAdvectedFlame({ state, deltaSeconds: SIMULATION_STEP,
      gains: { heatTarget: 12, heatStrengthPerSecond: invalid } }).temperature, 6);
    assert.equal(stepAdvectedFlame({ state, deltaSeconds: SIMULATION_STEP,
      gains: { heatTarget: invalid, heatStrengthPerSecond: 100 } }).temperature, 6);
  }
  const extreme = stepAdvectedFlame({
    state: { flame: 0.5, density: Number.MAX_VALUE }, deltaSeconds: 1 / 30, lifespanSeconds: Number.MIN_VALUE,
    gains: { smokePerSecond: Number.MAX_VALUE, heatTarget: Number.MAX_VALUE,
      heatStrengthPerSecond: Number.MAX_VALUE, expansionPerSecond: Number.MAX_VALUE },
  });
  finiteResult(extreme);
  assert.equal(extreme.flame, 0);
  assert.equal(extreme.density, Number.MAX_VALUE);
  assert.equal(extreme.temperature, 12);
  assert.equal(extreme.divergence, Number.MAX_VALUE * 0.5);
  const partial = stepAdvectedFlame({ state: { density: 1 }, source: 0.5,
    deltaSeconds: 1 / 30, gains: { smokePerSecond: 2 } });
  near(partial.density, 1 + 1 / 15);
  assert.equal(partial.temperature, 0);
  assert.equal(partial.divergence, 0);
});

console.log(`[flame-field:behavior] PASS: ${cases} CPU cases; maximum source, linear lifetime, soot, upward heat, divergence rate and zero-gain rollback. No GPU execution.`);
