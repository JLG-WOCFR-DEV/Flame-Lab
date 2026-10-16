import assert from 'node:assert/strict';
import { writeFile, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { projectLiquid } from './pressure.mjs';
import { artifactPath } from './artifact-path.mjs';
import { performance } from 'node:perf_hooks';
import { CONTRACT as C, sum, effectiveStep, createInventory, inject, plicPolygon,
  polygonArea, plicFlux, advectRows, transportVof, transferPicFlip, advectParticles,
  evaporate, react, exchangeHeat, hydrostaticColumn } from './numerics.mjs';

// Frozen before running. Never relax a tolerance to conceal a failure.
const limits = Object.freeze({ cpuRelativeMass: 1e-10, cpuEnergy: 1e-10,
  fraction: 1e-11, geometry: 1e-12, hydrostaticAcceleration: 1e-10,
  projectedVelocity: 1e-8, projectedDivergence: 1e-7, pressureRelative: 1e-9,
  onePeriodL1: 1e-9, actualDtDifference: 1e-14 });
  const report = { contract: C.version, runtime: process.version,
  platform: process.platform, architecture: process.arch, date: new Date().toISOString(),
  limits, tests: [], limitations: ['CPU double precision only',
    'Prescribed transport and static free-surface projection tested separately; no falling/filling coupled solve',
    'No GPU compilation, performance or precision validation',
    'Thermal tests use lumped prescribed coupling, not a flame scenario'] };
const near = (a, b, tol = limits.cpuRelativeMass) => assert.ok(
  Math.abs(a - b) <= tol * Math.max(1e-12, Math.abs(a), Math.abs(b)), `${a} != ${b}`);
async function test(name, run) {
  const start = performance.now();
  try { const metrics = await run(); report.tests.push({ name, passed: true, milliseconds: performance.now() - start, metrics }); }
  catch (error) { report.tests.push({ name, passed: false, milliseconds: performance.now() - start, error: String(error.stack) }); }
}

await test('CFL uses effective time for all transfers and exact zero when paused', () => {
  const requested = 1 / 60, dt = effectiveStep({ requested, rates: 200 });
  near(dt, 0.00225, limits.actualDtDifference);
  near(effectiveStep({ requested: 0, rates: 200 }), 0);
  const inventory = createInventory(16), V = 1e-5;
  for (let k = 0; k < 100; k++) inject(inventory, { material: 'water', indices: [0, 1, 2, 3],
    litresPerSecond: 0.01, dt, cellVolume: V });
  near(sum(inventory.water) * V, 0.01 * 1e-3 * dt * 100);
  assert.throws(() => effectiveStep({ requested: 1, rates: NaN }));
  const accelerated = effectiveStep({ requested, rates: 0, accelerationRate: 1e6 });
  assert.ok(accelerated * accelerated * 1e6 <= C.cfl * (1 + 1e-14));
  return { requested, effective: dt, simulatedTime: dt * 100,
    injectedM3: inventory.injected.water, incorrectRequestedTimeM3: 0.01 * 1e-3 * requested * 100,
    acceleratedDt: accelerated };
});

await test('Two simultaneous liquids: capacity, solids, rejection and dosed injection', () => {
  const inventory = createInventory(4), solid = Uint8Array.of(0, 0, 1, 0);
  const water = inject(inventory, { material: 'water', indices: [0, 1, 2],
    litresPerSecond: 1, dt: 0.1, cellVolume: 1e-4, solid });
  const fuel = inject(inventory, { material: 'fuel', indices: [0, 1, 2],
    litresPerSecond: 1, dt: 0.5, cellVolume: 1e-4, solid });
  near(water.accepted, 1e-4); near(fuel.accepted, 1e-4); near(fuel.rejected, 4e-4);
  near(inventory.water[2] + inventory.fuel[2], 0);
  for (let i = 0; i < 4; i++) assert.ok(inventory.water[i] + inventory.fuel[i] <= 1 + limits.fraction);
  return { water, fuel, waterKg: sum(inventory.water) * 1e-4 * C.waterDensity,
    fuelKg: sum(inventory.fuel) * 1e-4 * C.fuelDensity };
});

await test('PLIC reconstructed areas and oblique geometry', () => {
  let maximumError = 0;
  for (const fraction of [0, 0.001, 0.1, 0.35, 0.5, 0.99, 1]) {
    for (let angle = 0; angle < 2 * Math.PI; angle += 0.31) {
      const area = polygonArea(plicPolygon(fraction, Math.cos(angle), Math.sin(angle)));
      maximumError = Math.max(maximumError, Math.abs(area - fraction));
    }
  }
  assert.ok(maximumError < limits.geometry);
  // x+y<1 triangle intersects x>0.8 in a right triangle of area .02.
  near(plicFlux(0.5, 1, 1, 0.2), 0.02, limits.geometry);
  near(plicFlux(0.5, 1, 1, -0.2), -0.18, limits.geometry);
  return { maximumAreaError: maximumError, obliqueOutflow: plicFlux(0.5, 1, 1, 0.2) };
});

await test('Basin at rest: VOF and PIC/FLIP retain finite inventories', () => {
  const width = 32, height = 16, vof = createInventory(width * height), particles = [];
  for (let y = 1; y < 7; y++) for (let x = 1; x < width - 1; x++) {
    vof.water[y * width + x] = 1;
    for (let p = 0; p < 4; p++) particles.push({ x: x + (p + 0.5) / 4, y: y + 0.5, u: 0, mass: 0.25 });
  }
  const initial = sum(vof.water);
  for (let t = 0; t < 120; t++) {
    advectRows(vof, width, height, 0, [0]);
    transferPicFlip(particles, width, new Float64Array(width));
    advectParticles(particles, width, 1 / 120);
  }
  near(sum(vof.water), initial); near(sum(particles.map(p => p.mass)), initial);
  assert.equal(particles.filter(p => p.u !== 0).length, 0);
  return { vofCellVolumes: sum(vof.water), particleCellVolumes: sum(particles.map(p => p.mass)),
    particleCount: particles.length, duration: 1,
    qualification: 'zero-velocity transport; pressure support tested separately below' };
});

await test('VOF geometric translation: one period and impermeable obstacle channel', () => {
  const width = 32, height = 12, state = createInventory(width * height);
  for (let y = 2; y < 6; y++) for (let x = 4; x < 12; x++) state.water[y * width + x] = 1;
  for (let y = 7; y < 10; y++) for (let x = 17; x < 22; x++) state.fuel[y * width + x] = 1;
  const initialW = [...state.water], initialF = [...state.fuel], start = performance.now();
  for (let t = 0; t < 128; t++) advectRows(state, width, height, 0.25, [0, 6, 11]);
  const milliseconds = performance.now() - start;
  const l1 = sum(state.water.map((v, i) => Math.abs(v - initialW[i])))
    + sum(state.fuel.map((v, i) => Math.abs(v - initialF[i])));
  near(sum(state.water), sum(initialW)); near(sum(state.fuel), sum(initialF));
  assert.ok(l1 < limits.onePeriodL1, `PLIC L1 ${l1}`);
  for (const y of [0, 6, 11]) for (let x = 0; x < width; x++) assert.equal(state.water[y * width + x] + state.fuel[y * width + x], 0);
  return { milliseconds, l1, waterError: sum(state.water) - sum(initialW), fuelError: sum(state.fuel) - sum(initialF),
    qualification: 'flow parallel to obstacle rows; not flow around a finite obstacle' };
});

await test('PIC/FLIP prescribed translation and quantised dosed injection', () => {
  const width = 32, particles = [], rate = 0.001, dt = 0.00225, parcelVolume = 1e-7;
  let remainder = 0, requested = 0;
  for (let t = 0; t < 200; t++) {
    requested += rate * 1e-3 * dt; remainder += rate * 1e-3 * dt;
    while (remainder >= parcelVolume) {
      particles.push({ x: 4.5, y: 2.5, mass: parcelVolume * C.waterDensity, u: 1 });
      remainder -= parcelVolume;
    }
    transferPicFlip(particles, width, new Float64Array(width));
    advectParticles(particles, width, dt);
  }
  const represented = sum(particles.map(p => p.mass)) / C.waterDensity;
  near(represented + remainder, requested);
  assert.ok(remainder < parcelVolume);
  return { requestedM3: requested, representedM3: represented, remainderM3: remainder,
    relativeUnrepresentedVolume: remainder / requested, particleCount: particles.length,
    note: 'fixed-mass particles require a residual reservoir or variable parcel masses' };
});

await test('PIC versus FLIP transfer dissipation is measured independently of mass', () => {
  const width = 32;
  const initial = Array.from({ length: 128 }, (_, i) => ({ x: (i + 0.5) / 4, y: 0.5, mass: 1,
    u: Math.sin(2 * Math.PI * (i + 0.5) / 128) }));
  const energy = p => sum(p.map(v => 0.5 * v.mass * v.u * v.u));
  const before = energy(initial), values = {};
  for (const fraction of [0, 0.95, 1]) {
    const particles = initial.map(p => ({ ...p }));
    for (let t = 0; t < 100; t++) transferPicFlip(particles, width, new Float64Array(width), fraction);
    values[fraction] = { kineticEnergy: energy(particles), retained: energy(particles) / before };
    near(sum(particles.map(p => p.mass)), 128);
  }
  assert.ok(values[0].retained < values[0.95].retained);
  near(values[1].retained, 1);
  return { before, values, note: 'transfer-only diagnostic, not fluid kinetic-energy validation' };
});

await test('2D finite-obstacle flow: conservative VOF and particle inventories', () => {
  const width = 32, height = 24, state = createInventory(width * height);
  const solid = new Uint8Array(width * height), particles = [];
  for (let y = 8; y < 16; y++) for (let x = 12; x < 20; x++) solid[y * width + x] = 1;
  const psi = (x, y) => (x >= 12 && x <= 20 && y >= 8 && y <= 16) ? 0
    : Math.sin(Math.PI * x / width) ** 2 * Math.sin(Math.PI * y / height) ** 2;
  const fx = new Float64Array((width + 1) * height), fy = new Float64Array(width * (height + 1));
  for (let y = 0; y < height; y++) for (let x = 0; x <= width; x++) fx[y * (width + 1) + x] = 0.1 * (psi(x, y + 1) - psi(x, y));
  for (let y = 0; y <= height; y++) for (let x = 0; x < width; x++) fy[y * width + x] = -0.1 * (psi(x + 1, y) - psi(x, y));
  for (let y = 3; y < 21; y++) for (let x = 3; x < 9; x++) {
    const material = y < 12 ? 'water' : 'fuel'; state[material][y * width + x] = 1;
    for (let p = 0; p < 4; p++) particles.push({ x: x + (p % 2 + 0.5) / 2,
      y: y + (Math.floor(p / 2) + 0.5) / 2, mass: 0.25, material });
  }
  const initialW = sum(state.water), initialF = sum(state.fuel);
  const sample = (field, w, h, x, y) => {
    x = Math.max(0, Math.min(w - 1, x)); y = Math.max(0, Math.min(h - 1, y));
    const x0 = Math.floor(x), y0 = Math.floor(y), tx = x - x0, ty = y - y0;
    return field[y0 * w + x0] * (1 - tx) * (1 - ty)
      + field[y0 * w + Math.min(x0 + 1, w - 1)] * tx * (1 - ty)
      + field[Math.min(y0 + 1, h - 1) * w + x0] * (1 - tx) * ty
      + field[Math.min(y0 + 1, h - 1) * w + Math.min(x0 + 1, w - 1)] * tx * ty;
  };
  let last, collisionRejections = 0;
  for (let k = 0; k < 400; k++) {
    last = transportVof(state, width, height, fx, fy, solid);
    for (const p of particles) {
      const x = p.x + sample(fx, width + 1, height, p.x, p.y - 0.5);
      const y = p.y + sample(fy, width, height + 1, p.x - 0.5, p.y);
      if (x <= 0 || x >= width || y <= 0 || y >= height || solid[Math.floor(y) * width + Math.floor(x)]) collisionRejections++;
      else { p.x = x; p.y = y; }
    }
  }
  near(sum(state.water), initialW); near(sum(state.fuel), initialF);
  const liquidInSolid = sum(state.water.map((w, i) => solid[i] ? w + state.fuel[i] : 0));
  assert.equal(liquidInSolid, 0);
  assert.equal(particles.filter(p => solid[Math.floor(p.y) * width + Math.floor(p.x)]).length, 0);
  near(sum(particles.filter(p => p.material === 'water').map(p => p.mass)), initialW);
  near(sum(particles.filter(p => p.material === 'fuel').map(p => p.mass)), initialF);
  const mixedCells = state.water.filter((w, i) => w + state.fuel[i] > 0.01 && w + state.fuel[i] < 0.99).length;
  return { vofWaterError: sum(state.water) - initialW, vofFuelError: sum(state.fuel) - initialF,
    liquidInSolid, particleCount: particles.length, collisionRejections, mixedCells, ...last,
    qualification: 'VOF donor-cell; prescribed divergence-free flow. Particle advection only, PIC/FLIP transfer measured separately. No pressure solve.' };
});

await test('Open boundaries report all liquid leaving; no silent loss', () => {
  const width = 16, height = 4, state = createInventory(width * height);
  for (let i = 0; i < state.water.length; i++) state.water[i] = 0.5;
  const initial = sum(state.water), fx = new Float64Array((width + 1) * height).fill(0.25);
  let out = 0;
  for (let k = 0; k < 120; k++) out += transportVof(state, width, height, fx, new Float64Array(width * (height + 1))).waterOut;
  near(sum(state.water) + out, initial);
  assert.ok(out > initial * 0.99);
  return { initialCellVolumes: initial, remainingCellVolumes: sum(state.water),
    exportedCellVolumes: out, residual: sum(state.water) + out - initial };
});

await test('Two-density hydrostatic column balances gravity at every face', () => {
  const rho = Array.from({ length: 30 }, (_, i) => i < 20 ? C.waterDensity : C.fuelDensity);
  const dy = 0.01, pressure = hydrostaticColumn(rho, dy);
  let residual = 0;
  for (let y = 0; y < rho.length; y++) residual = Math.max(residual,
    Math.abs((pressure[y] - pressure[y + 1]) / (rho[y] * dy) - 9.81));
  assert.ok(residual < limits.hydrostaticAcceleration);
  near(pressure[0], (20 * C.waterDensity + 10 * C.fuelDensity) * dy * 9.81);
  return { bottomPressurePa: pressure[0], maximumAccelerationResidual: residual,
    note: 'analytic face pressure; not iterative GPU pressure convergence' };
});

await test('Variable-density 2D pressure projection supports water/fuel against gravity', () => {
  const width = 12, height = 20, count = width * height, dx = 0.01, dy = 0.01, dt = 1 / 120;
  const water = new Float64Array(count), fuel = new Float64Array(count), solid = new Uint8Array(count);
  for (let y = 0; y < 12; y++) for (let x = 0; x < width; x++) (y < 8 ? water : fuel)[y * width + x] = 1;
  let u = new Float64Array((width + 1) * height), v = new Float64Array(width * (height + 1));
  let maximumVelocity = 0, maximumDivergence = 0, maximumPressureError = 0, iterations = 0;
  for (let step = 0; step < 30; step++) {
    for (let y = 1; y <= 12; y++) for (let x = 0; x < width; x++) v[y * width + x] -= 9.81 * dt;
    const result = projectLiquid({ width, height, dx, dy, dt, water, fuel, solid, u, v });
    u = result.u; v = result.v; iterations += result.iterations;
    maximumDivergence = Math.max(maximumDivergence, result.maxLiquidDivergence);
    for (let y = 0; y <= 12; y++) for (let x = 0; x < width; x++) maximumVelocity = Math.max(maximumVelocity, Math.abs(v[y * width + x]));
    for (let y = 0; y < 12; y++) for (let x = 0; x < width; x++) {
      const expected = y >= 8 ? (11.5 - y) * C.fuelDensity * 9.81 * dy
        : ((7.5 - y) * C.waterDensity + 4 * C.fuelDensity) * 9.81 * dy;
      maximumPressureError = Math.max(maximumPressureError, Math.abs(result.pressure[y * width + x] - expected));
    }
  }
  assert.ok(maximumVelocity < limits.projectedVelocity);
  assert.ok(maximumDivergence < limits.projectedDivergence);
  assert.ok(maximumPressureError / (1100) < limits.pressureRelative);
  return { maximumVelocity, maximumDivergence, maximumPressureErrorPa: maximumPressureError,
    totalCgIterations: iterations, steps: 30, qualification: 'gravity/projection loop with fixed face-aligned interface; no free-surface advection' };
});

await test('Variable pressure removes a local velocity divergence and refuses sealed cells', () => {
  const width = 10, height = 10, water = new Float64Array(100), fuel = new Float64Array(100), solid = new Uint8Array(100);
  for (let y = 0; y < 7; y++) for (let x = 0; x < width; x++) water[y * width + x] = 1;
  const u = new Float64Array(110), v = new Float64Array(110); u[3 * 11 + 5] = 1;
  const result = projectLiquid({ width, height, dx: 0.01, dy: 0.01, dt: 0.001, water, fuel, solid, u, v });
  assert.ok(result.maxLiquidDivergence < limits.projectedDivergence);
  const sealed = new Uint8Array(100);
  for (let x = 0; x < width; x++) sealed[7 * width + x] = 1;
  assert.throws(() => projectLiquid({ width, height, dx: 0.01, dy: 0.01, dt: 0.001,
    water, fuel, solid: sealed, u, v }), /sealed liquid component/);
  return { maxLiquidDivergence: result.maxLiquidDivergence, iterations: result.iterations,
    relativeResidual: result.relativeResidual, sealedComponent: 'explicit failure' };
});

await test('Evaporation conserves mass and sensible plus latent energy; cannot overdraw', () => {
  const initial = { liquid: 0.1, vapour: 0, liquidEnergy: 10000, vapourEnergy: 0 };
  const output = evaporate({ ...initial, requestedMass: 1, cp: C.fuelCp, latent: C.fuelLatent });
  near(output.liquid + output.vapour, initial.liquid);
  near(output.liquidEnergy + output.vapourEnergy + output.latentEnergy, initial.liquidEnergy, limits.cpuEnergy);
  assert.ok(output.moved < initial.liquid && output.liquidEnergy >= -1e-10);
  const cold = evaporate({ ...initial, liquidEnergy: 0, requestedMass: 1, cp: C.fuelCp, latent: C.fuelLatent });
  assert.equal(cold.moved, 0);
  return output;
});

await test('Finite fuel and oxygen: stoichiometry and closed energy ledger', () => {
  const initial = { fuel: 0.005, oxygen: 0.006, products: 0, sensibleEnergy: 200 };
  const out = react({ ...initial, rate: 100, dt: 1, temperature: 800 });
  near(out.burned, 0.002); near(out.oxygen, 0);
  near(out.fuel + out.oxygen + out.products, initial.fuel + initial.oxygen);
  const initialE = initial.sensibleEnergy + initial.fuel * (C.heatPerFuel + C.fuelLatent);
  const finalE = out.sensibleEnergy + out.fuel * (C.heatPerFuel + C.fuelLatent);
  near(initialE, finalE, limits.cpuEnergy);
  const next = react({ ...out, dt: 1, rate: 100, temperature: 800 });
  assert.equal(next.burned, 0);
  return { burnedKg: out.burned, remainingFuelKg: out.fuel, heatJ: out.heat,
    oxygenKg: out.oxygen, totalEnergyResidualJ: finalE - initialE };
});

await test('Water thermal capacity can stop the model reaction while fuel remains', () => {
  const hotCapacity = 10, waterCapacity = 0.1 * C.waterCp;
  const hotEnergy = hotCapacity * (900 - C.referenceTemperature);
  const cooled = exchangeHeat({ energyA: hotEnergy, energyB: 0,
    capacityA: hotCapacity, capacityB: waterCapacity, conductance: 100, dt: 1 });
  near(cooled.energyA + cooled.energyB, hotEnergy, limits.cpuEnergy);
  const temperature = C.referenceTemperature + cooled.energyA / hotCapacity;
  assert.ok(temperature < 600);
  const out = react({ fuel: 0.01, oxygen: 0.1, products: 0,
    sensibleEnergy: cooled.energyA, dt: 1, rate: 1, temperature });
  assert.equal(out.burned, 0); near(out.fuel, 0.01);
  const relit = react({ ...out, dt: 1, rate: 1, temperature: 900 });
  assert.ok(relit.burned > 0);
  return { temperature, waterTemperature: C.referenceTemperature + cooled.energyB / waterCapacity,
    fuelRemainingKg: out.fuel, reactionAfterCooling: out.burned, relitBurnedKg: relit.burned,
    note: 'prescribed heat exchange and reheating; not universal physical extinction' };
});

await test('Invalid inputs fail explicitly', () => {
  assert.throws(() => effectiveStep({ requested: -1, rates: 1 }));
  assert.throws(() => plicPolygon(1.01, 1, 0));
  assert.throws(() => plicFlux(0.5, 1, 0, 1.01));
  assert.throws(() => inject(createInventory(2), { material: 'fuel', indices: [2], litresPerSecond: 1, dt: 1, cellVolume: 1 }));
  assert.throws(() => react({ fuel: -1, oxygen: 1, products: 0, sensibleEnergy: 1, dt: 1, rate: 1, temperature: 800 }));
  const inventory = createInventory(4); inventory.water[0] = 1;
  const fx = new Float64Array(6); fx[1] = 0.2;
  assert.throws(() => transportVof(inventory, 2, 2, fx, new Float64Array(6)), /projection divergence failure/);
  assert.equal(inventory.water[0], 1);
  assert.throws(() => transportVof(inventory, 2, 2, fx, new Float64Array(6), Uint8Array.of(0, 1, 0, 0)), /nonzero solid face/);
  return { cases: 7, failedTransportDoesNotMutateState: true };
});

report.sourceSha256 = {};
for (const file of ['numerics.mjs', 'pressure.mjs', 'behavior.mjs']) report.sourceSha256[file] = createHash('sha256').update(await readFile(new URL(file, import.meta.url))).digest('hex');
report.passed = report.tests.every(t => t.passed);
await writeFile(artifactPath('reference-results.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.passed ? 0 : 1;
