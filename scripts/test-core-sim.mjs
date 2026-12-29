// Flame Core v2 — CPU mirrors of the solver: combustion and multigrid.
// Run: node --disable-warning=ExperimentalWarning --experimental-strip-types scripts/test-core-sim.mjs
import assert from 'node:assert/strict';
import { checkWaterVectors } from './refonte/c141b-water.mjs';
checkWaterVectors();
import { decorVisibility } from '../src/core/render/decorLight.ts';
import { HAZE_STEPS, hazeGridSampler, hazeIndex, hazeMarch } from '../src/core/render/heatHaze.ts';
import { conductBarCell, stepMetalHeat } from '../src/core/render/heatedMetal.ts';
{
  let heat = 0;
  for (let i = 0; i < 90; i++) heat = stepMetalHeat(heat, 1, 1/60);
  assert.ok(Math.abs(heat - (1 - Math.exp(-1))) < 1e-12);
  assert.equal(stepMetalHeat(heat, 0, 0), heat);
  const hot = heat;
  for (let i = 0; i < 300; i++) heat = stepMetalHeat(heat, 0, 1/60);
  assert.ok(Math.abs(heat - hot / Math.E) < 1e-12);
}
{
  let heat = [1,0,0,0];
  const step = () => heat.map((v,i) => conductBarCell(heat[i-1] ?? v,v,heat[i+1] ?? v,1/60));
  heat = step();
  assert.ok(heat[1]>0 && heat[2]===0);
  heat = step();
  assert.ok(heat[2]>0 && heat[3]===0);
  assert.ok(Math.abs(heat.reduce((sum,v)=>sum+v,0)-1)<1e-12);
  assert.equal(conductBarCell(0.6,0.6,0.6,1/60),0.6);
}
import { PaddleRunoff } from '../src/core/paddleRunoff.ts';
{
  for (const tilt of [-0.5,0.5]) {
    const pose = createPaddleMotion();
    pose.angle = tilt;
    pose.center = [0,1,0];
    const flow = new PaddleRunoff();
    const jet = waterTestBrush('outil-eau', { a:pose.center, strength:7 });
    const hits = [];
    for (let i=0;i<180;i++) {
      flow.step(pose,i<30 ? jet : undefined,1/60,3.2);
      for (const hit of flow.impacts) hits.push(hit.a[0]);
      if (i<30) assert.equal(hits.length,0);
    }
    assert.ok(hits.length>0 && hits.every(x => x*tilt<0));
    assert.equal(flow.drops.length,0);
  }
}
import { WetFuel, createBrush as waterTestBrush } from '../src/core/sim/emitters.ts';
{
  const bed = waterTestBrush('foyer', { shape: 'box', b: [0.45, 0.015, 0.45] });
  const water = waterTestBrush('outil-eau', { kind: 'quench', shape: 'capsule', strength: 7,
    a: [0, 0.3, 0], b: [0, 0.3, -0.1] });
  const wet = new WetFuel();
  const miss = { ...water, a: [2, 0.3, 0], b: [2, 0.3, -0.1] };
  assert.equal(wet.apply(bed, [miss], 3.2, 3), bed);
  assert.equal(wet.steam.length, 0);
  const partial = wet.apply(bed, [water], 3.2, 0.5);
  assert.ok(partial.enabled && partial.fuelRate < bed.fuelRate && partial.heat < bed.heat);
  for (let i = 0; i < 120; i++) wet.apply(bed, [water], 3.2, 1 / 60);
  assert.equal(wet.apply(bed, [], 3.2, 1).enabled, false);
  assert.equal(wet.effective(bed).fuelRate, 0);
  const pool = { ...bed, id: 'nappe' };
  wet.apply(pool, [water], 3.2, 3);
  assert.equal(wet.bed[8*16+8], 0);
  assert.equal(wet.bed[0], 255);
  assert.ok(wet.effective(pool).enabled);
  const local = new WetFuel();
  const left = { ...water, a: [-0.28,0.06,0], b: [-0.28,0.06,-0.1] };
  for (let step=0; step<600; step++) local.apply(pool,[left],3.2,1/60,step/60);
  assert.ok(local.steam.length > 0 && local.steam.length <= 24);
  assert.ok(local.steam.every(p => Math.abs(p.x+0.28)<0.12));
  const lastBirth = Math.max(...local.steam.map(p => p.born));
  local.apply(pool,[miss],3.2,1,12);
  assert.equal(Math.max(...local.steam.map(p => p.born)),lastBirth);
  const bellows = waterTestBrush('outil-souffle', {kind:'force',a:left.a,radius:0.15,softness:0.02,strength:80});
  const bank = new WetFuel(), cold = new WetFuel();
  const cell = 8*16+3;
  for (let i=0;i<150;i++) {
    bank.apply(pool,[left],3.2,1/60,i/60);
    cold.apply(pool,[left],3.2,1/60,i/60);
  }
  const banked = bank.heatAt(cell,2.5);
  assert.equal(bank.bed[cell],0);
  assert.ok(banked>0.1 && banked<1);
  for (let i=0;i<120;i++) {
    bank.apply(pool,[bellows],3.2,1/60,2.5+i/60);
    cold.apply(pool,[bellows],3.2,1/60,120+i/60);
  }
  assert.ok(bank.bed[cell]>240 && bank.heatAt(cell,4.5)>banked);
  assert.equal(cold.bed[cell],0);
  assert.equal(bed.enabled, true);
  assert.ok(stepMetalHeat(0.8, 1, 0.35, 1) < 0.3);
  assert.equal(stepMetalHeat(0, 0, 1, 1), 0);
}
import {
  DEFAULT_COMBUSTION,
  FUEL_MAX,
  OXYGEN_Q_EPSILON,
  SOOT_MAX,
  TSL_ONLY_COMBUSTION_KEYS,
  clampDeficit,
  conservativeDeficitCaps,
  deficitAfterStep,
  enteredFromOutside,
  frozenCombustionParams,
  oxygenModelActive,
  sampleDeficit,
  transportDeficit,
  transportDeficitConservative,
  HEAT_MAX,
  expansionSource,
  integrateParcel,
  radiativeCool,
  reactCell,
} from '../src/core/sim/combustion.ts';
import {
  DEFAULT_VCYCLE,
  boundaryGhostVelocity,
  clampBoundaryVelocity,
  createCpuHierarchy,
  planMultigridLevels,
  residualRms,
  residualCpu,
  smoothCpu,
  vCycleCpu,
  vCycleDispatchCount,
  validateSchedule,
  coarseSweepsFor,
} from '../src/core/sim/multigrid.ts';
import { GRID_TIERS, GRID_TIER_DIMS, createGridSpec, estimateSolverBytes } from '../src/core/sim/gridSpec.ts';
import { MAX_BRUSHES, BRUSH_VEC4_COUNT, FUEL_NOISE_SCALE, brushWeight, createBrush, estimateBrushPower, fuelBrushWeight, fuelProfileNoise, packBrushes } from '../src/core/sim/emitters.ts';
import { rasterizeCombustible, rasterizeSolids } from '../src/core/sim/solids.ts';
import {
  CONDUCTION_DIFFUSION_CAP, DEFAULT_SOLID_FUEL, bellowsStoke, conductionWeight, heatWood, injectWoodCpu, pyrolyseWood, resetWood, stepWoodCpu, woodBoxOf, woodInjection,
} from '../src/core/sim/solidFuel.ts';
import { brushSignedDistance as solidDistance, createBrush as solidProbe } from '../src/core/sim/emitters.ts';
import {
  COLLAPSE_FALL_SECONDS, MAX_COLLAPSE_GROUPS, buildCollapseLayout, debrisHeat, decideCollapse, effectiveSolid, emptyGroupStates, fallProgress, supportSums,
} from '../src/core/sim/collapse.ts';
import { AIR_OXYGEN, FLAME_RISE, ORDINARY_AIR, OXYGEN_LIMIT, WOOD_OXYGEN_LIMIT, airEffect, flameHeight, flameRise, oxygenRate, windMixing, windTilt } from '../src/core/sim/fireLaws.ts';
import { stepWindFeed, windFeedGain, windFeedTarget } from '../src/core/sim/windFeed.ts';
import { DEFAULT_FLOW, FlameSolver, TSL_ONLY_FLOW_KEYS, frozenFlowParams } from '../src/core/sim/FlameSolver.ts';
import {
  PLUME_FUEL_BOUNDS, plumeBreathWave, plumeBuoyancyMod, plumeEddyAcceleration, plumeEddyMask, plumeFreedomActive, plumeFuelMod,
} from '../src/core/sim/plumeFreedom.ts';
import {
  VISCOSITY_DIFFUSION_CAP, confinementGate, confinementGateActive, sideDistance, spongeFactor, spongeRamp, topDistance, viscosityWeight,
} from '../src/core/sim/stabilizers.ts';
import { DEFAULT_RENDER, blueIntensity, emissionIntensity, sampleEmission } from '../src/core/render/flameShading.ts';
import { PRESETS, presetSupportsPaddle } from '../src/core/presets.ts';
import { createNoiseVolumeData, NOISE_SIZE } from '../src/core/noise.ts';
import { TOOLS, createToolBrushes } from '../src/core/tools.ts';
import { movingCoverage, movingDistance, movingDragWeight, movingVelocity, movingWallComponent, validateMovingObstacle } from '../src/core/sim/movingObstacle.ts';
import { createPaddleMotion, stepPaddle } from '../src/core/paddleMotion.ts';
import { ScenePaddle } from '../src/core/ScenePaddle.ts';

