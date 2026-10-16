import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { artifactPath } from './artifact-path.mjs';
import { THERMO, createThermalGrid, stepThermal, thermalBalance, pourThermal, drainThermal, temperature } from './thermo.mjs';

const limits = Object.freeze({ massRelative: 1e-9, energyRelative: 1e-9,
  maximumSteps: 120000, consumedFraction: 0.99, quenchRatio: 0.01,
  fuelRemainingFraction: 0.2, reIgnitedMass: 1e-6, quenchObservationSeconds: 6 });
const report = { model: THERMO.version, date: new Date().toISOString(), runtime: process.version,
  platform: process.platform, limits, tests: [], limitations: ['CPU f64 only',
    'Spatial thermal coupling on static liquid fractions, no liquid momentum update',
    'Capacity-limited passive gas transport; not low-Mach or a predictive fire model',
    'Reignition fixture drains water explicitly before applying the igniter'] };
function fixture(initialTemperature = THERMO.referenceK) {
  const width = 8, height = 10, solid = new Uint8Array(width * height), fuel = new Float64Array(width * height);
  for (let x = 2; x <= 5; x++) solid[width + x] = 1;
  solid[2 * width + 2] = 1; solid[2 * width + 5] = 1;
  fuel[2 * width + 3] = 0.15; fuel[2 * width + 4] = 0.15;
  return createThermalGrid({ width, height, solid, fuel, initialTemperature });
}
const igniterCells = state => [2 * state.width + 3, 2 * state.width + 4, 3 * state.width + 3, 3 * state.width + 4];
function validate(state) {
  const b = thermalBalance(state);
  assert.ok(Math.abs(b.massResidual) <= limits.massRelative * Math.max(b.massIn, 1e-12), `mass residual ${b.massResidual}`);
  assert.ok(Math.abs(b.energyResidual) <= limits.energyRelative * Math.max(b.energyIn, 1e-12), `energy residual ${b.energyResidual}`);
  return b;
}
function advance(state, end, options = {}) {
  let burned = 0;
  while (state.time < end - 1e-12) {
    if (state.steps > limits.maximumSteps) throw new Error('thermal step cap');
    const controls = typeof options === 'function' ? options(state.time) : options;
    burned += stepThermal(state, { ...controls, requested: Math.min(THERMO.maxDt, end - state.time) }).burned;
  }
  return burned;
}
async function test(name, callback) {
  const t = performance.now();
  try { report.tests.push({ name, passed: true, metrics: await callback(), milliseconds: performance.now() - t }); }
  catch (error) { report.tests.push({ name, passed: false, error: String(error.stack), milliseconds: performance.now() - t }); }
  console.log(`${report.tests.at(-1).passed ? 'PASS' : 'FAIL'} ${name}`);
}

await test('Cold basin, pause and air exchange do not create fuel or heat', () => {
  const state = fixture(); const before = JSON.stringify(thermalBalance(state));
  stepThermal(state, { requested: 0, igniter: { watts: 1000, indices: igniterCells(state) } });
  assert.equal(JSON.stringify(thermalBalance(state)), before);
  assert.throws(() => stepThermal(state, { requested: 0.001, frozenDt: 0.002 }));
  assert.equal(JSON.stringify(thermalBalance(state)), before);
  advance(state, 1, { draft: 0.1, buoyancy: 0 });
  const b = validate(state); assert.equal(b.burned, 0); assert.equal(b.evaporated.fuel, 0); assert.equal(b.sensible, 0);
  assert.ok(b.ledger.boundaryIn.oxygen > 0); assert.equal(b.ledger.boundaryIn.fuel, 0);
  return b;
});

await test('Thermal evaporation depends on temperature and respects gas capacity', () => {
  const state = fixture(380);
  advance(state, 2, { draft: 0, buoyancy: 0, heatLossMultiplier: 0 });
  const b = validate(state); assert.ok(b.evaporated.fuel > 0); assert.equal(b.burned, 0);
  let maximumVapourRatio = 0, maximumGasDensityRatio = 0;
  for (let i = 0; i < state.water.length; i++) {
    const reference = THERMO.ambientGasDensity * (1 - state.water[i] - state.fuel[i]) * state.V;
    if (reference <= 0) continue;
    maximumVapourRatio = Math.max(maximumVapourRatio, (state.gas.fuel[i] + state.gas.steam[i]) / reference);
    maximumGasDensityRatio = Math.max(maximumGasDensityRatio,
      Object.values(state.gas).reduce((s, a) => s + a[i], 0) / reference);
  }
  assert.ok(maximumVapourRatio <= THERMO.maxVapourDensityRatio + 1e-9);
  assert.ok(maximumGasDensityRatio <= THERMO.maxGasDensityRatio + 1e-9);
  return { ...b, maximumVapourRatio, maximumGasDensityRatio };
});

await test('Closed chamber cannot replenish oxygen locally', () => {
  const state = fixture(); const initialOxygen = thermalBalance(state).gasMass.oxygen;
  advance(state, 5, { draft: 0, buoyancy: 0, heatLossMultiplier: 0,
    igniter: { watts: 1000, indices: igniterCells(state) } });
  const b = validate(state);
  assert.equal(b.ledger.boundaryIn.oxygen, 0);
  assert.ok(b.burned > 0 && b.burned <= initialOxygen / 3 + 1e-12);
  assert.ok(Math.abs(b.gasMass.oxygen + 3 * b.burned - initialOxygen) < 1e-12);
  return { ...b, initialOxygen };
});

