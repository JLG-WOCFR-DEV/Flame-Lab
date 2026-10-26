// Flame Core v2 — CPU mirrors of the solver: combustion and multigrid.
// Run: node --disable-warning=ExperimentalWarning --experimental-strip-types scripts/test-core-sim.mjs
import assert from 'node:assert/strict';
import {
  DEFAULT_COMBUSTION,
  FUEL_MAX,
  HEAT_MAX,
  expansionSource,
  integrateParcel,
  radiativeCool,
  reactCell,
} from '../src/core/sim/combustion.ts';
import {
  DEFAULT_VCYCLE,
  createCpuHierarchy,
  planMultigridLevels,
  residualRms,
  vCycleCpu,
  vCycleDispatchCount,
  validateSchedule,
  coarseSweepsFor,
} from '../src/core/sim/multigrid.ts';
import { GRID_TIERS, GRID_TIER_DIMS, createGridSpec, estimateSolverBytes } from '../src/core/sim/gridSpec.ts';
import { MAX_BRUSHES, BRUSH_VEC4_COUNT, brushWeight, createBrush, estimateBrushPower, packBrushes } from '../src/core/sim/emitters.ts';
import { rasterizeCombustible, rasterizeSolids } from '../src/core/sim/solids.ts';
import {
  CONDUCTION_DIFFUSION_CAP, DEFAULT_SOLID_FUEL, conductionWeight, heatWood, injectWoodCpu, pyrolyseWood, resetWood, stepWoodCpu, woodBoxOf, woodInjection,
} from '../src/core/sim/solidFuel.ts';
import { brushSignedDistance as solidDistance, createBrush as solidProbe } from '../src/core/sim/emitters.ts';
import { DEFAULT_FLOW } from '../src/core/sim/FlameSolver.ts';
import {
  VISCOSITY_DIFFUSION_CAP, confinementGate, confinementGateActive, sideDistance, spongeFactor, spongeRamp, topDistance, viscosityWeight,
} from '../src/core/sim/stabilizers.ts';
import { DEFAULT_RENDER, blueIntensity, emissionIntensity, sampleEmission } from '../src/core/render/flameShading.ts';
import { PRESETS } from '../src/core/presets.ts';
import { createNoiseVolumeData } from '../src/core/noise.ts';
import { TOOLS, createToolBrushes } from '../src/core/tools.ts';

const dt = 1 / 60;
const p = DEFAULT_COMBUSTION;