// C84: every advertised recipe and tier fits the analytic blade, including at full tilt.
{
  assert.deepEqual(PRESETS.filter((preset) => !presetSupportsPaddle(preset)).map((preset) => preset.id), ['cabane', 'couloir']);
  for (const preset of PRESETS.filter(presetSupportsPaddle)) for (const tier of ['S', 'M', 'L', 'XL']) {
    const grid = createGridSpec(tier, preset.worldHeight, preset.aspect);
    const paddle = new ScenePaddle(grid);
    for (const sign of [-1, 1]) {
      paddle.setTarget([sign * 1000, sign * 1000, sign * 1000], sign * Math.PI / 3);
      for (let step = 0; step < 1600; step++) paddle.step(1 / 60);
      const { center, halfSize, angle } = paddle.body;
      assert.deepEqual(center, paddle.target);
      assert.deepEqual(paddle.mesh.position.toArray(), center);
      assert.equal(paddle.mesh.rotation.z, angle);
      validateMovingObstacle(paddle.body, grid.cellSize);
      const [w, h, d] = grid.worldSize;
      const xy = Math.hypot(halfSize[0], halfSize[1]);
      assert.ok(Math.abs(center[0]) + xy <= w / 2 + 1e-12);
      assert.ok(center[1] >= xy && center[1] + xy <= h + 1e-12);
      assert.ok(Math.abs(center[2]) + halfSize[2] <= d / 2 + 1e-12);
    }
    paddle.dispose();
  }
}

// A repeated release must not notify Three's geometry and material listeners again.
{
  const paddle = new ScenePaddle(createGridSpec('M', 1.8));
  const releases = { geometry: 0, material: 0 };
  for (const piece of paddle.mesh.children) {
    piece.geometry.addEventListener('dispose', () => releases.geometry++);
    piece.material.addEventListener('dispose', () => releases.material++);
  }
  paddle.dispose();
  assert.deepEqual(releases, { geometry: 2, material: 2 });
  paddle.dispose();
  assert.deepEqual(releases, { geometry: 2, material: 2 }, 'ScenePaddle.dispose() is idempotent');
}

// C74: analytic moving wall, rejection, rotation, switch-off and bounded pointer motion.
{
  const h = 0.025;
  const body = { center: [0, 1, 0], halfSize: [0.32, 0.045, 0.22], angle: 0, velocity: [0.4, 0.1, 0], angularVelocity: 1 };
  validateMovingObstacle(body, h);
  assert.ok(movingDistance(body, [0, 1, 0]) < 0);
  assert.equal(movingCoverage(body, [0.4, 1, 0], h, true), 0);
  assert.equal(movingCoverage(body, [0, 1.03, 0], h, true), 1);
  assert.equal(movingCoverage({ ...body, angle: Math.PI / 2 }, [0, 1.25, 0], h, true), 1);
  assert.equal(movingCoverage({ ...body, angle: Math.PI / 2 }, [0.25, 1, 0], h, true), 0);
  assert.equal(movingCoverage(null, [0, 1, 0], h, true), 0);
  assert.equal(movingCoverage(body, [0.32, 1, 0], h * 8, false), 0.5);
  movingVelocity(body, [0.2, 1.1, 0]).forEach((v, i) => assert.ok(Math.abs(v - [0.3, 0.3, 0][i]) < 1e-12));
  assert.deepEqual(movingVelocity(null, [1, 1, 1]), [0, 0, 0]);
  const a = movingDragWeight(body, [0, 1.06, 0], h, 1 / 60);
  assert.ok(a > 0 && a < 1);
  assert.equal(movingDragWeight(body, [0, 2, 0], h, 1 / 60), 0);
  assert.equal(movingDragWeight(null, [0, 1, 0], h, 1 / 60), 0);
  assert.equal(movingWallComponent(3, 0.4, 1), 0.4);
  assert.equal(movingWallComponent(-3, 0.4, 1), -3);
  assert.equal(movingWallComponent(-3, -0.4, -1), -0.4);
  for (const patch of [{ angle: NaN }, { velocity: [10, 0, 0] }, { center: [Infinity, 0, 0] }, { halfSize: [1, 0, 1] }, { angularVelocity: 3 }]) {
    assert.throws(() => validateMovingObstacle({ ...body, ...patch }, h), RangeError);
  }
  const state = createPaddleMotion();
  state.target = [-1e6, 1e6, 1e6]; state.targetAngle = 100;
  for (let i = 0; i < 360; i++) {
    const previous = [...state.center], angle = state.angle;
    stepPaddle(state, 1 / 60, h);
    const surfaceTravel = Math.hypot(...state.center.map((v, j) => v - previous[j])) + Math.abs(state.angle - angle) * Math.hypot(...state.halfSize);
    assert.ok(surfaceTravel <= 0.8 * h + 1e-10, 'pointer teleport bounded per step');
    validateMovingObstacle(state, h);
  }
  assert.deepEqual(state.center, [-0.57, 1.7, 0.55]);
  assert.deepEqual(state.velocity, [0, 0, 0]);
  assert.equal(state.angularVelocity, 0);
  assert.throws(() => stepPaddle(state, 0, h), RangeError);
  assert.throws(() => stepPaddle({ ...state, target: [NaN, 0, 0] }, 1 / 60, h), RangeError);

  // The same analytic level occupancies feed the existing CPU pressure mirror.
  // A tilted paddle must still converge, including when it moves between solves.
  for (const angle of [0, 0.6]) {
    const levels = createCpuHierarchy([16, 32, 16]);
    const box = { ...body, center: [0.4, 0.8, 0.4], halfSize: [0.2, 0.05, 0.18], angle };
    for (const { level, solid, rhs } of levels) {
      const spacing = 0.05 * level.spacingScale, [nx, ny, nz] = level.dims;
      for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
        const i = x + nx * (y + ny * z);
        solid[i] = movingCoverage(box, [(x + 0.5) * spacing, (y + 0.5) * spacing, (z + 0.5) * spacing], spacing, level.spacingScale === 1);
        rhs[i] = solid[i] < 0.999 ? Math.sin(x + 2 * y + 3 * z) : 0;
      }
    }
    const flags = { topOpen: 1, sidesOpen: 1 }, before = residualRms(levels, 0.05, flags);
    for (let i = 0; i < 6; i++) vCycleCpu(levels, 0.05, flags);
    assert.ok(residualRms(levels, 0.05, flags) < before * 0.1, 'pressure converges around analytic paddle');
  }
}

// The empty pressure stencil keeps the six face contributions, including on
// a coarsest 1×2×1 domain where opposite neighbours clamp to the same cell.
for (const dims of [[4, 8, 4], [1, 2, 1]]) {
  const [state] = createCpuHierarchy(dims);
  for (let i = 0; i < state.a.length; i++) {
    state.a[i] = Math.sin(i + 1);
    state.rhs[i] = Math.cos(3 * i);
  }
  for (const topOpen of [0, 1]) for (const sidesOpen of [0, 1]) {
    const flags = { topOpen, sidesOpen };
    const masked = new Float32Array(state.a.length), empty = new Float32Array(state.a.length);
    smoothCpu(state, state.a, masked, 0.05, DEFAULT_VCYCLE.omega, flags);
    smoothCpu(state, state.a, empty, 0.05, DEFAULT_VCYCLE.omega, flags, true);
    assert.deepEqual(empty, masked);
    residualCpu(state, state.a, masked, 0.05, flags);
    residualCpu(state, state.a, empty, 0.05, flags, true);
    assert.deepEqual(empty, masked);
  }
}

{
  const grid = createGridSpec('S', 1);
  const solver = new FlameSolver({ renderer: {}, grid, emptyPressureDomain: true });
  const mask = new Uint8Array(grid.cellCount);
  solver.setEmptyPressureEnabled(true);
  assert.equal(solver.emptyPressureDomain.value, 1);
  mask[mask.length - 1] = 1;
  solver.setSolidMask(mask);
  assert.equal(solver.emptyPressureDomain.value, 0, 'even partial occupancy uses the masked stencil');
  solver.setEmptyPressureEnabled(false);
  mask.fill(0);
  solver.setSolidMask(mask);
  assert.equal(solver.emptyPressureDomain.value, 0, 'removing an obstacle respects the profile');
  solver.setEmptyPressureEnabled(true);
  assert.equal(solver.emptyPressureDomain.value, 1);
  solver.dispose();
}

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

