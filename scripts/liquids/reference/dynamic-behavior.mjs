import assert from 'node:assert/strict';
import { writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createBasin, advanceBasin, basinMetrics } from './dynamic.mjs';
import { projectLiquid } from './pressure.mjs';
import { artifactPath } from './artifact-path.mjs';

const limits = Object.freeze({ massRelative: 1e-9, fraction: 1e-10, solidM3: 1e-15,
  restingVelocity: 1e-7, maxSteps: 3000, minFallenFraction: 0.5, minOverflowM3: 1e-5 });
const report = { date: new Date().toISOString(), model: 'mixture-incompressible-vof-bounded-plic-v1',
  runtime: process.version, platform: process.platform, architecture: process.arch, limits,
  tests: [], limitations: ['CPU f64 only', 'Limited geometric total-liquid flux; diffuse water/fuel internal interface',
    'Incompressible mixture; no evaporation divergence or compressible gas',
    'Semi-Lagrangian momentum loses kinetic energy', 'Internal injection replaces ambient gas volume, recorded separately'] };
function validate(state) {
  const m = basinMetrics(state);
  for (const material of ['water', 'fuel']) assert.ok(Math.abs(m[`${material}MassResidualM3`]) <=
    limits.massRelative * Math.max(1e-12, m.initial[material] + m.injected[material]), `${material} mass ${m[`${material}MassResidualM3`]}`);
  assert.ok(m.maximumFraction <= 1 + limits.fraction && m.minimumFraction >= -limits.fraction);
  assert.ok(m.solidLiquidM3 <= limits.solidM3);
  assert.ok(state.steps <= limits.maxSteps);
  return m;
}
function seed(state, material, firstY, lastY) {
  const V = state.dx * state.dy * state.depth;
  for (let y = firstY; y <= lastY; y++) for (let x = 4; x < state.width - 4; x++) {
    state.inventory[material][y * state.width + x] = 1; state.initial[material] += V;
  }
}
function advanceUntil(state, until, controls) {
  while (state.time < until - 1e-12) {
    if (state.steps >= limits.maxSteps) throw new Error('step cap');
    advanceBasin(state, { ...controls, requested: Math.min(1 / 120, until - state.time) });
  }
}
async function test(name, callback) {
  const start = performance.now();
  try { report.tests.push({ name, passed: true, metrics: await callback(), milliseconds: performance.now() - start }); }
  catch (error) { report.tests.push({ name, passed: false, error: String(error.stack), milliseconds: performance.now() - start }); }
  console.log(`${report.tests.at(-1).passed ? 'PASS' : 'FAIL'} ${name}`);
}

await test('Gravity/projection: two liquid layers at rest in a finite basin', () => {
  const state = createBasin(); seed(state, 'water', 3, 6); seed(state, 'fuel', 7, 8);
  const beforePause = JSON.stringify(basinMetrics(state));
  advanceBasin(state, { requested: 0, litresPerSecond: 10 });
  assert.equal(JSON.stringify(basinMetrics(state)), beforePause);
  advanceUntil(state, 0.25, { litresPerSecond: 0 });
  const m = validate(state), maxSpeed = Math.max(...state.u.map(Math.abs), ...state.v.map(Math.abs));
  assert.ok(maxSpeed < limits.restingVelocity, `rest speed ${maxSpeed}`);
  assert.ok(m.waterCenterY < m.fuelCenterY);
  return { ...m, maximumSpeed: maxSpeed };
});

await test('Unprescribed gravity jet falls, accumulates and retains dosed water', async () => {
  const state = createBasin();
  advanceUntil(state, 0.75, { litresPerSecond: 1, material: 'water' });
  const afterPour = basinMetrics(state);
  advanceUntil(state, 1.25, { litresPerSecond: 0 });
  const m = validate(state);
  await writeFile(artifactPath('reference-dynamic-water-snapshot.json'), JSON.stringify({
    width: state.width, height: state.height, dx: state.dx, dy: state.dy,
    solid: [...state.solid], water: [...state.inventory.water], fuel: [...state.inventory.fuel], metrics: m }));
  assert.ok(m.lowerLiquidM3 > limits.minFallenFraction * m.injected.water,
    `fraction at basin bottom ${m.lowerLiquidM3 / m.injected.water}`);
  assert.ok(m.waterCenterY < 0.15, `water center ${m.waterCenterY}`);
  return { afterPour, afterSettling: m };
});

await test('Full low-wall basin: fuel jet displaces water and spills over sides', () => {
  const state = createBasin({ wallHeight: 5 }); seed(state, 'water', 3, 4);
  advanceUntil(state, 0.75, { litresPerSecond: 1, material: 'fuel', nozzleY: 10 });
  advanceUntil(state, 1, { litresPerSecond: 0 });
  const m = validate(state);
  assert.ok(m.liquidOutsideBasinM3 > limits.minOverflowM3, `overflow ${m.liquidOutsideBasinM3}`);
  assert.ok(m.waterM3 > 0 && m.fuelM3 > 0);
  return m;
});

await test('Sealed full basin uses an explicit pressure gauge', () => {
  const width = 8, height = 8, water = new Float64Array(64).fill(1), fuel = new Float64Array(64), solid = new Uint8Array(64);
  for (let x = 0; x < width; x++) { solid[7 * width + x] = 1; water[7 * width + x] = 0; }
  const u = new Float64Array(72), v = new Float64Array(72); u[3 * 9 + 4] = 0.2;
  const result = projectLiquid({ width, height, dx: 0.01, dy: 0.01, dt: 0.001, water, fuel,
    solid, u, v, mode: 'mixture', sealedGauge: 'pin', tolerance: 1e-12 });
  assert.equal(result.sealedComponents, 1);
  assert.ok(result.maxLiquidDivergence < 1e-8);
  return { sealedComponents: result.sealedComponents, divergence: result.maxLiquidDivergence,
    compatibilityCorrection: result.compatibilityCorrection, iterations: result.iterations };
});

report.passed = report.tests.every(t => t.passed);
report.sourceSha256 = {};
for (const file of ['numerics.mjs', 'pressure.mjs', 'dynamic.mjs', 'dynamic-behavior.mjs'])
  report.sourceSha256[file] = createHash('sha256').update(await readFile(new URL(file, import.meta.url))).digest('hex');
await writeFile(artifactPath('reference-dynamic-results.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.passed ? 0 : 1;