// --- combustion -----------------------------------------------------------
{
  // Cold fuel never burns.
  const cold = reactCell({ fuel: 1, heat: 0, soot: 0, reaction: 0 }, p, dt);
  assert.equal(cold.reaction, 0, 'cold fuel must not react');
  assert.equal(cold.heat, 0);

  // Ignited fuel: burned fuel is accounted exactly before cooling.
  const hot = reactCell({ fuel: 1, heat: 1.5, soot: 0, reaction: 0 }, { ...p, radiativeCooling: 0, linearCooling: 0, fuelDissipation: 0, sootDissipation: 0, sootOxidation: 0 }, dt);
  const burned = 1 - hot.fuel;
  assert.ok(burned > 0, 'hot fuel must burn');
  assert.ok(Math.abs(hot.heat - (1.5 + p.heatRelease * burned)) < 1e-9, 'heat release must match burned fuel');
  assert.ok(Math.abs(hot.soot - p.sootYield * burned) < 1e-9, 'soot yield must match burned fuel');
  assert.ok(Math.abs(hot.reaction - burned / dt) < 1e-9, 'reaction must be burn rate');
  assert.ok(Math.abs(expansionSource(hot.reaction, p) - p.expansion * burned / dt) < 1e-9);

  // Radiative cooling matches the ODE (RK4 reference) and is monotone.
  let reference = 2;
  const c = p.radiativeCooling;
  const f = (t) => -c * t ** 4;
  const sub = 2000;
  const h = 0.5 / sub;
  for (let i = 0; i < sub; i += 1) {
    const k1 = f(reference), k2 = f(reference + h * k1 / 2), k3 = f(reference + h * k2 / 2), k4 = f(reference + h * k3);
    reference += h * (k1 + 2 * k2 + 2 * k3 + k4) / 6;
  }
  assert.ok(Math.abs(radiativeCool(2, c, 0.5) - reference) < 1e-6, 'exact radiative cooling');
  assert.ok(radiativeCool(4, c, 10) < radiativeCool(4, c, 1), 'radiative cooling monotone');
  assert.equal(radiativeCool(0, c, 1), 0);

  // Bounded, finite and non-negative under abuse.
  for (const cell of [
    { fuel: 1e6, heat: 1e6, soot: 1e6, reaction: 0 },
    { fuel: -3, heat: -2, soot: -1, reaction: 0 },
    { fuel: 2, heat: 3, soot: 0, reaction: 0 },
  ]) {
    for (const step of [0, 1 / 240, 1 / 60, 0.1, 1]) {
      const out = reactCell(cell, p, step);
      for (const [key, value] of Object.entries(out)) {
        assert.ok(Number.isFinite(value) && value >= 0, `${key} finite ≥ 0`);
      }
      assert.ok(out.fuel <= FUEL_MAX && out.heat <= HEAT_MAX);
    }
  }

  // Parcel sequence: a lit fuel puff first reacts with little soot (blue
  // base), then glows hot with soot (yellow body), then cools while soot
  // remains (dark smoke above the tips).
  const history = integrateParcel({ fuel: 1, heat: 0.6, soot: 0, reaction: 0 }, p, dt, 240);
  const peakReaction = history.reduce((best, cell, i) => (cell.reaction > history[best].reaction ? i : best), 0);
  const peakHeat = history.reduce((best, cell, i) => (cell.heat > history[best].heat ? i : best), 0);
  assert.ok(history[0].soot < 0.3 * history[peakHeat].soot + 0.05, 'early reaction zone is soot-poor (blue base)');
  assert.ok(peakReaction <= peakHeat, 'reaction peaks before heat');
  const late = history[history.length - 1];
  assert.ok(late.heat < 0.35 * history[peakHeat].heat, 'parcel cools down');
  assert.ok(late.soot > 0.02, 'soot survives the cooled tip (smoke)');
  assert.ok(late.fuel < 0.05, 'fuel is consumed');

  // Soot only oxidises once the fuel is spent (fuel-rich core keeps it).
  const rich = reactCell({ fuel: 2, heat: 2, soot: 1, reaction: 0 }, { ...p, burnRate: 0, sootDissipation: 0 }, dt);
  const lean = reactCell({ fuel: 0, heat: 2, soot: 1, reaction: 0 }, { ...p, burnRate: 0, sootDissipation: 0 }, dt);
  assert.ok(Math.abs(rich.soot - 1) < 1e-9, 'fuel-rich hot soot survives');
  assert.ok(lean.soot < 0.99, 'fuel-lean hot soot oxidises');
}