// C80 : profil horizontal, bruit filtré et injection avant les deux combustions.
{
  const box = createBrush('nappe', {
    shape: 'box', a: [0, 0, 0], b: [0.45, 0.015, 0.45], radius: 0.02, softness: 0.06,
  });
  const profiled = { ...box, fuelEdgeNoise: 0.14, fuelFalloff: 0.15 };
  const noise = createNoiseVolumeData();
  const center = [0, 0, 0], edge = [0.47, 0, 0], outside = [1, 0, 0];
  const n = fuelProfileNoise(noise, NOISE_SIZE, edge);
  assert.ok(n > 0 && n < 1);
  assert.equal(n, fuelProfileNoise(createNoiseVolumeData(), NOISE_SIZE, edge));
  assert.ok(Math.abs(n - fuelProfileNoise(noise, NOISE_SIZE, [edge[0] - 1 / FUEL_NOISE_SCALE, 0, 0])) < 1e-12);
  const texel = [1, 2, 3];
  const texelCenter = texel.map((v) => (v + 0.5) / (FUEL_NOISE_SCALE * NOISE_SIZE));
  assert.ok(Math.abs(fuelProfileNoise(noise, NOISE_SIZE, texelCenter) -
    noise[4 * (1 + NOISE_SIZE * (2 + NOISE_SIZE * 3)) + 3] / 255) < 1e-12);
  assert.equal(fuelBrushWeight(profiled, center, n), 1);
  assert.equal(fuelBrushWeight(profiled, [0, 0.01, 0], n), brushWeight(box, [0, 0.01, 0]));
  assert.equal(fuelBrushWeight(profiled, outside, n), 0);
  assert.equal(fuelBrushWeight({ ...profiled, kind: 'quench' }, center, n), 0);
  assert.equal(fuelBrushWeight({ ...profiled, enabled: false }, center, n), 0);
  const noiseOnly = { ...profiled, fuelFalloff: 0 };
  const zero = fuelBrushWeight({ ...noiseOnly, fuelEdgeNoise: 0 }, edge, 0.8);
  const epsilon = fuelBrushWeight({ ...noiseOnly, fuelEdgeNoise: 1e-6 }, edge, 0.8);
  const nominal = fuelBrushWeight(noiseOnly, edge, 0.8);
  assert.ok(Math.abs(zero - 0.5) < 1e-12);
  assert.ok(Math.abs(epsilon - zero) < 3e-5);
  assert.ok(nominal < epsilon);
  const gradientOnly = { ...profiled, fuelEdgeNoise: 0 };
  assert.ok(fuelBrushWeight(noiseOnly, edge, 0.3) > fuelBrushWeight(noiseOnly, edge, 0.6));
  assert.equal(fuelBrushWeight(gradientOnly, edge, 0), fuelBrushWeight(gradientOnly, edge, 1));
  assert.ok(fuelBrushWeight(gradientOnly, edge, 0) < brushWeight(box, edge));
  for (const shape of ['sphere', 'capsule']) {
    const radial = { ...profiled, shape, radius: 0.2, b: [0, 1, 0] };
    assert.equal(fuelBrushWeight(radial, center, n), 1);
    assert.ok(fuelBrushWeight(radial, [0.16, 0, 0], n) < brushWeight(radial, [0.16, 0, 0]));
    assert.equal(fuelBrushWeight(radial, outside, n), 0);
  }
  assert.deepEqual(packBrushes([box], dt), packBrushes([profiled], dt));
  for (const oxygenDemand of [0, 2]) {
    const params = { ...DEFAULT_COMBUSTION, oxygenDemand };
    const heat = 1.5;
    const fuel = box.fuelRate * dt * brushWeight(box, edge);
    const weight = fuelBrushWeight(profiled, edge, 0.65);
    assert.equal(fuelBrushWeight({ ...profiled, fuelEdgeNoise: 0, fuelFalloff: 0 }, edge, n), brushWeight(box, edge));
    assert.equal(brushWeight(profiled, edge), brushWeight(box, edge));
    assert.ok(weight < brushWeight(box, edge));
    const before = reactCell({ fuel, heat, soot: 0, reaction: 0 }, params, dt, 0);
    const after = reactCell({ fuel: box.fuelRate * dt * weight, heat, soot: 0, reaction: 0 }, params, dt, 0);
    assert.ok(after.reaction < before.reaction);
  }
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

// --- C53 erosion and collapses ----------------------------------------------
{
  // Two posts hold a beam; a log lies latent on the floor as its debris.
  const grid = { tier: 'S', dims: [16, 24, 8], cellSize: 0.03, worldSize: [0.48, 0.72, 0.24], cellCount: 16 * 24 * 8 };
  const wood = (a, b, tag, radius = 0.04) => ({ shape: 'capsule', a, b, radius, combustible: true, tag });
  const solids = [wood([-0.15, 0.05, 0], [-0.15, 0.45, 0], 'post'), wood([0.15, 0.05, 0], [0.15, 0.45, 0], 'post'), wood([-0.18, 0.52, 0], [0.18, 0.52, 0], 'beam')];
  const group = { id: 'poutre', members: ['beam'], supports: ['post'], threshold: 0.35, pivot: [0, 0.52, 0], axis: [0, 0, 1], angle: 0, drop: 0.4,
    debris: [wood([-0.15, 0.05, 0.06], [0.15, 0.05, 0.06], undefined, 0.035)] };
  const layout = buildCollapseLayout(grid, solids, [group], 1);
  assert.ok(layout && layout.groupCount === 1);
  const { box, groups } = layout;
  const cells = box.occupancy.length;
  let members = 0, supports = 0, debris = 0;
  for (let i = 0; i < cells; i += 1) { if (groups[i * 4] === 1) members++; if (groups[i * 4 + 1] & 1) supports++; if (groups[i * 4 + 2] === 1) debris++; }
  assert.ok(members > 0 && supports > 0 && debris > 0, 'members, supports and debris rasterised');
  assert.ok(layout.initialSupport[0] > 0 && layout.initialSupport[1] === 0);
  assert.throws(() => buildCollapseLayout(grid, solids, Array.from({ length: MAX_COLLAPSE_GROUPS + 1 }, () => group), 1));
  // Initial effective solid: the occupancy, debris latent.
  const w0 = new Float32Array(cells * 4);
  for (let i = 0; i < cells; i += 1) if (box.occupancy[i] > 127) w0[i * 4] = box.occupancy[i] / 255;
  let states = emptyGroupStates();
  const initial = effectiveSolid(grid.dims, layout, w0, states, 0.02);
  for (let i = 0; i < initial.length; i += 1) assert.equal(initial[i], Math.fround(layout.occupancy[i] / 255));
  // Supports at 50 %: holds; at 30 %: falls once, at that time, and stays down.
  const scaled = (k) => { const w = w0.slice(); for (let i = 0; i < cells; i += 1) if ((groups[i * 4 + 1] & 1) !== 0) w[i * 4] *= k; return w; };
  const sum = (w) => supportSums(w, 4, box, groups, () => true);
  states = decideCollapse(states, sum(scaled(0.5)), layout, [group], 10);
  assert.equal(states[0].collapsed, 0);
  states = decideCollapse(states, sum(scaled(0.3)), layout, [group], 11);
  assert.deepEqual(states[0], { collapsed: 1, time: 11 });
  states = decideCollapse(states, sum(w0), layout, [group], 12);
  assert.deepEqual(states[0], { collapsed: 1, time: 11 }, 'monotone: a fallen group never rises');
  for (let g = 1; g < MAX_COLLAPSE_GROUPS; g += 1) assert.equal(states[g].collapsed, 0, 'groups without supports never fall');
  // After the fall: the beam leaves the solid, the debris enters it.
  const fallen = effectiveSolid(grid.dims, layout, w0, states, 0.02);
  const [nx, ny] = grid.dims;
  for (let b = 0; b < cells; b += 1) {
    const x = b % box.dims[0] + box.offset[0], y = Math.floor(b / box.dims[0]) % box.dims[1] + box.offset[1], z = Math.floor(b / (box.dims[0] * box.dims[1])) + box.offset[2];
    const g = x + nx * (y + ny * z);
    if (groups[b * 4] === 1) assert.equal(fallen[g], 0);
    if (groups[b * 4 + 2] === 1) assert.ok(fallen[g] > 0.5);
  }
  // Erosion: a spent wood cell leaves the solid; stone (non-wood) never does.
  const spent = w0.slice();
  const post = [...Array(cells).keys()].find((i) => (groups[i * 4 + 1] & 1) && box.occupancy[i] > 127);
  spent[post * 4] = 0.01;
  const eroded = effectiveSolid(grid.dims, layout, spent, emptyGroupStates(), 0.02);
  assert.equal(eroded.reduce((n, v, i) => n + (v !== initial[i] ? 1 : 0), 0), 1, 'exactly the spent cell erodes');
  // Reset restores the initial solid.
  assert.deepEqual(effectiveSolid(grid.dims, layout, w0, emptyGroupStates(), 0.02), initial);
  // Fall progress and debris heat.
  assert.equal(fallProgress(11, states[0]), 0);
  assert.equal(fallProgress(11 + COLLAPSE_FALL_SECONDS, states[0]), 1);
  assert.equal(fallProgress(20, { collapsed: 0, time: 0 }), 0);
  assert.equal(debrisHeat(11, 11, 12), 1);
  assert.ok(debrisHeat(23, 11, 12) < 0.37 && debrisHeat(23, 11, 12) > 0.36);
}
{
  // Mirror: a wood wall burns and hollows; eroded cells leave the solid at
  // ticks, which opens new faces deeper in the wood. Debris of a fallen group
  // keeps a heat floor while outside the solid, and never emits.
  const dims = [5, 20, 6], [nx, ny, nz] = dims, h = 0.03;
  const idx = (x, y, z) => x + nx * (y + ny * z);
  const occupancy = new Uint8Array(nx * ny * nz), wood = new Uint8Array(nx * ny * nz);
  for (let y = 0; y < 14; y += 1) for (const z of [2, 3]) { occupancy[idx(2, y, z)] = 255; wood[idx(2, y, z)] = 255; }
  const box = woodBoxOf(dims, wood);
  const layout = { occupancy, box, groups: new Uint8Array(box.occupancy.length * 4), initialSupport: new Float32Array(MAX_COLLAPSE_GROUPS), groupCount: 0 };
  const params = { ...DEFAULT_SOLID_FUEL };
  const solid = new Uint8Array(nx * ny * nz);
  const domain = { dims, h, solid, heat: new Float32Array(nx * ny * nz), fuel: new Float32Array(nx * ny * nz), box, wood: resetWood(box, params) };
  const w0 = domain.wood.reduce((s, v, i) => (i % 4 === 0 ? s + v : s), 0);
  const tick = () => { const e = effectiveSolid(dims, layout, domain.wood, emptyGroupStates(), params.erosionThreshold); for (let i = 0; i < e.length; i += 1) solid[i] = e[i] > 0.5 ? 1 : 0; };
  tick();
  const soot = new Float32Array(nx * ny * nz);
  const context = { time: 0, debrisFall: () => -1 };
  let injected = 0, erodedBefore = 0, innerEmitted = false;
  const erodedCount = () => { let n = 0; for (let i = 0; i < solid.length; i += 1) if (wood[i] && !solid[i]) n++; return n; };
  for (let step = 0; step < 60 * 400; step += 1) {
    const t = step * dt;
    context.time = t;
    if (step > 0 && step % Math.round(params.erosionInterval / dt) === 0) {
      tick();
      const n = erodedCount();
      assert.ok(n >= erodedBefore, 'erosion is monotone');
      erodedBefore = n;
    }
    if (t < 4) domain.heat[idx(2, 0, 4)] = 1.2;
    stepWoodCpu(domain, params, dt, () => 1, context);
    injected += injectWoodCpu(domain, params, dt);
    // The back column (z = 2) only opens once the front one (z = 3) erodes.
    const back = ((2 - box.offset[0]) + box.dims[0] * ((6 - box.offset[1]) + box.dims[1] * (2 - box.offset[2]))) * 4;
    if (domain.wood[back + 2] > 0 && solid[idx(2, 6, 3)] === 0) innerEmitted = true;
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
  }
  const w1 = domain.wood.reduce((s, v, i) => (i % 4 === 0 ? s + v : s), 0);
  assert.ok(erodedBefore > 14, `the wall hollows (${erodedBefore} eroded cells)`);
  assert.ok(innerEmitted, 'eroded front cells expose the wood behind');
  assert.ok(injected <= DEFAULT_SOLID_FUEL.fuelYield * w0 * (1 + 1e-5), 'fuel still bounded by the initial wood');
  assert.ok(Math.abs(injected - DEFAULT_SOLID_FUEL.fuelYield * (w0 - w1)) <= 1e-4 * DEFAULT_SOLID_FUEL.fuelYield * w0);
  // Debris outside the solid: heat floor, no emission; spent cells keep their char.
  const latent = { dims: [3, 3, 3], h, solid: new Uint8Array(27), heat: new Float32Array(27), fuel: new Float32Array(27),
    box: { offset: [0, 0, 0], dims: [3, 3, 3], occupancy: Uint8Array.from({ length: 27 }, (_, i) => (i === 13 ? 255 : 0)) }, wood: new Float32Array(27 * 4) };
  latent.wood[13 * 4] = 1; latent.wood[13 * 4 + 3] = 0.4;
  stepWoodCpu(latent, params, dt, () => 1, { time: 15, debrisFall: () => 11 });
  assert.ok(Math.abs(latent.wood[13 * 4 + 1] - debrisHeat(15, 11, params.debrisCooling)) < 1e-6);
  assert.deepEqual([latent.wood[13 * 4], latent.wood[13 * 4 + 2], latent.wood[13 * 4 + 3]], [1, 0, Math.fround(0.4)]);
}

{
  // C81 variant choice in TypeScript: same dispatch count, the historic passes while q = 0,
  // the oxygen variants (built once) while q > 0, and back again (0 → positive → 0).
  for (const maccormack of [true, false]) {
    const batches = [];
    const renderer = { compute: (batch) => batches.push([...batch]) };
    const grid = createGridSpec('S', 1, [1, 2, 1]);
    const solver = new FlameSolver({ renderer, grid, maccormack });
    const names = (batch) => batch.map((pass) => pass.name);
    solver.step(dt); solver.step(dt);
    const historic = names(batches[1]);
    assert.ok(!historic.some((name) => name.endsWith('-o2')));
    solver.setCombustion({ oxygenDemand: 2, sootFormation: 5 });
    solver.step(dt);
    const oxygen = names(batches[2]);
    assert.equal(oxygen.length, historic.length, 'same dispatch count');
    assert.equal(solver.dispatchesPerStep, historic.length);
    const changed = oxygen.filter((name, i) => name !== historic[i]);
    assert.deepEqual(changed, maccormack
      ? ['core/advect-scalars-o2', 'core/maccormack-scalars-o2', 'core/react-c-o2', 'core/advect-velocity-o2', 'core/project-o2']
      : ['core/advect-scalars-o2', 'core/react-b-o2', 'core/advect-velocity-o2', 'core/project-o2']);
    solver.step(dt);
    assert.ok(batches[3].every((pass, i) => pass === batches[2][i]), 'oxygen graphs built once');
    solver.setCombustion({ oxygenDemand: 0 });
    solver.step(dt);
    assert.ok(batches[4].every((pass, i) => pass === batches[1][i]), 'q = 0: the historic graphs, as built');
    assert.ok(!solver.warmupPasses(dt).some((pass) => pass.name.endsWith('-o2')), 'warmup: historic graphs only while off');
    solver.setCombustion({ oxygenDemand: 1 });
    const warm = solver.warmupPasses(dt).map((pass) => pass.name);
    assert.ok(['core/advect-scalars-o2', 'core/react-b-o2', 'core/react-c-o2', 'core/project-o2'].every((name) => warm.includes(name)), 'warmup compiles the oxygen graphs when on');
    solver.dispose(); solver.dispose();
  }
}

// --- C81 oxygen-limited combustion, rich-zone soot ---------------------------
{
  const f16 = Math.f16round;
  const q = 2.5;
  const o2 = { ...DEFAULT_COMBUSTION, oxygenDemand: q, sootFormation: 6 };
  const cells = [[1, 0, 0, 0], [1, 1.5, 0, 0], [2, 3, 0.4, 0], [0, 2, 1, 0], [4, 4, 4, 0], [-1, -2, -3, 0], [1e6, 1e6, 1e6, 0]]
    .map(([fuel, heat, soot, reaction]) => ({ fuel, heat, soot, reaction }));
  // Model off: the historic step for any deficit and any formation rate; the frozen projection drops the keys.
  assert.equal(oxygenModelActive(DEFAULT_COMBUSTION), false);
  assert.equal(oxygenModelActive(o2), true);
  assert.deepEqual(Object.keys(frozenCombustionParams(o2)).filter((key) => TSL_ONLY_COMBUSTION_KEYS.includes(key)), []);
  for (const cell of cells) for (const deficit of [0, 0.5, 1, -3, NaN]) for (const dt of [0, 1 / 60, 0.1]) {
    const historic = reactCell(cell, frozenCombustionParams(DEFAULT_COMBUSTION), dt);
    assert.deepEqual(reactCell(cell, { ...DEFAULT_COMBUSTION, sootFormation: 9 }, dt, deficit), historic);
  }
  // Astra's case: burnRate 80, upstream deficit 0.9 → the burn never exceeds the parcel's air.
  {
    const out = reactCell({ fuel: 2, heat: 2, soot: 0, reaction: 0 }, { ...o2, burnRate: 80 }, dt, 0.9);
    const burned = out.reaction * dt;
    assert.ok(burned <= 0.1 / q * (1 + 1e-12), 'burn bounded by the incoming air');
    assert.ok(Math.abs(burned - 0.1 / q) < 1e-12, 'oxygen-limited here');
    assert.equal(deficitAfterStep(0.9, out.reaction, q, dt), 1);
  }
  // Oxygen consumed = demand × fuel burned, with half-float storage of D and R (RGBA16F) near D = 1.
  const halfUlp = (x) => { const e = Math.floor(Math.log2(Math.max(Math.abs(x), 2 ** -14))); return 2 ** (e - 10); };
  for (const transported of [0, 0.3, 0.9, 0.99, 0.999, f16(1 - 2 ** -11), 1]) {
    for (const fuel of [0.01, 0.3, 2, 4]) for (const burnRate of [5, 14, 80]) {
      const D = f16(transported);
      const out = reactCell({ fuel, heat: 1.5, soot: 0, reaction: 0 }, { ...o2, burnRate }, dt, D);
      const burned = out.reaction * dt;
      assert.ok(q * burned <= 1 - D + 1e-12, 'never beyond the parcel air');
      const R = f16(out.reaction);
      const stored = f16(deficitAfterStep(D, R, q, dt));
      assert.ok(stored >= 0 && stored <= 1, 'D stays in [0, 1]');
      const consumed = stored - D;
      // Equal to q·B up to the half-float rounding of R, of the stored D, or the clamp at 1.
      const tolerance = q * dt * halfUlp(out.reaction) + halfUlp(D + q * burned) + 1e-9;
      assert.ok(Math.abs(consumed - Math.min(q * burned, 1 - D)) <= tolerance, `consumed ${consumed} vs q·B ${q * burned} at D ${D}`);
    }
  }
  // D in [0, 1] whatever comes in; soot formed bounded by the fuel; fuel conserved without dissipation.
  const closed = { ...o2, fuelDissipation: 0, sootDissipation: 0, sootOxidation: 0, sootYield: 1 };
  for (const cell of cells) for (const deficit of [-1, 0, 0.4, 0.95, 1, 7, NaN, Infinity]) for (const dt of [1 / 240, 1 / 60, 0.5]) {
    const out = reactCell(cell, closed, dt, deficit);
    const after = deficitAfterStep(clampDeficit(deficit), out.reaction, q, dt);
    assert.ok(after >= 0 && after <= 1 && Number.isFinite(after));
    for (const v of Object.values(out)) assert.ok(Number.isFinite(v) && v >= 0);
    const fuel = Math.max(0, cell.fuel), soot = Math.max(0, cell.soot);
    if (fuel < FUEL_MAX && soot + fuel < SOOT_MAX) {
      const burned = out.reaction * dt;
      // C81b: burned fuel keeps its soot (S1 = S + sootYield * (B + P), with sootYield = 1 here).
      const formed = out.soot - soot - burned;
      assert.ok(formed >= -1e-9 && formed <= fuel - burned + 1e-9, 'rich-zone soot formed ≤ fuel left after burning');
      assert.ok(Math.abs(out.fuel + burned + formed - fuel) < 1e-9, 'fuel = left + burned + formed');
    }
  }
  // C81b: formation = 0 isolates the soot produced by the burned share B alone.
  {
    const noForm = { ...closed, sootFormation: 0 };
    const out = reactCell({ fuel: 1, heat: 2, soot: 0, reaction: 0 }, noForm, dt, 0);
    assert.ok(out.reaction > 0 && Math.abs(out.soot - out.reaction * dt) < 1e-12, 'burned share keeps its soot at sootFormation = 0');
    // Tiny positive q < OXYGEN_Q_EPSILON aligns CPU and GPU via max(q, 1e-6).
    const tiny = reactCell({ fuel: 1, heat: 2, soot: 0, reaction: 0 }, { ...noForm, oxygenDemand: 1e-9 }, dt, 0);
    assert.ok(Number.isFinite(tiny.reaction) && tiny.reaction * dt <= 1 / OXYGEN_Q_EPSILON);
  }
  // Rich-zone soot only where the air is spent: fresh air and no burn form none; spent air does.
  assert.equal(reactCell({ fuel: 1, heat: 0, soot: 0, reaction: 0 }, closed, dt, 0).soot, 0, 'cold fuel forms no soot');
  assert.ok(reactCell({ fuel: 1, heat: 2, soot: 0, reaction: 0 }, closed, dt, 1).soot > 0, 'hot fuel without air forms soot');
  assert.equal(reactCell({ fuel: 1, heat: 2, soot: 0, reaction: 0 }, closed, dt, 1).reaction, 0, 'no air, no burn');
  // Oxidation follows the air left: a sooty parcel clears in fresh air, not in spent air.
  const ox = { ...o2, sootOxidation: 20, sootDissipation: 0, burnRate: 0, sootFormation: 0 };
  const fresh = reactCell({ fuel: 2, heat: 3, soot: 1, reaction: 0 }, ox, dt, 0).soot;
  const spent = reactCell({ fuel: 2, heat: 3, soot: 1, reaction: 0 }, ox, dt, 1).soot;
  assert.ok(fresh < 0.8 && spent === 1, 'oxidation with (1 − D₁), whatever the fuel');
}

// --- C82 closed-boundary mirrors & C81b conservative transport + curl mixing --
{
  const open = { topOpen: 1, sidesOpen: 1 };
  const closed = { topOpen: 0, sidesOpen: 0 };
  const corridor = { topOpen: 0, sidesOpen: 1 };
  // C82 ghost velocity in divergence: floor always mirrors, open faces keep +v, closed faces mirror -v.
  assert.equal(boundaryGhostVelocity(2.5, 1, -1, open), -2.5);
  assert.equal(boundaryGhostVelocity(2.5, 1, 1, open), 2.5);
  assert.equal(boundaryGhostVelocity(2.5, 1, 1, closed), -2.5);
  assert.equal(boundaryGhostVelocity(2.5, 0, 1, open), 2.5);
  assert.equal(boundaryGhostVelocity(2.5, 0, 1, closed), -2.5);
  assert.equal(boundaryGhostVelocity(2.5, 2, -1, corridor), 2.5);
  // C82 projection clamp: non-penetration on floor and closed faces; open faces untouched.
  assert.deepEqual(clampBoundaryVelocity([1, -2, -1], [0, 0, 0], [8, 8, 8], open), [1, 0, -1]);
  assert.deepEqual(clampBoundaryVelocity([-1, 3, -2], [0, 7, 0], [8, 8, 8], closed), [0, 0, 0]);
  assert.deepEqual(clampBoundaryVelocity([2, 3, 4], [7, 7, 7], [8, 8, 8], closed), [0, 0, 0]);
  assert.deepEqual(clampBoundaryVelocity([2, 3, 4], [7, 7, 7], [8, 8, 8], corridor), [2, 0, 4]);
}
{
  // C81b conservative transport + curl-driven subgrid mixing mirrors.
  const dims = [6, 6, 4], [nx, ny, nz] = dims, n = nx * ny * nz, h = 0.05;
  const idx = (x, y, z) => x + nx * (y + ny * z);
  const closed = { topOpen: 0, sidesOpen: 0 };
  const fluid = new Float32Array(n).fill(1);
  const vel = new Float32Array(n * 3);
  const curl = new Float32Array(n);
  for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
    const i = idx(x, y, z);
    const fx = (x + 0.5) / nx, fy = (y + 0.5) / ny;
    vel[i * 3] = 0.4 * Math.sin(Math.PI * fx) * Math.cos(Math.PI * fy);
    vel[i * 3 + 1] = -0.4 * Math.cos(Math.PI * fx) * Math.sin(Math.PI * fy);
    curl[i] = 6 + 4 * fx;
  }
  const caps = conservativeDeficitCaps(4, dt);
  assert.ok(caps.mixShare > 0 && caps.cflCap > 0 && Math.abs(caps.mixShare + caps.cflCap - 1 / 6) < 1e-12);
  // 1. Uniform depleted field in rotation: curl mixing creates zero fresh air (exact at zero velocity, within f32 discrete div with swirl).
  const uniform = new Float32Array(n).fill(1);
  const zeroVel = new Float32Array(n * 3);
  for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
    assert.equal(transportDeficitConservative(uniform, zeroVel, curl, fluid, dims, [x, y, z], dt, h, 4, closed), 1, 'curl mixing never creates air');
    const out = transportDeficitConservative(uniform, vel, curl, fluid, dims, [x, y, z], dt, h, 4, closed);
    assert.ok(Math.abs(out - 1) < 1e-6, `uniform depleted field stayed ~1 under swirl, got ${out}`);
  }
  // A saturated receiver in a converging field used to discard both incoming fluxes.
  for (const centre of [0, 0.95, 1]) {
    const source = [1, centre, 1], velocities = [1, 0, 0, 0, 0, 0, -1, 0, 0];
    const next = source.map((_, x) => transportDeficitConservative(source, velocities, [8, 8, 8],
      [1, 1, 1], [3, 1, 1], [x, 0, 0], dt, 0.01, 4, closed));
    assert.ok(Math.abs(next.reduce((a, b) => a + b) - (2 + centre)) < 1e-12);
    if (centre < 1) assert.ok(next[1] > centre && next[1] <= 1);
    else assert.deepEqual(next, source);
  }
  // 2. Packet pushed against closed walls + curl mixing: exact sum conservation and [0, 1] bounds over 40 steps.
  let packet = new Float32Array(n);
  for (let z = 1; z < 3; z += 1) for (let y = 0; y < 3; y += 1) for (let x = 0; x < 3; x += 1) packet[idx(x, y, z)] = 0.9;
  const initialSum = packet.reduce((s, v) => s + v, 0);
  for (let step = 0; step < 40; step += 1) {
    const next = new Float32Array(n);
    for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
      const v = transportDeficitConservative(packet, vel, curl, fluid, dims, [x, y, z], dt, h, 4, closed);
      assert.ok(v >= 0 && v <= 1 && Number.isFinite(v));
      next[idx(x, y, z)] = v;
    }
    packet = next;
  }
  const finalSum = packet.reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(finalSum - initialSum) < 1e-5, `closed-box conservative sum drifted: ${initialSum} → ${finalSum}`);
  // 3. Thin wall (1 cell at x = 2): zero deficit or air crosses the wall.
  const walledFluid = new Float32Array(n).fill(1);
  const walledDeficit = new Float32Array(n);
  for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) {
    walledFluid[idx(2, y, z)] = 0;
    for (let x = 0; x < 2; x += 1) walledDeficit[idx(x, y, z)] = 0.8;
  }
  const rightCell = transportDeficitConservative(walledDeficit, vel, curl, walledFluid, dims, [3, 2, 1], dt, h, 10, closed);
  assert.equal(rightCell, 0, 'thin solid wall blocks both flux and curl mixing');
  // 4. Rich/fresh interface with k = 0 vs k = 4 at zero velocity.
  const still = new Float32Array(n * 3);
  const half = new Float32Array(n);
  for (let z = 0; z < nz; z += 1) for (let y = 0; y < ny; y += 1) for (let x = 0; x < 3; x += 1) half[idx(x, y, z)] = 1;
  assert.equal(transportDeficitConservative(half, still, curl, fluid, dims, [2, 2, 1], dt, h, 0, closed), 1, 'k = 0: no mixing');
  const mixed = transportDeficitConservative(half, still, curl, fluid, dims, [2, 2, 1], dt, h, 4, closed);
  assert.ok(mixed < 1 && mixed > 0.9, `k = 4 mixes rich/fresh interface (${mixed})`);
}
{
  // Transport mirror: renormalised fluid donors, prolonged closed faces, fresh air at open entries.
  const dims = [4, 4, 1], n = 16, fluid = new Float32Array(n).fill(1), D = new Float32Array(n).fill(0.8);
  // A thin wall (x = 1) whose stored value would be fresh air brings none.
  for (let y = 0; y < 4; y += 1) { fluid[1 + 4 * y] = 0; D[1 + 4 * y] = 0; }
  for (const x of [0.2, 0.3, 0.375, 0.45]) assert.ok(Math.abs(sampleDeficit(D, fluid, dims, [x, 0.5, 0.5], 0) - 0.8) < 1e-6, 'thin wall donates nothing');
  // All donors solid: the starting cell's own value.
  const walled = new Float32Array(n);
  assert.equal(sampleDeficit(D, walled, dims, [0.5, 0.5, 0.5], 5), D[5]);
  // A cell freed by a moving wall or erosion stored 1 (solid): never fresher than its fluid neighbours.
  const freed = new Float32Array(n).fill(0.3); freed[5] = deficitAfterStep(0, 0, 2, 1 / 60, 0);
  assert.equal(freed[5], 1);
  assert.ok(sampleDeficit(freed, new Float32Array(n).fill(1), dims, [0.375, 0.375, 0.5], 5) >= 0.3, 'freed cells create no air');
  // Closed faces prolong the edge; open faces bring fresh air (0), the floor never does.
  const uniform = new Float32Array(n).fill(0.6), all = new Float32Array(n).fill(1);
  assert.equal(transportDeficit(uniform, all, dims, [-0.4, 0.5, 0.5], 4, { topOpen: 0, sidesOpen: 0 }), Math.fround(0.6));
  assert.equal(transportDeficit(uniform, all, dims, [-0.4, 0.5, 0.5], 4, { topOpen: 0, sidesOpen: 1 }), 0);
  assert.equal(transportDeficit(uniform, all, dims, [0.5, 1.4, 0.5], 13, { topOpen: 1, sidesOpen: 0 }), 0);
  assert.equal(transportDeficit(uniform, all, dims, [0.5, -0.4, 0.5], 1, { topOpen: 1, sidesOpen: 1 }), Math.fround(0.6));
  assert.equal(enteredFromOutside([0.5, -3, 0.5], dims, { topOpen: 1, sidesOpen: 1 }), 0, 'the floor is never open');
}
{
  // A fed burner in a closed box smothers; the Couloir (both ends open, closed top) stays ventilated.
  // 32 × 32 cells, D transported (RGBA16F) by a fixed field, fuel and heat fed in place.
  const f16 = Math.f16round;
  const run = (kind) => {
    const dims = [32, 32, 1], [nx, ny] = dims, n = nx * ny;
    const params = { ...DEFAULT_COMBUSTION, oxygenDemand: 1.5, sootFormation: 4 };
    const flags = kind === 'closed' ? { topOpen: 0, sidesOpen: 0 } : { topOpen: 0, sidesOpen: 1 };
    // Closed: a vortex whose streamlines never leave the box. Couloir: a draught through both ends.
    const velocity = (x, y) => (kind === 'closed'
      ? [0.3 * Math.PI * Math.sin(Math.PI * x) * Math.cos(Math.PI * y), -0.3 * Math.PI * Math.cos(Math.PI * x) * Math.sin(Math.PI * y)]
      : [0.3, 0]);
    let deficit = new Float32Array(n);
    const fluid = new Float32Array(n).fill(1), fuel = new Float32Array(n), heat = new Float32Array(n), soot = new Float32Array(n);
    const burned = [];
    for (let step = 0; step < 60 * 30; step += 1) {
      const next = new Float32Array(n);
      let total = 0;
      for (let y = 0; y < ny; y += 1) for (let x = 0; x < nx; x += 1) {
        const i = x + nx * y, uvw = [(x + 0.5) / nx, (y + 0.5) / ny, 0.5];
        const v = velocity(uvw[0], uvw[1]);
        const transported = f16(transportDeficit(deficit, fluid, dims, [uvw[0] - v[0] * dt, uvw[1] - v[1] * dt, 0.5], i, flags));
        const cell = { fuel: fuel[i], heat: heat[i], soot: soot[i], reaction: 0 };
        if (x >= 14 && x < 18 && y < 3) { cell.fuel += 3 * dt; cell.heat = Math.max(cell.heat, 1.2); }
        const out = reactCell(cell, params, dt, transported);
        fuel[i] = f16(out.fuel); heat[i] = f16(out.heat); soot[i] = f16(out.soot);
        const reaction = f16(out.reaction);
        total += reaction * dt;
        next[i] = f16(deficitAfterStep(transported, reaction, params.oxygenDemand, dt));
        assert.ok(next[i] >= 0 && next[i] <= 1);
      }
      deficit = next;
      burned.push(total);
    }
    const seconds = (a, b) => burned.slice(a * 60, b * 60).reduce((sum, v) => sum + v, 0);
    return { first: seconds(0, 2), last: seconds(28, 30), mean: deficit.reduce((sum, v) => sum + v, 0) / n };
  };
  const box = run('closed'), corridor = run('open');
  assert.ok(box.last < 0.15 * box.first, `closed box smothers (${box.first.toFixed(2)} → ${box.last.toFixed(2)})`);
  assert.ok(box.mean > 0.9, 'the closed box air is spent');
  assert.ok(corridor.last > 0.85 * corridor.first, `the Couloir stays ventilated (${corridor.first.toFixed(2)} → ${corridor.last.toFixed(2)})`);
  assert.ok(corridor.mean < 0.2);
}

