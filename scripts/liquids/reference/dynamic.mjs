/** Coupled, reduced CPU L1 oracle. SI units; mixture incompressible pressure.
 * Bounded geometric VOF uses a donor-cell baseline. MAC momentum uses first-order
 * semi-Lagrangian advection: its kinetic energy is NOT conservative.
 * This is independent from the original runtime and has no GPU resources.
 */
import { CONTRACT, effectiveStep, createInventory, inject, transportVof, sum } from './numerics.mjs';
import { projectLiquid } from './pressure.mjs';

function sample(a, width, height, x, y) {
  x = Math.max(0, Math.min(width - 1, x)); y = Math.max(0, Math.min(height - 1, y));
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  return a[j * width + i] * (1 - fx) * (1 - fy)
    + a[j * width + Math.min(i + 1, width - 1)] * fx * (1 - fy)
    + a[Math.min(j + 1, height - 1) * width + i] * (1 - fx) * fy
    + a[Math.min(j + 1, height - 1) * width + Math.min(i + 1, width - 1)] * fx * fy;
}

export function createBasin({ width = 24, height = 32, dx = 0.015, dy = 0.015,
  depth = 0.1, wallHeight = 13 } = {}) {
  const state = { width, height, dx, dy, depth, time: 0, steps: 0,
    inventory: createInventory(width * height), solid: new Uint8Array(width * height),
    initial: { water: 0, fuel: 0 },
    u: new Float64Array((width + 1) * height), v: new Float64Array(width * (height + 1)),
    out: { water: 0, fuel: 0 }, displacedAirKg: 0,
    stats: { maximumDivergenceDt: 0, maximumCfl: 0, maximumCg: 0, retries: 0,
      correctedFaces: 0, limitedFaces: 0, correctionL1CellVolumes: 0 } };
  for (let x = 3; x <= width - 4; x++) state.solid[2 * width + x] = 1;
  for (let y = 2; y <= wallHeight; y++) {
    state.solid[y * width + 3] = 1; state.solid[y * width + width - 4] = 1;
  }
  return state;
}

export function advanceBasin(state, { requested = CONTRACT.maxDt, material = 'water',
  litresPerSecond = 0, nozzleY = state.height - 5, nozzleSpeed = 0.5,
  gravity = 9.81, maxRetries = 8, transport = 'bounded-plic' } = {}) {
  if (requested === 0) return { dt: 0, dose: { requested: 0, accepted: 0, rejected: 0 }, iterations: 0 };
  const { width: w, height: h, dx, dy, depth, solid } = state;
  const V = dx * dy * depth;
  const absMax = a => a.reduce((m, value) => Math.max(m, Math.abs(value)), 0);
  const rate = absMax(state.u) / dx + Math.max(absMax(state.v), litresPerSecond > 0 ? nozzleSpeed : 0) / dy;
  let dt = effectiveStep({ requested, rates: rate, accelerationRate: gravity / dy });
  const nozzle = [Math.floor(w / 2) - 1, Math.floor(w / 2)].map(x => nozzleY * w + x);
  for (let retry = 0; retry <= maxRetries; retry++) {
    const inv = { water: new Float64Array(state.inventory.water), fuel: new Float64Array(state.inventory.fuel),
      injected: { ...state.inventory.injected }, rejected: { ...state.inventory.rejected } };
    const dose = inject(inv, { material, indices: nozzle, litresPerSecond, dt, cellVolume: V, solid });
    const u = new Float64Array(state.u.length), v = new Float64Array(state.v.length);
    for (let y = 0; y < h; y++) for (let x = 0; x <= w; x++) {
      const ux = sample(state.u, w + 1, h, x, y), vy = sample(state.v, w, h + 1, x - 0.5, y + 0.5);
      u[y * (w + 1) + x] = sample(state.u, w + 1, h, x - ux * dt / dx, y - vy * dt / dy);
    }
    for (let y = 0; y <= h; y++) for (let x = 0; x < w; x++) {
      const ux = sample(state.u, w + 1, h, x + 0.5, y - 0.5), vy = sample(state.v, w, h + 1, x, y);
      v[y * w + x] = sample(state.v, w, h + 1, x - ux * dt / dx, y - vy * dt / dy) - gravity * dt;
    }
    // A user-controlled jet is an external momentum source. It has no hidden
    // mass source; accepted volume above is the only newly added liquid.
    if (dose.accepted > 0) for (const i of nozzle) { v[i] = -nozzleSpeed; v[i + w] = -nozzleSpeed; }
    const projected = projectLiquid({ width: w, height: h, dx, dy, dt, water: inv.water, fuel: inv.fuel,
      solid, u, v, mode: 'mixture', sealedGauge: 'pin', tolerance: 1e-12, maxIterations: 2048 });
    const fx = projected.u.map(value => value * dt / dx), fy = projected.v.map(value => value * dt / dy);
    let actualCfl = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) actualCfl = Math.max(actualCfl,
      Math.max(0, -fx[y * (w + 1) + x]) + Math.max(0, fx[y * (w + 1) + x + 1])
      + Math.max(0, -fy[y * w + x]) + Math.max(0, fy[(y + 1) * w + x]));
    if (actualCfl > CONTRACT.cfl * (1 + 1e-12)) {
      state.stats.retries++; dt *= 0.9 * CONTRACT.cfl / actualCfl;
      continue;
    }
    const fluxes = transportVof(inv, w, h, fx, fy, solid, transport);
    state.inventory = inv; state.u = projected.u; state.v = projected.v;
    state.time += dt; state.steps++;
    state.out.water += fluxes.waterOut * V; state.out.fuel += fluxes.fuelOut * V;
    // Injection replaces an equal gas volume in this reduced source model.
    // Track displaced ambient gas explicitly; it is not silently conserved.
    state.displacedAirKg += dose.accepted * 1.2;
    state.stats.maximumDivergenceDt = Math.max(state.stats.maximumDivergenceDt, fluxes.maxDivergenceDt);
    state.stats.maximumCfl = Math.max(state.stats.maximumCfl, actualCfl);
    state.stats.maximumCg = Math.max(state.stats.maximumCg, projected.iterations);
    state.stats.correctedFaces += fluxes.correctedFaces;
    state.stats.limitedFaces += fluxes.limitedFaces;
    state.stats.correctionL1CellVolumes += fluxes.correctionL1;
    return { dt, dose, iterations: projected.iterations };
  }
  throw new Error(`projected CFL could not be met in ${maxRetries} retries; no state committed`);
}