// --- brushes, solids, shading, presets, noise ----------------------------------
{
  const sphere = createBrush('s', { shape: 'sphere', a: [0, 0, 0], radius: 0.1, softness: 0.02 });
  assert.ok(brushWeight(sphere, [0, 0, 0]) === 1 && brushWeight(sphere, [0.2, 0, 0]) === 0);
  assert.ok(Math.abs(brushWeight(sphere, [0.1, 0, 0]) - 0.5) < 1e-9, 'half weight on the surface');
  const capsule = createBrush('c', { shape: 'capsule', a: [0, 0, 0], b: [1, 0, 0], radius: 0.1 });
  assert.equal(brushWeight(capsule, [0.5, 0, 0]), 1);
  const box = createBrush('b', { shape: 'box', a: [0, 0, 0], b: [0.5, 0.1, 0.5], radius: 0 });
  assert.equal(brushWeight(box, [0.4, 0, 0.4]), 1);
  assert.ok(estimateBrushPower(sphere) > 0 && estimateBrushPower({ ...sphere, kind: 'force' }) === 0);
  const packed = packBrushes([sphere, { ...capsule, enabled: false, velocityResponse: 60 }], dt);
  assert.equal(packed.length, MAX_BRUSHES * BRUSH_VEC4_COUNT * 4);
  assert.equal(packed[2], 1, 'enabled flag');
  assert.equal(packed[BRUSH_VEC4_COUNT * 4 + 2], 0, 'disabled flag');
  assert.ok(Math.abs(packed[BRUSH_VEC4_COUNT * 4 + 19] - (1 - Math.exp(-1))) < 1e-6, 'velocity blend');
  assert.ok(packed.every(Number.isFinite));
  assert.throws(() => packBrushes(new Array(MAX_BRUSHES + 1).fill(sphere), dt));

  const grid = createGridSpec('S', 1);
  const mask = rasterizeSolids(grid, [0, 0, 0], [{ shape: 'sphere', a: [0, 0.25, 0], b: [0, 0, 0], radius: 0.1 }]);
  const solidCells = mask.reduce((n, v) => n + (v >= 128 ? 1 : 0), 0);
  const expected = (4 / 3) * Math.PI * 0.1 ** 3 / grid.cellSize ** 3;
  assert.ok(Math.abs(solidCells / expected - 1) < 0.15, `sphere volume ${solidCells} vs ${expected.toFixed(0)}`);
  assert.equal(rasterizeSolids(grid, [0, 0, 0], []).reduce((a, b) => a + b, 0), 0);

  // Emission: dark below the floor, monotone in heat, Kirchhoff-bounded.
  assert.equal(emissionIntensity(DEFAULT_RENDER.heatFloor * 0.9, 1, DEFAULT_RENDER), 0);
  assert.ok(emissionIntensity(2, 0.5, DEFAULT_RENDER) > emissionIntensity(1, 0.5, DEFAULT_RENDER));
  const [r, g, b] = sampleEmission(1.5, 0.5, 0, DEFAULT_RENDER);
  assert.ok(r > g && g > b, 'flame emission is warm (r > g > b)');
  assert.ok(blueIntensity(10, 0, DEFAULT_RENDER) > 0 && blueIntensity(10, 1, DEFAULT_RENDER) === 0, 'soot hides the blue zone');

  // Presets: unique ids, brushes within limits and inside their domain.
  assert.equal(new Set(PRESETS.map((preset) => preset.id)).size, PRESETS.length);
  for (const preset of PRESETS) {
    assert.ok(preset.brushes.length <= MAX_BRUSHES);
    const spec = createGridSpec('M', preset.worldHeight, preset.aspect);
    for (const brush of preset.brushes) {
      assert.ok(Math.abs(brush.a[0]) < spec.worldSize[0] / 2 && Math.abs(brush.a[2]) < spec.worldSize[2] / 2, `${preset.id}/${brush.id} inside x/z`);
      assert.ok(brush.a[1] >= 0 && brush.a[1] < spec.worldSize[1], `${preset.id}/${brush.id} inside y`);
    }
    assert.equal(spec.cellCount % 64, 0);
    assert.ok(planMultigridLevels(spec.dims).length >= 4, `${preset.id}: multigrid depth`);
  }

  for (const tool of TOOLS) {
    const brushes = createToolBrushes(tool.id, { point: [0, 0.5, 0], cameraForward: [0, -0.2, -1], domainHeight: 1.8 });
    assert.equal(brushes.length, tool.id === 'none' ? 0 : 1, `${tool.id} brush count`);
    assert.ok(packBrushes(brushes, dt).every(Number.isFinite), `${tool.id} packs finite`);
  }

  const noise = createNoiseVolumeData(16, 3);
  assert.equal(noise.length, 16 ** 3 * 4);
  assert.deepEqual(noise, createNoiseVolumeData(16, 3), 'noise is deterministic');
}

// --- grid tiers -------------------------------------------------------------
for (const tier of GRID_TIERS) {
  const spec = createGridSpec(tier, 2);
  assert.ok(Math.abs(spec.worldSize[1] - 2) < 1e-12);
  assert.ok(Math.abs(spec.worldSize[0] / spec.dims[0] - spec.cellSize) < 1e-12, 'cubic cells');
  assert.equal(spec.cellCount % 64, 0, 'cell count is a multiple of the workgroup');
  const levels = planMultigridLevels(GRID_TIER_DIMS[tier]);
  assert.ok(levels.length >= 4, `${tier}: at least four multigrid levels`);
  assert.ok(estimateSolverBytes(spec.dims) > 0);
}
assert.throws(() => createGridSpec('M', 0));
for (const tier of GRID_TIERS) {
  assert.deepEqual(createGridSpec(tier, 1).dims, GRID_TIER_DIMS[tier], `${tier}: default aspect keeps the reference dims`);
  for (const aspect of [[2, 1.5, 1.25], [2, 1.25, 1], [1, 1, 1]]) {
    const spec = createGridSpec(tier, 1, aspect);
    const ratio = spec.cellCount / createGridSpec(tier, 1).cellCount;
    assert.ok(ratio > 0.75 && ratio < 1.3, `${tier} ${aspect}: tier is a cell budget (${ratio.toFixed(2)}×)`);
  }
}