// C125 — the fire's light does not cross a thin wall. Mirror of the kernel core/decor-visibility
// (decorVisibility): every emission block the segment crosses is read, so no opaque block is
// stepped over, whatever the direction.
{
  const block = 4, dims = [8, 8, 4], fine = dims.map((v) => v * block);
  /** Mean solid cover per block of a fine-grid wall; `inWall(x, y, z)` on fine cells. */
  const coverOf = (inWall) => {
    const cover = new Float64Array(dims[0] * dims[1] * dims[2]);
    for (let z = 0; z < fine[2]; z += 1) for (let y = 0; y < fine[1]; y += 1) for (let x = 0; x < fine[0]; x += 1) {
      if (inWall(x, y, z)) cover[(Math.floor(z / block) * dims[1] + Math.floor(y / block)) * dims[0] + Math.floor(x / block)] += 1 / block ** 3;
    }
    return (x, y, z) => cover[(z * dims[1] + y) * dims[0] + x];
  };
  // Review of 1 December 2026: a diagonal wall one voxel thick (x = y), blocks of 4 cells. The
  // segment passed between two samples of the first kernel and the light was seen in full.
  const diagonal = (offset, thickness) => coverOf((x, y) => x - y - offset >= 0 && x - y - offset < thickness);
  assert.equal(decorVisibility(diagonal(0, 1), [3.5, 1.5, 2.5], [1.5, 5.5, 2.5], dims, block), 0, 'thin diagonal wall of the review');
  assert.equal(decorVisibility(diagonal(0, 1), [1.5, 5.5, 2.5], [3.5, 1.5, 2.5], dims, block), 0);
  // An axis-aligned wall one fine cell thick, anywhere inside a block, on each axis: never crossed.
  for (let axis = 0; axis < 2; axis += 1) for (let plane = 13; plane <= 18; plane += 1) {
    const solid = coverOf((x, y) => (axis === 0 ? x : y) === plane);
    const wallBlock = Math.floor(plane / block);
    for (let a = 0; a < wallBlock; a += 1) for (let b = wallBlock + 1; b < 8; b += 1) for (let u = 0; u < 8; u += 3) for (let v = 0; v < 8; v += 2) {
      const from = axis === 0 ? [a + 0.5, u + 0.5, 0.5] : [u + 0.5, a + 0.5, 0.5];
      const to = axis === 0 ? [b + 0.3, v + 0.7, 3.2] : [v + 0.7, b + 0.3, 3.2];
      assert.equal(decorVisibility(solid, from, to, dims, block), 0, `plane ${axis}=${plane}: ${from} → ${to}`);
      assert.equal(decorVisibility(solid, to.map((value) => Math.floor(value) + 0.5), from, dims, block), 0);
    }
  }
  // Walls at 45°, at every offset of the wall in the blocks, receiver and light at least one
  // block away from it on either side. Two voxels along an axis (1.4 across): never crossed.
  // One voxel: where the wall splits its cover between two blocks, a quarter gets through at most.
  const worst = (thickness) => {
    let seen = 0, pairs = 0;
    for (let offset = -3; offset <= 3; offset += 1) {
      const solid = diagonal(offset, thickness);
      for (let ay = 0; ay < 8; ay += 1) for (let ax = 0; ax < 8; ax += 1) for (let by = 0; by < 8; by += 1) for (let bx = 0; bx < 8; bx += 1) {
        const sideA = (ax + 0.5) * block - (ay + 0.5) * block - offset, sideB = (bx + 0.5) * block - (by + 0.5) * block - offset;
        if (!(sideA > thickness + 5 && sideB < -6) && !(sideB > thickness + 5 && sideA < -6)) continue;
        for (const [ox, oy] of [[0.5, 0.5], [0.1, 0.9], [0.9, 0.1], [0.3, 0.6]]) {
          seen = Math.max(seen, decorVisibility(solid, [ax + 0.5, ay + 0.5, 1.5], [bx + ox, by + oy, 1.5 + (ox - 0.5)], dims, block));
          pairs += 1;
        }
      }
    }
    assert.ok(pairs > 10000);
    return seen;
  };
  assert.equal(worst(2), 0, 'a 45° wall two voxels thick along an axis is never crossed');
  assert.equal(worst(3), 0);
  assert.ok(worst(1) <= 0.25 + 1e-12, 'a 45° wall one voxel thick lets a quarter through at most');
  // Open space, the light's own block, the receiver's own block: as before.
  assert.equal(decorVisibility(() => 0, [0.5, 0.5, 0.5], [7.2, 6.9, 3.1], dims, block), 1);
  assert.equal(decorVisibility((x, y, z) => (x === 6 && y === 3 && z === 2 ? 1 : 0), [2.5, 3.5, 2.5], [6.5, 3.5, 2.5], dims, block), 1);
  assert.equal(decorVisibility((x, y, z) => (x === 2 && y === 3 && z === 2 ? 1 : 0), [2.5, 3.5, 2.5], [6.5, 3.5, 2.5], dims, block), 0);
  // A light outside the grid is clamped to it; the walk ends, whatever the direction.
  assert.equal(decorVisibility(() => 0, [0.5, 0.5, 0.5], [-3, 40, 20], dims, block), 1);
}

