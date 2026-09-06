#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  DEFAULT_SURFACE_MATERIAL_PRESET_ID,
  MAX_SURFACE_MATERIAL_OVERRIDE_INPUT_KEYS,
  SURFACE_MATERIAL_PRESETS,
  applyInertSolidAuthorInvariant,
  createSurfaceMaterialAuthorState,
  isSurfaceMaterialPresetId,
  resolveSurfaceMaterialCoefficients,
  sanitizeSurfaceMaterialAuthorState,
  surfaceMaterialAllowsCombustibleSolid,
  sanitizeSurfaceMaterialCoefficients,
  surfaceMaterialPreset,
} from '../src/interactions/materialPresets.ts';
import {
  MAX_SURFACE_MATERIAL_TIME_STEP,
  SURFACE_MATERIAL_MODEL_VERSION,
  createSurfaceMaterialState,
  sanitizeSurfaceMaterialForcing,
  sanitizeSurfaceMaterialState,
  stepSurfaceMaterial,
} from '../src/interactions/surfaceMaterialModel.ts';

assert.equal(SURFACE_MATERIAL_MODEL_VERSION, 'reduced-surface-material-oracle-v1');
assert.deepEqual(
  SURFACE_MATERIAL_PRESETS.map((preset) => preset.id),
  ['non-combustible-v1', 'wood-v1', 'fabric-v1', 'simplified-plastic-v1', 'custom-v1'],
);
assert.equal(new Set(SURFACE_MATERIAL_PRESETS.map((preset) => preset.id)).size, 5);
assert.ok(SURFACE_MATERIAL_PRESETS.every((preset) => preset.calibrated === false));
assert.ok(SURFACE_MATERIAL_PRESETS.every((preset) => preset.description.length > 40));
assert.equal(isSurfaceMaterialPresetId('wood-v1'), true);
assert.equal(isSurfaceMaterialPresetId('real-petroleum-v1'), false);
assert.equal(surfaceMaterialPreset(DEFAULT_SURFACE_MATERIAL_PRESET_ID).label, 'Bois');

const authorWood = createSurfaceMaterialAuthorState('wood-v1');
assert.deepEqual(authorWood, {
  presetId: 'wood-v1',
  overrides: {},
  initialFuelLoad: 0.92,
  initialMoisture: 0.12,
});
const sanitizedAuthor = sanitizeSurfaceMaterialAuthorState({
  presetId: 'fabric-v1',
  initialFuelLoad: -5,
  initialMoisture: Infinity,
  overrides: {
    ignitionThreshold: 9,
    heatCapacity: Number.NaN,
    unknownCoefficient: 42,
  },
});
assert.equal(sanitizedAuthor.presetId, 'fabric-v1');
assert.equal(sanitizedAuthor.initialFuelLoad, 0);
assert.equal(sanitizedAuthor.initialMoisture, 0.08);
assert.deepEqual(sanitizedAuthor.overrides, { ignitionThreshold: 1 });
assert.equal(resolveSurfaceMaterialCoefficients(sanitizedAuthor).initialSolidFuel, 0);
assert.deepEqual(
  sanitizeSurfaceMaterialAuthorState({
    presetId: 'wood-v1',
    overrides: Object.fromEntries(
      Array.from({ length: MAX_SURFACE_MATERIAL_OVERRIDE_INPUT_KEYS + 1 }, (_, index) => [`x${index}`, index]),
    ),
  }).overrides,
  {},
  'oversized override bags are discarded as one bounded unit',
);
assert.deepEqual(
  sanitizeSurfaceMaterialAuthorState({ initialMoisture: 0.6 }, authorWood),
  { ...authorWood, initialMoisture: 0.6 },
  'partial author patches retain the existing material state',
);

const wood = surfaceMaterialPreset('wood-v1').coefficients;
const sanitizedCoefficients = sanitizeSurfaceMaterialCoefficients({
  heatCapacity: -4,
  pyrolysisRatePerSecond: Infinity,
  charYield: 9,
});
assert.equal(sanitizedCoefficients.heatCapacity, 0.1);
assert.equal(sanitizedCoefficients.pyrolysisRatePerSecond, wood.pyrolysisRatePerSecond);
assert.equal(sanitizedCoefficients.charYield, 1);
assert.deepEqual(sanitizeSurfaceMaterialForcing({ appliedHeatPerSecond: -1 }), {
  ambientTemperature: 0,
  appliedHeatPerSecond: 0,
  waterDepositPerSecond: 0,
  liquidFuelDepositPerSecond: 0,
});
assert.deepEqual(sanitizeSurfaceMaterialState({ solidTemperature: Infinity, char: -1 }), {
  solidTemperature: 0,
  moisture: 0,
  solidFuel: 0,
  liquidFuel: 0,
  pyrolysisRate: 0,
  heatRelease: 0,
  char: 0,
});