// --- multigrid ----------------------------------------------------------------
validateSchedule(DEFAULT_VCYCLE);
assert.throws(() => validateSchedule({ ...DEFAULT_VCYCLE, postSmooth: 2 }));
assert.equal(vCycleDispatchCount(5, DEFAULT_VCYCLE), 4 * 6 + 16);
assert.equal(coarseSweepsFor([1, 2, 1]), 6, 'tiny coarsest level: few sweeps');
assert.equal(coarseSweepsFor([8, 5, 4]), 16, 'large coarsest level keeps the cap');
for (const dims of [[1, 2, 1], [3, 6, 3], [8, 5, 4], [2, 4, 2]]) assert.equal(coarseSweepsFor(dims) % 2, 0, 'even: the coarse solve ends in A');

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function convergence(dims, flags, withSolid) {
  const random = seeded(7);
  const cells = dims[0] * dims[1] * dims[2];
  let solid;
  if (withSolid) {
    // A log-like box obstacle on the floor.
    solid = new Float32Array(cells);
    for (let z = 0; z < dims[2]; z += 1) for (let y = 0; y < dims[1]; y += 1) for (let x = 0; x < dims[0]; x += 1) {
      if (y < dims[1] / 8 && Math.abs(x - dims[0] / 2) < dims[0] / 5 && Math.abs(z - dims[2] / 2) < dims[2] / 10) {
        solid[x + dims[0] * (y + dims[1] * z)] = 1;
      }
    }
  }
  const states = createCpuHierarchy(dims, solid);
  const h0 = 1 / dims[1];
  for (let i = 0; i < cells; i += 1) states[0].rhs[i] = solid?.[i] >= 0.5 ? 0 : random() * 2 - 1;
  const r0 = residualRms(states, h0, flags);
  const factors = [];
  let previous = r0;
  for (let cycle = 0; cycle < 6; cycle += 1) {
    vCycleCpu(states, h0, flags);
    const r = residualRms(states, h0, flags);
    factors.push(r / previous);
    previous = r;
  }
  return { r0, final: previous, factors };
}

const fire = { topOpen: 1, sidesOpen: 1 };
const chimney = { topOpen: 1, sidesOpen: 0 };
for (const [label, dims, flags, solid] of [
  ['open 16×32×16', [16, 32, 16], fire, false],
  ['chimney 16×32×16', [16, 32, 16], chimney, false],
  ['open + log 24×48×24', [24, 48, 24], fire, true],
]) {
  const result = convergence(dims, flags, solid);
  const worst = Math.max(...result.factors.slice(1));
  console.log(`${label}: residual ${result.r0.toExponential(2)} → ${result.final.toExponential(2)}, factors ${result.factors.map((f) => f.toFixed(3)).join(' ')}`);
  assert.ok(worst < 0.35, `${label}: V-cycle convergence factor ${worst.toFixed(3)} must stay < 0.35`);
  assert.ok(result.final < result.r0 * 1e-2, `${label}: two orders of magnitude in six cycles`);
}