// C126: the heat haze reads the simulated heat, cell by cell. Its mirror on a heat grid cooled by
// the combustion mirror: the deviation is where the warm air is, follows it, and dies with it.
{
  const dims = [32, 64, 32], cellSize = 1 / 32;
  // A plume on a grid: a hot core over the hearth, widening and cooling with height.
  const plume = (lean) => {
    const grid = new Float32Array(dims[0] * dims[1] * dims[2]);
    for (let z = 0; z < dims[2]; z += 1) for (let y = 0; y < dims[1]; y += 1) for (let x = 0; x < dims[0]; x += 1) {
      const height = (y + 0.5) / dims[1], width = 2.5 + 4 * height;
      const dx = x + 0.5 - dims[0] / 2 - lean * (y + 0.5), dz = z + 0.5 - dims[2] / 2;
      grid[(z * dims[1] + y) * dims[0] + x] = 1.6 * (1 - 0.7 * height) * Math.exp(-(dx * dx + dz * dz) / (2 * width * width));
    }
    return grid;
  };
  const sampler = (grid) => hazeGridSampler((x, y, z) => grid[(z * dims[1] + y) * dims[0] + x], dims);
  const ray = (x, y) => ({ origin: [x, y, 4], direction: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1],
    boxMin: [-0.5, 0, -0.5], boxSize: [1, 2, 1], cellSize, sceneT: 100 });
  const row = (grid, y) => Array.from({ length: 39 }, (_, i) => hazeMarch(sampler(grid), ray(-0.475 + i * 0.025, y)));
  const strength = (samples) => samples.reduce((sum, s) => sum + Math.hypot(...s.deviation), 0);
  const centre = (samples) => samples.reduce((sum, s, i) => sum + Math.hypot(...s.deviation) * (-0.475 + i * 0.025), 0) / strength(samples);
  const calm = plume(0);
  // The grid sampler reads cell centres exactly and stays inside the faces.
  assert.equal(sampler(calm)([0.5 / 32 + 15 / 32, 0.5 / 64 + 20 / 64, 0.5 / 32 + 15 / 32]), calm[(15 * 64 + 20) * 32 + 15]);
  assert.equal(sampler(calm)([-1, 2, 0.5]), sampler(calm)([0, 1, 0.5]));
  // Finite everywhere, antisymmetric about the plume axis, quiet in the cold air at the sides.
  const low = row(calm, 0.6);
  for (const s of low) assert.ok(Number.isFinite(s.deviation[0]) && Number.isFinite(s.deviation[1]) && Number.isFinite(s.depthMoment) && s.weight >= 0);
  for (let i = 0; i < 19; i += 1) assert.ok(Math.abs(low[i].deviation[0] + low[38 - i].deviation[0]) < 1e-6);
  assert.ok(low[10].deviation[0] > 0.3 && Math.abs(low[0].deviation[0]) < 0.05 * low[10].deviation[0]);
  assert.ok(Math.abs(centre(low)) < 1e-6);
  // The mean depth of the haze is the plume's: the middle of the box, 4 m from the eye.
  assert.ok(Math.abs(low[10].depthMoment / low[10].weight - 4) < 0.02);
  // A plume laid over by the wind takes the deviation with it: its axis, where the deviation changes
  // sign, moves by 0.1 cell per cell of height (0.12 m at y = 1.2 m; rays every 2.5 cm).
  const axis = (samples) => -0.475 + 0.025 * samples.findIndex((s, i) => i > 0 && s.deviation[0] < 0 && samples[i - 1].deviation[0] > 0);
  assert.ok(Math.abs(axis(row(calm, 1.2)) - 0.0125) <= 0.0125 + 1e-9);
  assert.ok(Math.abs(axis(row(plume(0.1), 1.2)) - 0.12) <= 0.025);
  assert.ok(centre(row(plume(0.1), 1.2)) > 0.05);
  // Cooling (combustion mirror, no source): the deviation falls with the heat that is left, to nothing.
  let grid = calm, previous = strength(row(grid, 0.6));
  for (let pass = 0; pass < 3; pass += 1) {
    grid = grid.map((heat) => { let h = heat; for (let step = 0; step < 30; step += 1) h = radiativeCool(h, DEFAULT_COMBUSTION.radiativeCooling, 1 / 60) * Math.exp(-DEFAULT_COMBUSTION.linearCooling / 60); return h; });
    const now = strength(row(grid, 0.6));
    assert.ok(now < previous * 0.9, `cooling pass ${pass}: ${previous} → ${now}`);
    previous = now;
  }
  assert.equal(strength(row(new Float32Array(grid.length), 0.6)), 0);
  // The warm air above the flame still bends light when it no longer glows: half the contrast is reached at +293 K.
  assert.ok(hazeIndex(0.293) === 0.5 && DEFAULT_RENDER.heatFloor > 0.293 && HAZE_STEPS >= 16);
}