await test('Hot water and fuel share vapor capacity without source order priority', () => {
  const width = 8, height = 10, water = new Float64Array(80), fuel = new Float64Array(80);
  water[3 * width + 3] = 0.2; fuel[3 * width + 3] = 0.2;
  const state = createThermalGrid({ width, height, water, fuel, initialTemperature: 400 });
  advance(state, 1, { draft: 0, buoyancy: 0, heatLossMultiplier: 0 });
  const b = validate(state);
  assert.ok(b.evaporated.water > 0 && b.evaporated.fuel > 0);
  assert.ok(b.stats.maxVapourDensityRatio <= 0.1 + 1e-9);
  assert.ok(b.stats.maxGasDensityRatio <= 1.1 + 1e-9);
  return b;
});

await test('Finite fuel basin: ignition, depletion and reaction cessation', async () => {
  const state = fixture(), initialFuel = thermalBalance(state).liquidMass.fuel;
  const samples = [];
  for (let end = 2; end <= 120; end += 2) {
    const burned = advance(state, end, time => ({ draft: 0.2, buoyancy: 0.005,
      igniter: time < 4 ? { watts: 1000, indices: igniterCells(state) } : null }));
    samples.push({ time: state.time, burnedInterval: burned, liquidFuel: thermalBalance(state).liquidMass.fuel,
      vaporFuel: thermalBalance(state).gasMass.fuel });
  }
  const b = validate(state);
  await writeFile(artifactPath('thermal-finite-fuel-samples.json'), JSON.stringify({ initialFuel, samples, final: b }, null, 2));
  assert.ok(b.liquidMass.fuel + b.gasMass.fuel < initialFuel * (1 - limits.consumedFraction), `remaining fuel ${b.liquidMass.fuel + b.gasMass.fuel}`);
  assert.ok(b.burned > initialFuel * 0.5, `burned fraction ${b.burned / initialFuel}`);
  assert.ok(samples.at(-1).burnedInterval < 1e-9, `late reaction ${samples.at(-1).burnedInterval}`);
  return { ...b, initialFuel, samples };
});

await test('A complete static water cover stops reaction; explicit drain and heat can reignite', async () => {
  const state = fixture(), initialFuel = thermalBalance(state).liquidMass.fuel;
  advance(state, 4, { draft: 0.1, buoyancy: 0.003,
    igniter: { watts: 1000, indices: igniterCells(state) } });
  const baseline = advance(state, 5, { draft: 0.1, buoyancy: 0.003 });
  assert.ok(baseline > 1e-6, `reaction before water ${baseline}`);
  const beforeWater = validate(state);
  const dose = pourThermal(state, { material: 'water', indices: igniterCells(state), litres: 0.04, temperatureK: THERMO.referenceK });
  advance(state, 10, { draft: 0.1, buoyancy: 0.003 });
  const quenched = advance(state, 11, { draft: 0.1, buoyancy: 0.003 });
  const afterWater = validate(state);
  await writeFile(artifactPath('thermal-quench-samples.json'), JSON.stringify({ initialFuel, baseline, quenched, beforeWater, afterWater }, null, 2));
  assert.ok(quenched < baseline * limits.quenchRatio, `quench ratio ${quenched / baseline}`);
  assert.ok(afterWater.liquidMass.fuel > initialFuel * limits.fuelRemainingFraction, `remaining liquid fuel ${afterWater.liquidMass.fuel}`);
  drainThermal(state, { material: 'water' });
  const reIgnited = advance(state, 15, { draft: 0.1, buoyancy: 0.003,
    igniter: { watts: 500, indices: igniterCells(state) } });
  assert.ok(reIgnited > limits.reIgnitedMass, `reignited ${reIgnited}`);
  return { initialFuel, dose, baseline, quenched, reIgnited, beforeWater, afterWater, final: validate(state) };
});

await test('Injection/displacement and invalid igniter obey the energy ledger', () => {
  const state = fixture(400), before = JSON.stringify(thermalBalance(state));
  assert.throws(() => stepThermal(state, { igniter: { watts: 5001, indices: [3] } }));
  assert.equal(JSON.stringify(thermalBalance(state)), before);
  pourThermal(state, { material: 'water', indices: igniterCells(state), litres: 0.02, temperatureK: 300 });
  const b = validate(state); assert.ok(b.ledger.displacedGas.oxygen > 0); assert.ok(b.ledger.displacedEnergy > 0);
  return b;
});

report.passed = report.tests.every(t => t.passed);
report.sourceSha256 = {};
for (const file of ['thermo.mjs', 'thermo-behavior.mjs', 'numerics.mjs']) report.sourceSha256[file] = createHash('sha256').update(await readFile(new URL(file, import.meta.url))).digest('hex');
await writeFile(artifactPath('reference-thermal-results.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2)); process.exitCode = report.passed ? 0 : 1;