export function basinMetrics(state) {
  const V = state.dx * state.dy * state.depth, inv = state.inventory;
  let lowerLiquid = 0, solidLiquid = 0, maximumFraction = 0, minimumFraction = 1, mixed = 0;
  let waterY = 0, fuelY = 0, liquidOutsideBasin = 0;
  for (let y = 0; y < state.height; y++) for (let x = 0; x < state.width; x++) {
    const i = y * state.width + x, a = inv.water[i] + inv.fuel[i];
    if (y < 8 && x > 3 && x < state.width - 4) lowerLiquid += a;
    if (x < 3 || x > state.width - 4) liquidOutsideBasin += a;
    if (state.solid[i]) solidLiquid += a;
    maximumFraction = Math.max(maximumFraction, a); minimumFraction = Math.min(minimumFraction, a);
    if (a > 0.01 && a < 0.99) mixed++;
    waterY += inv.water[i] * (y + 0.5) * state.dy;
    fuelY += inv.fuel[i] * (y + 0.5) * state.dy;
  }
  return { time: state.time, steps: state.steps,
    waterM3: sum(inv.water) * V, fuelM3: sum(inv.fuel) * V,
    waterMassResidualM3: sum(inv.water) * V + state.out.water - inv.injected.water - state.initial.water,
    fuelMassResidualM3: sum(inv.fuel) * V + state.out.fuel - inv.injected.fuel - state.initial.fuel,
    lowerLiquidM3: lowerLiquid * V, solidLiquidM3: solidLiquid * V,
    liquidOutsideBasinM3: liquidOutsideBasin * V,
    maximumFraction, minimumFraction, mixedCells: mixed,
    waterCenterY: sum(inv.water) > 0 ? waterY / sum(inv.water) : null,
    fuelCenterY: sum(inv.fuel) > 0 ? fuelY / sum(inv.fuel) : null,
    initial: { ...state.initial }, injected: { ...inv.injected }, rejected: { ...inv.rejected }, out: { ...state.out },
    displacedAirKg: state.displacedAirKg, ...state.stats };
}