// C48 stabilizers: neutral defaults, gate pieces, capped viscosity, step-independent sponges.
{
  const neutral = { ...DEFAULT_FLOW };
  assert.equal(confinementGateActive(neutral), false);
  for (const heat of [0, 0.5, 3]) assert.equal(confinementGate(heat, 1, 0, neutral), 1);
  assert.equal(viscosityWeight(2, neutral, 1 / 60, 0.01), 0);
  const gated = { ...neutral, confinementHeatMin: 0.3, confinementHeatMax: 1.2, confinementSourceCut: 1, confinementFloor: 0.05 };
  assert.equal(confinementGateActive(gated), true);
  assert.equal(confinementGate(0.2, 0, 1, gated), 0, 'below the heat band');
  assert.equal(confinementGate(2, 0, 1, gated), 1, 'above the band, away from sources and floor');
  assert.equal(confinementGate(2, 1, 1, gated), 0, 'cut at a full fuel source');
  assert.equal(confinementGate(2, 0, 0, gated), 0, 'cut at the floor');
  assert.ok(Math.abs(confinementGate(0.75, 0.5, 0.025, gated) - 0.5 * 0.5 * 0.5) < 1e-12, 'mid-band, half source, mid-ramp');
  assert.equal(confinementGate(2, 0, 1, { ...neutral, confinementHeatMin: 1, confinementHeatMax: 1 }), 1, 'empty band is inactive');
  const viscous = { ...neutral, viscosity: 2e-4, viscosityHeat: 2 };
  assert.ok(Math.abs(viscosityWeight(1, viscous, 1 / 60, 0.0225) - 2e-4 * 3 / 60 / 0.0225 ** 2) < 1e-15);
  assert.equal(viscosityWeight(-5, viscous, 1 / 60, 0.0225), viscosityWeight(0, viscous, 1 / 60, 0.0225), 'negative heat clamps');
  assert.equal(viscosityWeight(4, { ...viscous, viscosity: 1 }, 1, 0.01), VISCOSITY_DIFFUSION_CAP);
  assert.ok(VISCOSITY_DIFFUSION_CAP < 1 / 6, 'explicit 3D diffusion stability');
  assert.equal(spongeRamp(0, 5), 1); assert.equal(spongeRamp(5, 5), 0); assert.equal(spongeRamp(1, 0), 0);
  // Two half steps equal one full step: the relaxation is a per-second rate.
  assert.ok(Math.abs(spongeFactor(6, 0.7, 1 / 120) ** 2 - spongeFactor(6, 0.7, 1 / 60)) < 1e-15);
  assert.equal(spongeFactor(0, 1, 1 / 60), 1);
  assert.equal(sideDistance([0, 3, 4], [8, 16, 8]), 0.5); assert.equal(sideDistance([3, 0, 4], [8, 16, 8]), 3.5);
  assert.equal(topDistance([1, 15, 1], [8, 16, 8]), 0.5);
}