console.log('core-sim: OK');

// C176.3: local bellows stoking on solidFuel.ts (neutral default, hot recovery, cold/wet/spent/interior zero).
{
  const neutral = { ...DEFAULT_SOLID_FUEL };
  const stoked = { ...DEFAULT_SOLID_FUEL, bellowsBoost: 1.4, bellowsMinTheta: 0.28, bellowsPyrolysisGain: 0.8 };
  const bellows = { center: [0, 0.1, 0], radius: 0.2, softness: 0.1, intensity: 1 };
  // Default bellowsBoost=0 is bit-identical.
  assert.equal(bellowsStoke([0, 0.1, 0], 1, 0.5, 2, 0, bellows, neutral), 0);
  assert.equal(heatWood(0.5, 0, 0, 1, neutral, 1 / 60, 0.014, 0, 1, 0), heatWood(0.5, 0, 0, 1, neutral, 1 / 60, 0.014, 0, 1));
  assert.deepEqual(pyrolyseWood(0.5, 0.6, 0.5, 2, neutral, 1 / 60, 0, 0), pyrolyseWood(0.5, 0.6, 0.5, 2, neutral, 1 / 60, 0));
  // Zero stoke on cold (0, 0.20), depleted (0), wet (1), interior (0 faces), and out of radius.
  assert.equal(bellowsStoke([0, 0.1, 0], 1, 0, 2, 0, bellows, stoked), 0);
  assert.equal(bellowsStoke([0, 0.1, 0], 1, 0.20, 2, 0, bellows, stoked), 0);
  assert.equal(bellowsStoke([0, 0.1, 0], 0, 0.5, 2, 0, bellows, stoked), 0);
  assert.equal(bellowsStoke([0, 0.1, 0], 1, 0.5, 2, 1, bellows, stoked), 0);
  assert.equal(bellowsStoke([0, 0.1, 0], 1, 0.5, 0, 0, bellows, stoked), 0);
  assert.equal(bellowsStoke([1, 0.1, 0], 1, 0.5, 2, 0, bellows, stoked), 0);
  // Half effect at wet=0.5.
  const sDry = bellowsStoke([0, 0.1, 0], 1, 0.5, 2, 0, bellows, stoked);
  const sHalf = bellowsStoke([0, 0.1, 0], 1, 0.5, 2, 0.5, bellows, stoked);
  assert.ok(sDry > 0.9 && Math.abs(sHalf - sDry * 0.5) < 1e-12);
  // Hot ember recovers during bellows and decays after release; wood never increases.
  const baseTheta = 0.45;
  let theta = baseTheta, wood = 0.6;
  for (let i = 0; i < 60; i += 1) {
    const stoke = bellowsStoke([0, 0.1, 0], wood, theta, 2, 0, bellows, stoked);
    theta = heatWood(theta, 0, 0, 1, stoked, 1 / 60, 0.014, 0, 1, stoke);
    const cell = pyrolyseWood(wood, theta, 1, 2, stoked, 1 / 60, 0, stoke);
    assert.ok(cell.wood <= wood);
    wood = cell.wood;
  }
  assert.ok(theta > baseTheta + 0.15, `regain attendu : ${baseTheta} → ${theta}`);
  const peakTheta = theta;
  for (let i = 0; i < 120; i += 1) theta = heatWood(theta, 0, 0, 1, stoked, 1 / 60, 0.014, 0, 1, 0);
  assert.ok(theta < peakTheta, `déclin attendu après relâchement : ${peakTheta} → ${theta}`);
  // stepWoodCpu honours bellows argument identically to per-cell formulas.
  const dims = [5, 5, 5], h = 0.02, solid = new Uint8Array(125);
  solid[2 + 5 * (2 + 5 * 2)] = 1;
  const box = woodBoxOf(dims, solid.map((v) => v * 255));
  assert.ok(box);
  const mk = () => ({ dims, h, solid, heat: new Float32Array(125), fuel: new Float32Array(125), box, wood: resetWood(box, stoked) });
  const a = mk(), b = mk();
  const centerIdx = ((2 - box.offset[0]) + box.dims[0] * ((2 - box.offset[1]) + box.dims[1] * (2 - box.offset[2]))) * 4;
  a.wood[centerIdx + 1] = b.wood[centerIdx + 1] = 0.45;
  a.wood[centerIdx + 3] = b.wood[centerIdx + 3] = 1;
  const origin = [-(dims[0] * h) / 2, 0, -(dims[2] * h) / 2];
  const cellPos = [origin[0] + 2.5 * h, origin[1] + 2.5 * h, origin[2] + 2.5 * h];
  stepWoodCpu(a, stoked, 1 / 60, undefined, undefined, undefined, null, origin);
  stepWoodCpu(b, stoked, 1 / 60, undefined, undefined, undefined, { center: cellPos, radius: 0.1, softness: 0.05, intensity: 1 }, origin);
  assert.ok(b.wood[centerIdx + 1] > a.wood[centerIdx + 1] && b.wood[centerIdx + 2] > a.wood[centerIdx + 2]);
  console.log('core-sim (C176.3 bellows): OK');
}