const initialWood = createSurfaceMaterialState(wood);
const identity = stepSurfaceMaterial(initialWood, wood, {
  appliedHeatPerSecond: 8,
  waterDepositPerSecond: 8,
  liquidFuelDepositPerSecond: 8,
}, 0);
assert.deepEqual(identity.state, initialWood, 'dt=0 must be identity even with forcing');

const nonCombustible = surfaceMaterialPreset('non-combustible-v1').coefficients;
let stone = createSurfaceMaterialState(nonCombustible);
for (let index = 0; index < 300; index += 1) {
  stone = stepSurfaceMaterial(stone, nonCombustible, { appliedHeatPerSecond: 4 }, 1 / 60).state;
}
assert.equal(stone.solidFuel, 0);
assert.equal(stone.pyrolysisRate, 0);
assert.equal(stone.char, 0);

let hotWood = { ...initialWood, solidTemperature: 0.92, moisture: 0 };
let previousChar = hotWood.char;
let previousFuel = hotWood.solidFuel;
for (let index = 0; index < 2_000; index += 1) {
  const report = stepSurfaceMaterial(hotWood, wood, { appliedHeatPerSecond: 0.5 }, 1 / 120);
  assert.ok(report.consumedSolidFuel <= previousFuel + 1e-12);
  assert.ok(report.state.solidFuel <= previousFuel + 1e-12);
  assert.ok(report.state.char + 1e-12 >= previousChar);
  assert.ok(Object.values(report.state).every(Number.isFinite));
  assert.ok(Object.values(report.state).every((value) => value >= 0));
  previousFuel = report.state.solidFuel;
  previousChar = report.state.char;
  hotWood = report.state;
}
assert.ok(hotWood.solidFuel < initialWood.solidFuel);
assert.ok(hotWood.char > 0);

const dryHot = { ...createSurfaceMaterialState(wood), solidTemperature: 0.85, moisture: 0 };
const wetReport = stepSurfaceMaterial(dryHot, wood, { waterDepositPerSecond: 3 }, 1 / 60);
assert.ok(wetReport.state.moisture > dryHot.moisture);
assert.ok(wetReport.state.solidTemperature < dryHot.solidTemperature);
assert.ok(wetReport.evaporatedWater <= wetReport.depositedWater + dryHot.moisture + 1e-12);

const coldFuelFilm = stepSurfaceMaterial(
  { ...createSurfaceMaterialState(wood), solidTemperature: 0.2 },
  wood,
  { liquidFuelDepositPerSecond: 4 },
  1 / 60,
);
assert.equal(coldFuelFilm.consumedLiquidFuel, 0, 'cold deposited film must not auto-ignite');
const hotFuelFilm = stepSurfaceMaterial(
  { ...coldFuelFilm.state, solidTemperature: 0.95 },
  wood,
  null,
  1 / 60,
);
assert.ok(hotFuelFilm.consumedLiquidFuel > 0);
assert.ok(hotFuelFilm.state.heatRelease <= 4);

const forcing = {
  ambientTemperature: 0.08,
  appliedHeatPerSecond: 0.7,
  waterDepositPerSecond: 0.04,
  liquidFuelDepositPerSecond: 0.03,
};
const start = { ...createSurfaceMaterialState(wood), solidTemperature: 0.63 };
const oneStep = stepSurfaceMaterial(start, wood, forcing, 1 / 60).state;
const halfStep = stepSurfaceMaterial(start, wood, forcing, 1 / 120).state;
const twoHalfSteps = stepSurfaceMaterial(halfStep, wood, forcing, 1 / 120).state;
for (const key of Object.keys(oneStep)) {
  assert.ok(Math.abs(oneStep[key] - twoHalfSteps[key]) < 0.012, `${key} step stability`);
}