// --- C52 solid fuel ---------------------------------------------------------
{
  // Bounds-culled rasterisation equals the exhaustive one, bit for bit.
  const exhaustive = (grid, solids) => {
    const [nx, ny, nz] = grid.dims, h = grid.cellSize, out = new Uint8Array(grid.cellCount);
    const probes = solids.map((solid, i) => solidProbe(`s-${i}`, { ...solid, softness: h }));
    for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
      const p = [-grid.worldSize[0] / 2 + (x + 0.5) * h, (y + 0.5) * h, -grid.worldSize[2] / 2 + (z + 0.5) * h];
      let d = Infinity; for (const probe of probes) d = Math.min(d, solidDistance(probe, p));
      out[x + nx * (y + ny * z)] = Math.round(Math.min(1, Math.max(0, 0.5 - d / h)) * 255);
    }
    return out;
  };
  for (const preset of PRESETS.filter((p) => p.solids.length > 0)) {
    const grid = createGridSpec('S', preset.worldHeight, preset.aspect);
    assert.deepEqual(rasterizeSolids(grid, [0, 0, 0], preset.solids), exhaustive(grid, preset.solids), `${preset.id}: culled rasterisation`);
  }
}
{
  const cabin = PRESETS.find((p) => p.id === 'cabane');
  assert.ok(cabin && cabin.solidFuel, 'cabane recipe with solid fuel');
  assert.ok(cabin.solids.length <= 64, 'at most 64 cabin shapes');
  assert.ok(cabin.solids.some((s) => !s.combustible), 'non-combustible stone base');
  for (const preset of PRESETS) if (preset.id !== 'cabane') assert.ok(!preset.solidFuel && preset.solids.every((s) => !s.combustible), `${preset.id} has no wood`);
  for (const tier of GRID_TIERS) {
    const grid = createGridSpec(tier, cabin.worldHeight, cabin.aspect);
    const all = rasterizeSolids(grid, [0, 0, 0], cabin.solids);
    const wood = rasterizeCombustible(grid, [0, 0, 0], cabin.solids);
    for (let i = 0; i < wood.length; i += 1) assert.ok(wood[i] <= all[i], 'wood ⊂ solids');
    const box = woodBoxOf(grid.dims, wood);
    assert.ok(box, `${tier}: wood box`);
    for (let a = 0; a < 3; a += 1) assert.ok(box.offset[a] >= 0 && box.offset[a] + box.dims[a] <= grid.dims[a]);
    let woodCells = 0; for (const v of wood) if (v > 127) woodCells += 1;
    let boxCells = 0; for (const v of box.occupancy) if (v > 127) boxCells += 1;
    assert.equal(boxCells, woodCells, `${tier}: every wood cell inside the box`);
    // Everything inside the domain, below the lid.
    assert.ok(cabin.solids.every((s) => Math.max(Math.abs(s.a[0]), Math.abs(s.b[0])) + s.radius < grid.worldSize[0] / 2), `${tier}: cabin fits the domain width`);
  }
  assert.equal(woodBoxOf([4, 4, 4], new Uint8Array(64)), null, 'no wood, no box');
  const single = new Uint8Array(64); single[0] = 255;
  assert.deepEqual(woodBoxOf([4, 4, 4], single), { offset: [0, 0, 0], dims: [2, 2, 2], occupancy: new Uint8Array([255, 0, 0, 0, 0, 0, 0, 0]) }, 'grown by one, clamped');
}
{
  const q = DEFAULT_SOLID_FUEL, h = 0.0268;
  // Heating: toward 1 next to hot gas, cooling next to cold gas, bounded, finite.
  assert.ok(heatWood(0.2, 1.2, 0, 1, q, dt, h) > 0.2);
  assert.ok(heatWood(0.6, 0, 0, 1, q, dt, h) < 0.6);
  assert.equal(heatWood(1, 4, 0, 1, q, dt, h), 1);
  assert.equal(heatWood(0, 0, -5, 1, q, dt, h), 0);
  assert.ok(heatWood(0.8, 1.2, 0, Math.exp(-8 * dt), q, dt, h) < heatWood(0.8, 1.2, 0, 1, q, dt, h), 'water cools wood');
  for (const v of [heatWood(0.5, Infinity, 0, 1, q, dt, h), heatWood(0.5, 1e9, 1e9, 1, q, 1, 1e-6)]) assert.ok(Number.isFinite(v) && v >= 0 && v <= 1);
  assert.equal(conductionWeight({ ...q, conduction: 10 }, dt, h), CONDUCTION_DIFFUSION_CAP);
  assert.equal(conductionWeight({ ...q, conduction: -1 }, dt, h), 0);
  // Pyrolysis: nothing without an open face or below the onset; never below zero; char monotone.
  assert.deepEqual(pyrolyseWood(1, 1, 0.2, 0, q, dt), { wood: 1, theta: 1, emission: 0, char: Math.min(1, 0.2 + q.charRate * dt) });
  assert.equal(pyrolyseWood(1, q.pyrolysisOnset, 0, 3, q, dt).emission, 0);
  const burning = pyrolyseWood(1, 1, 0, 4, q, dt);
  assert.ok(burning.wood < 1 && burning.emission > 0);
  assert.ok(Math.abs(burning.emission * 4 * dt - (1 - burning.wood)) < 1e-12, 'emission per face × faces × dt = released wood');
  assert.ok(pyrolyseWood(1e-9, 1, 0, 1, q, 10).wood >= 0);
  assert.equal(pyrolyseWood(0.5, 1, 1, 2, q, dt).char, 1);
  const injection = woodInjection(q.emberRate, q, dt);
  assert.equal(injection.fuel, q.fuelYield * q.emberRate * dt);
  assert.equal(injection.emberHeat, q.emberHeat);
  assert.equal(woodInjection(0, q, dt).emberHeat, 0);
}
{
  // CPU mirror on a wall: a wood column (stone behind), lit at its foot,
  // with a crude upward gas transport standing in for the plume.
  const run = (water) => {
    const dims = [5, 20, 5], [nx, ny, nz] = dims, h = 0.03;
    const idx = (x, y, z) => x + nx * (y + ny * z);
    const solid = new Uint8Array(nx * ny * nz), wood = new Uint8Array(nx * ny * nz);
    for (let y = 0; y < 16; y += 1) { solid[idx(2, y, 2)] = 1; wood[idx(2, y, 2)] = 255; solid[idx(2, y, 1)] = 1; }
    const box = woodBoxOf(dims, wood);
    const params = { ...DEFAULT_SOLID_FUEL };
    const domain = { dims, h, solid, heat: new Float32Array(nx * ny * nz), fuel: new Float32Array(nx * ny * nz), box, wood: resetWood(box, params) };
    const soot = new Float32Array(nx * ny * nz);
    const at = (y) => ((2 - box.offset[0]) + box.dims[0] * ((y - box.offset[1]) + box.dims[1] * (2 - box.offset[2]))) * 4;
    const stoneEmission = () => domain.wood[((2 - box.offset[0]) + box.dims[0] * ((5 - box.offset[1]) + box.dims[1] * (1 - box.offset[2]))) * 4 + 2];
    const initial = domain.wood.slice();
    const ignited = new Array(16).fill(Infinity);
    let injected = 0, char = 0, stone = 0;
    for (let step = 0; step < 60 * 120; step += 1) {
      const t = step * dt;
      if (t < 4) domain.heat[idx(2, 0, 3)] = 1.2;
      stepWoodCpu(domain, params, dt, water && t > 3 ? () => Math.exp(-8 * dt) : () => 1);
      injected += injectWoodCpu(domain, params, dt);
      for (let i = 0; i < domain.heat.length; i += 1) {
        if (solid[i]) continue;
        const r = reactCell({ fuel: domain.fuel[i], heat: domain.heat[i], soot: soot[i], reaction: 0 }, p, dt);
        domain.fuel[i] = r.fuel; domain.heat[i] = r.heat; soot[i] = r.soot;
      }
      const k = Math.min(1, 0.5 * dt / h);
      for (let y = ny - 1; y > 0; y -= 1) for (let z = 0; z < nz; z += 1) for (let x = 0; x < nx; x += 1) {
        const i = idx(x, y, z), j = idx(x, y - 1, z);
        if (solid[i] || solid[j]) continue;
        domain.heat[i] += k * (domain.heat[j] - domain.heat[i]);
        domain.fuel[i] += k * (domain.fuel[j] - domain.fuel[i]);
      }
      for (let y = 0; y < 16; y += 1) if (ignited[y] === Infinity && domain.wood[at(y) + 1] >= params.pyrolysisOnset) ignited[y] = t;
      // Char never decreases.
      let total = 0; for (let y = 0; y < 16; y += 1) total += domain.wood[at(y) + 3];
      assert.ok(total >= char - 1e-6); char = total;
      stone = Math.max(stone, stoneEmission());
      if (step % 600 === 0) for (const v of domain.wood) assert.ok(Number.isFinite(v));
    }
    let w0 = 0, w1 = 0; for (let i = 0; i < initial.length; i += 4) { w0 += initial[i]; w1 += domain.wood[i]; }
    return { ignited, injected, w0, w1, stone, domain, params, box };
  };
  const dry = run(false);
  assert.ok(dry.ignited.every(Number.isFinite), 'the front climbs the whole wall');
  for (let y = 1; y < 16; y += 1) assert.ok(dry.ignited[y] >= dry.ignited[y - 1], 'monotone ignition front');
  assert.ok(dry.ignited[15] > dry.ignited[0] + 1, 'the front takes time to climb');
  assert.equal(dry.stone, 0, 'stone never emits');
  assert.ok(dry.injected <= DEFAULT_SOLID_FUEL.fuelYield * dry.w0 * (1 + 1e-5), 'fuel bounded by the initial wood');
  assert.ok(Math.abs(dry.injected - DEFAULT_SOLID_FUEL.fuelYield * (dry.w0 - dry.w1)) <= 1e-4 * DEFAULT_SOLID_FUEL.fuelYield * dry.w0, 'released wood becomes fuel');
  assert.ok(dry.w1 < 0.5 * dry.w0, 'the wall burns down');
  const wet = run(true);
  assert.ok(wet.w1 > 0.9 * wet.w0, 'water stops the fire');
  assert.ok(wet.ignited.some((t) => t === Infinity), 'water stops the front');
  // reset() mirror is exact.
  assert.deepEqual(resetWood(dry.box, dry.params, dry.domain.wood), resetWood(dry.box, dry.params));
}

console.log('core-sim: OK');