// C248: wind stokes wood and coals (windFeed.ts); calm air sends the historical values.
{
  const still = [0, 0, 0], storm = [4, 0, 0];
  assert.equal(DEFAULT_FLOW.windFeed, 0);
  assert.equal(windFeedTarget(still), 0); assert.equal(stepWindFeed(0, still, 1 / 60), 0); assert.equal(windFeedTarget([NaN, 0, 0]), 0);
  let past = 0; for (let w = 0.1; w < 40; w += 0.1) { const t = windFeedTarget([0, 0, -w]); assert.ok(t > past && t < 1); past = t; }
  const run = (level, wind, seconds) => { for (let i = 0; i < seconds * 60; i += 1) level = stepWindFeed(level, wind, 1 / 60); return level; };
  const full = run(0, storm, 3);
  assert.ok(Math.abs(full - windFeedTarget(storm)) < 1e-3, 'les braises rejoignent le vent');
  assert.ok(run(full, still, 0.5) > 0.6 * full, 'encore vives une demi-seconde après la rafale'); assert.equal(run(full, still, 20), 0, 'puis tout à fait calmes');
  assert.equal(windFeedGain(0, 1.2), 1); assert.equal(windFeedGain(0.5, 0), 1);
  const grid = createGridSpec('S', 1.8, [1, 2, 1]), solver = new FlameSolver({ renderer: { compute() {} }, grid });
  const lying = createBrush('bois', { kind: 'fuel', shape: 'sphere', fuelRate: 6, speed: 0 }), thrown = createBrush('jet', { kind: 'fuel', shape: 'sphere', fuelRate: 6, speed: 2 });
  solver.setBrushes([lying, thrown]);
  const rate = (slot) => solver.brushSlots[slot].v[4].value.x, steps = (n) => { for (let i = 0; i < n; i += 1) solver.step(1 / 60); };
  solver.setFlow({ wind: storm }); steps(60); assert.deepEqual([rate(0), solver.windFeed], [6, 1], 'éteint par défaut');
  solver.setFlow({ windFeed: 1.2, wind: still }); steps(5); assert.deepEqual([rate(0), solver.windFeed], [6, 1], 'air calme : rien ne change');
  solver.setFlow({ wind: storm }); steps(180);
  assert.ok(Math.abs(rate(0) - 6 * solver.windFeed) < 1e-9 && solver.windFeed > 1.6 && solver.windFeed < 1.8); assert.equal(rate(1), 6, 'un jet lancé garde son débit');
  solver.reset(); assert.equal(solver.windFeed, 1); solver.setFlow({ wind: still }); steps(1); assert.equal(rate(0), 6); solver.dispose();
  for (const preset of PRESETS) assert.equal(preset.flow.windFeed ?? 0, ['bois', 'brasier', 'cabane'].includes(preset.id) ? 1.2 : 0, preset.id);
}