const capped = stepSurfaceMaterial(start, wood, forcing, 99);
const explicitlyCapped = stepSurfaceMaterial(start, wood, forcing, MAX_SURFACE_MATERIAL_TIME_STEP);
assert.deepEqual(capped, explicitlyCapped, 'large catch-up steps must clamp deterministically');

assert.equal(surfaceMaterialAllowsCombustibleSolid('non-combustible-v1'), false);
assert.equal(surfaceMaterialAllowsCombustibleSolid('custom-v1'), true);
assert.equal(surfaceMaterialAllowsCombustibleSolid('wood-v1'), true);

const contradictoryAuthor = sanitizeSurfaceMaterialAuthorState({
  presetId: 'non-combustible-v1',
  initialFuelLoad: 1,
  initialMoisture: 0,
  overrides: { ignitionThreshold: 0, pyrolysisRatePerSecond: 4 },
});
assert.equal(contradictoryAuthor.presetId, 'non-combustible-v1');
assert.equal(contradictoryAuthor.initialFuelLoad, 0);
assert.equal(contradictoryAuthor.overrides.pyrolysisRatePerSecond, undefined);
assert.equal(contradictoryAuthor.overrides.ignitionThreshold, undefined);
assert.deepEqual(
  applyInertSolidAuthorInvariant({
    presetId: 'wood-v1',
    overrides: { pyrolysisRatePerSecond: 4 },
    initialFuelLoad: 1,
    initialMoisture: 0,
  }).overrides,
  { pyrolysisRatePerSecond: 4 },
  'combustible presets keep solid-fuel overrides',
);

const contradictoryResolved = resolveSurfaceMaterialCoefficients({
  presetId: 'non-combustible-v1',
  initialFuelLoad: 1,
  initialMoisture: 0,
  overrides: { ignitionThreshold: 0, pyrolysisRatePerSecond: 4 },
});
assert.equal(contradictoryResolved.initialSolidFuel, 0);
assert.equal(contradictoryResolved.pyrolysisRatePerSecond, 0);
assert.equal(contradictoryResolved.solidHeatRelease, 0);
assert.equal(contradictoryResolved.charYield, 0);

const cr05 = stepSurfaceMaterial({
  ...createSurfaceMaterialState(contradictoryResolved),
  solidTemperature: 1,
  solidFuel: 1,
}, contradictoryResolved, null, 1 / 60);
assert.equal(cr05.consumedSolidFuel, 0);
assert.equal(cr05.state.pyrolysisRate, 0);
assert.equal(cr05.state.char, 0);

let heatedInert = createSurfaceMaterialState(contradictoryResolved);
heatedInert = stepSurfaceMaterial(heatedInert, contradictoryResolved, {
  appliedHeatPerSecond: 4,
}, 1 / 60).state;
assert.ok(heatedInert.solidTemperature > 0, 'inert support can still heat');
assert.equal(heatedInert.solidFuel, 0);

const inertFilmDeposit = stepSurfaceMaterial(
  { ...createSurfaceMaterialState(contradictoryResolved), solidTemperature: 0.95 },
  contradictoryResolved,
  { liquidFuelDepositPerSecond: 4 },
  1 / 60,
);
assert.ok(inertFilmDeposit.depositedLiquidFuel > 0);
assert.equal(inertFilmDeposit.consumedSolidFuel, 0);
const inertFilmBurn = stepSurfaceMaterial(inertFilmDeposit.state, contradictoryResolved, null, 1 / 60);
assert.ok(inertFilmBurn.consumedLiquidFuel > 0, 'liquid film on inert support remains consumable');
assert.equal(inertFilmBurn.consumedSolidFuel, 0);

const customResolved = resolveSurfaceMaterialCoefficients({
  presetId: 'custom-v1',
  initialFuelLoad: 1,
  initialMoisture: 0,
  overrides: { ignitionThreshold: 0, pyrolysisRatePerSecond: 4 },
});
assert.equal(customResolved.initialSolidFuel, 1);
assert.equal(customResolved.pyrolysisRatePerSecond, 4);
const customBurn = stepSurfaceMaterial({
  ...createSurfaceMaterialState(customResolved),
  solidTemperature: 1,
}, customResolved, null, 1 / 60);
assert.ok(customBurn.consumedSolidFuel > 0, 'Custom may carry solid fuel');

console.log('[material:behavior] presets et oracle CPU réduit borné vérifiés ; aucune preuve de calibration physique ou GPU.');