// C249: the air, the fuel and the mixing by the wind (fireLaws.ts), against the published figures.
{
  const near = (value, expected, slack, what) => assert.ok(Math.abs(value - expected) <= slack, `${what} : ${value} pour ${expected}`);
  const air = (oxygen, pressure = 1, oxygenLimit = OXYGEN_LIMIT) => airEffect({ oxygen, pressure, oxygenLimit });
  assert.equal(air(AIR_OXYGEN), ORDINARY_AIR); assert.deepEqual({ ...ORDINARY_AIR }, { gas: 1, heat: 1, speed: 1, soot: 1 });
  // Peatross & Beyler, fig. 4: 0.3 at 14 %, 1 at 21 %; out at the limit of the fuel; held beyond the measured line.
  near(oxygenRate(14, OXYGEN_LIMIT), 0.3, 1e-9, 'débit à 14 %'); near(oxygenRate(21, OXYGEN_LIMIT), 1, 1e-9, 'débit à 21 %');
  assert.equal(oxygenRate(11, OXYGEN_LIMIT), 0); assert.equal(oxygenRate(14, WOOD_OXYGEN_LIMIT), 0); assert.equal(oxygenRate(5, 5), 0); assert.equal(oxygenRate(100, OXYGEN_LIMIT), 2);
  let last = 0; for (let o = 5; o <= 100; o += 0.25) { const r = oxygenRate(o, OXYGEN_LIMIT); assert.ok(r >= last && Number.isFinite(r)); last = r; }
  for (const [oxygen, rise] of FLAME_RISE) near(flameRise(oxygen), rise, 1e-12, `flamme à ${oxygen} %`);
  assert.equal(flameRise(5), FLAME_RISE[0][1]); assert.equal(flameRise(200), FLAME_RISE.at(-1)[1]);
  // Wieser: burning rate as p^1.3.
  near(air(21, 0.608).gas, 0.608 ** 1.3, 1e-9, 'débit à 4 000 m'); assert.ok(air(21, 0.608).soot < 0.6 && air(21, 0.608).heat === 1);
  // Heskestad: 1 MW on a bed of 1 m gives 2.7 m; thinner or poorer air lengthens the flame of a same heat.
  near(flameHeight(1000, 1), 2.7, 0.03, 'hauteur'); assert.ok(flameHeight(1000, 1, 16) > flameHeight(1000, 1) && flameHeight(1000, 1, 21, 0.6) > flameHeight(1000, 1) && flameHeight(1000, 1, 30) < flameHeight(1000, 1));
  assert.equal(windTilt(0, 0.05, 1), 0); assert.ok(windTilt(1, 0.05, 1) < windTilt(2, 0.05, 1) && windTilt(40, 0.05, 1) < 90);
  assert.deepEqual(windMixing(0, 1.35), { rate: 1, cooling: 1, turbulence: 1, vorticity: 1 }); assert.deepEqual(windMixing(0.5, 0), windMixing(0, 1));
  // In proportion of the wind: level = w / (w + 3).
  near(windMixing(4 / 7, 1).rate - 1, 2 * (windMixing(2 / 5, 1).rate - 1), 1e-9, 'mélange proportionnel au vent'); assert.ok(Number.isFinite(windMixing(1, 10).rate));

  const solver = new FlameSolver({ renderer: { compute() {} }, grid: createGridSpec('S', 1.8, [1, 2, 1]) });
  solver.setBrushes([createBrush('lit', { kind: 'fuel', shape: 'sphere', fuelRate: 6, speed: 0 }), createBrush('jet', { kind: 'fuel', shape: 'sphere', fuelRate: 6, speed: 2 })]);
  const { combustionUniforms: k, flowUniforms: f, combustion } = solver;
  const sent = () => [k.burnRate, k.heatRelease, k.linearCooling, k.radiativeCooling, k.sootYield, k.sootOxidation, k.sootDissipation, f.turbulence, f.vorticity].map((u) => u.value).concat(solver.brushSlots.slice(0, 2).map((slot) => slot.v[4].value.x));
  const steps = (n) => { for (let i = 0; i < n; i += 1) solver.step(1 / 60); return sent(); };
  const ordinary = steps(1);
  assert.equal(ordinary[0], combustion.burnRate); assert.deepEqual(ordinary.slice(-2), [6, 6]); assert.equal(solver.gasGiven, 1);
  solver.setFlow({ oxygen: 16 }); const poor = steps(3);
  near(poor.at(-1), 3, 1e-9, 'un jet suit l’air'); near(poor.at(-2), 3, 1e-9, 'un lit suit l’air'); assert.ok(poor[1] < ordinary[1] && poor[0] < ordinary[0]);
  assert.deepEqual(steps(1), poor, 'les facteurs ne s’accumulent pas');
  solver.setFlow({ oxygen: 11 }); assert.deepEqual(steps(1).slice(-2), [0, 0], 'éteint'); assert.equal(solver.gasGiven, 0);
  solver.setFlow({ oxygen: 21, gasFlow: 0.5, gasSoot: 0 }); const clean = steps(1); assert.deepEqual([clean[4], ...clean.slice(-2)], [0, 3, 3]);
  solver.setFlow({ gasFlow: 1, gasSoot: 1 }); assert.deepEqual(steps(1), ordinary, 'retour exact à l’air ordinaire');
  solver.setFlow({ wind: [4, 0, 0] }); assert.deepEqual(steps(60), ordinary, 'mélange éteint par défaut');
  solver.setFlow({ windMix: 1.35 }); const blown = steps(180); assert.ok(blown[0] > 2 * ordinary[0] && blown[2] < 2 * ordinary[2] && blown[7] > ordinary[7]); assert.deepEqual(blown.slice(-2), [6, 6]);
  solver.dispose();
  const wood = ['bois', 'cabane'];
  for (const preset of PRESETS) {
    assert.equal(preset.flow.windMix ?? 0, preset.id === 'brasier' ? 1.35 : 0, preset.id);
    assert.equal(preset.flow.oxygenLimit ?? OXYGEN_LIMIT, wood.includes(preset.id) ? WOOD_OXYGEN_LIMIT : OXYGEN_LIMIT, preset.id);
    for (const key of ['oxygen', 'pressure', 'gasFlow', 'gasSoot']) assert.equal(preset.flow[key], undefined, `${preset.id} brûle dans l’air ordinaire`);
  }
}

// C221: free-flowing flame plumes (plumeFreedom.ts) — neutral defaults, bounds, masks and frozen contract.
{
  assert.equal(DEFAULT_FLOW.plumeEddy, 0);
  assert.equal(DEFAULT_FLOW.plumePulse, 0);
  assert.equal(plumeFreedomActive(DEFAULT_FLOW), false);
  assert.equal(plumeFreedomActive({ plumeEddy: 0.5 }), true);
  assert.equal(plumeFreedomActive({ plumePulse: 0.3 }), true);
  assert.deepEqual(Object.keys(frozenFlowParams(DEFAULT_FLOW)).filter((k) => TSL_ONLY_FLOW_KEYS.includes(k)), []);
  assert.deepEqual(Object.keys(DEFAULT_FLOW).filter((k) => !(k in frozenFlowParams(DEFAULT_FLOW))).sort(), [...TSL_ONLY_FLOW_KEYS].sort());
  // Neutral at plumeEddy = 0 / plumePulse = 0.
  assert.deepEqual(plumeEddyAcceleration([1, 1, 1], [-1, 1, -1], 1.5, 0.4, 0.8, 3.2, 12, 0, 1), [0, 0, 0]);
  assert.equal(plumeFuelMod(1.2, 0.8, 0), 1);
  assert.equal(plumeBuoyancyMod(1.2, 0), 1);
  // Breathing wave is bounded in [-1, 1] with mean close to 0 over a long window.
  let sum = 0;
  const samples = 2000;
  for (let i = 0; i < samples; i += 1) {
    const t = i * 0.05;
    const w = plumeBreathWave(t);
    assert.ok(Number.isFinite(w) && w >= -1 && w <= 1, `wave ${w}`);
    sum += w;
    const f = plumeFuelMod(t, (i % 3) - 1, 1);
    assert.ok(f >= PLUME_FUEL_BOUNDS[0] && f <= PLUME_FUEL_BOUNDS[1], `fuel ${f}`);
    assert.ok(plumeBuoyancyMod(t, 1) >= 0.5);
  }
  assert.ok(Math.abs(sum / samples) < 0.05, `wave mean ${sum / samples}`);
  // Mask grows with height and turns on in smoke as well as hot flame.
  assert.equal(plumeEddyMask(0, 0, 0.5), 0);
  assert.ok(plumeEddyMask(1, 0, 0.8) > plumeEddyMask(1, 0, 0.02));
  assert.ok(plumeEddyMask(0, 0.3, 0.8) > 0.5);
  const acc = plumeEddyAcceleration([0.5, 0.1, -0.5], [0.4, -0.3, 0.2], 1, 0.2, 0.8, 2.0, 12, 1, 0.7);
  assert.ok(acc.every(Number.isFinite) && Math.hypot(...acc) > 1);
  console.log('core-sim (C221 plumeFreedom): OK');
}

// Shared C140 inputs come from the production TS mirrors and are replayed by Rust and WGSL.
await import('./refonte/c140-vectors.mjs');
