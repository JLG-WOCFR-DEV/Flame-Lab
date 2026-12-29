// C77 — embers: CPU mirror, GPU object lifecycle (fake renderer) and composition seam.
// Run: node --disable-warning=ExperimentalWarning --experimental-strip-types scripts/test-core-embers.mjs
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';
import {
  DEFAULT_EMBERS, EMBER_COLD_K, EMBER_MAX_SPEED, EMBER_ROW, MAX_EMBERS, birthEmber, birthWindow, brushCandidate, createEmberRandom, deadEmber,
  emberCapacity, emberRadiance, emberSeed, emberTraits, emberTransmittance, outsideDistance, packEmberSources, pcg, resolveEmbers, stepEmber,
  unitFloat, woodCandidate,
} from '../src/core/embers/emberModel.ts';
import { FlameEmbers } from '../src/core/embers/FlameEmbers.ts';
import { FlameVolumeRenderer } from '../src/core/render/FlameVolumeRenderer.ts';
import { FlameSolver } from '../src/core/sim/FlameSolver.ts';
import { createGridSpec } from '../src/core/sim/gridSpec.ts';
import { brushSignedDistance, createBrush } from '../src/core/sim/emitters.ts';
import { PRESETS, getPreset } from '../src/core/presets.ts';

const DT = 1 / 60;
const params = resolveEmbers({ rate: 45 });
const domain = { min: [-0.5, 0, -0.5], size: [1, 2, 1] };
const still = {
  velocity: () => [0, 0, 0], heat: () => 0, reaction: () => 0, solid: () => 0, noise: () => [0, 0, 0],
};
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} ≠ ${b}`);

// Parameters and capacity.
assert.equal(DEFAULT_EMBERS.rate, 0);
for (const patch of [{ rate: -1 }, { rate: NaN }, { rate: 1e6 }, { lifeMin: 3, lifeMax: 1 }, { woodShare: 2 }, { heatMin: 2000 }, { lifeMax: 30 }]) {
  assert.throws(() => resolveEmbers({ rate: 10, ...patch }), RangeError);
}
assert.equal(emberCapacity(resolveEmbers({ rate: 0 })), 0);
assert.throws(() => emberCapacity({ rate: 1000, lifeMax: 10 }), RangeError);
for (const rate of [1, 45, 150, 1000]) {
  const p = resolveEmbers({ rate }), capacity = emberCapacity(p);
  assert.ok(capacity <= MAX_EMBERS && capacity % EMBER_ROW === 0);
  // Every slot: never reborn before the longest life is over; the rate is exact over time.
  const last = new Map();
  let births = 0;
  for (let step = 0; step < 1800; step += 1) {
    const { start, count } = birthWindow(step, rate, DT, capacity);
    births += count;
    for (let i = 0; i < count; i += 1) {
      const slot = (start + i) % capacity;
      if (last.has(slot)) assert.ok((step - last.get(slot)) * DT > p.lifeMax, 'a living ember is never replaced');
      last.set(slot, step);
    }
  }
  assert.equal(births, rate * 30);
  // C248: stoked by the wind, more of them; fractional steps lose none.
  let ahead = 0, more = 0;
  for (let step = 0; step < 1800; step += 1) { more += birthWindow(ahead, rate, DT, capacity, 1.7).count; ahead += 1.7; }
  assert.ok(Math.abs(more - 1.7 * births) <= 1, `${more} étincelles`);
  // C249: starved by a poor air, fewer; none once the fire is out.
  ahead = 0; let fewer = 0;
  for (let step = 0; step < 1800; step += 1) { fewer += birthWindow(ahead, rate, DT, capacity, 0.3).count; ahead += 0.3; }
  assert.ok(Math.abs(fewer - 0.3 * births) <= 1, `${fewer} étincelles`);
  assert.equal(birthWindow(ahead, rate, DT, capacity, 0).count, 0);
}

// Hash: the same integers as a BigInt reference; draws in [0, 1).
for (const value of [0, 1, 2, 12345, 0x7fffffff, 0x80000000, 0xffffffff]) {
  const M = 0xffffffffn, state = (BigInt(value) * 747796405n + 2891336453n) & M;
  const word = (((state >> ((state >> 28n) + 4n)) ^ state) * 277803737n) & M;
  assert.equal(pcg(value), Number((word >> 22n) ^ word));
}
assert.ok(unitFloat(0xffffffff) < 1 && unitFloat(0) === 0);
{
  const random = createEmberRandom(emberSeed(3, 7));
  const draws = Array.from({ length: 4096 }, random);
  assert.ok(draws.every((v) => v >= 0 && v < 1));
  near(draws.reduce((s, v) => s + v, 0) / draws.length, 0.5, 0.02);
  assert.notEqual(emberSeed(3, 7), emberSeed(7, 3));
}
for (let slot = 0; slot < 512; slot += 1) {
  const t = emberTraits(slot, params);
  assert.ok(t.life >= params.lifeMin && t.life <= params.lifeMax && t.size > 0 && t.fall > 0);
}

// Brush candidates: within the softness of the surface; shares follow the fuel power.
{
  const brushes = getPreset('bois').brushes;
  const sources = packEmberSources([...brushes, createBrush('eau', { kind: 'quench' }), createBrush('off', { enabled: false })]);
  assert.equal(sources.count, 3, 'fuel brushes only');
  const random = createEmberRandom(1);
  for (let i = 0; i < 2000; i += 1) {
    const p = brushCandidate(sources, [random(), random(), random(), random(), random()]);
    const distance = Math.min(...brushes.map((b) => brushSignedDistance(b, p)));
    assert.ok(distance <= 0.04 + 1e-6, 'near a brush');
  }
  const box = createBrush('nappe', { shape: 'box', a: [0, 0.02, 0], b: [0.45, 0.015, 0.45], radius: 0.02, softness: 0.06 });
  const slab = packEmberSources([box]);
  for (let i = 0; i < 200; i += 1) assert.ok(brushSignedDistance(box, brushCandidate(slab, [random(), random(), random(), random(), random()])) <= 0.07);
  assert.equal(packEmberSources([]).count, 0);
  // Reaction gate, solids, domain: no reaction, no birth.
  const born = (fields) => Array.from({ length: 400 }, (_, i) => birthEmber(i, i, params, sources, null, domain, { ...still, ...fields })).filter((e) => e.age === 0);
  assert.equal(born({}).length, 0);
  assert.equal(born({ reaction: () => 5, solid: () => 1 }).length, 0);
  const some = born({ reaction: () => 5, velocity: () => [0, 2, 0] });
  assert.ok(some.length === 400);
  for (const e of some) assert.ok(e.position.every((v, a) => v > domain.min[a] && v < domain.min[a] + domain.size[a])
    && e.temperature >= params.heatMin && e.temperature <= params.heatMax && e.velocity[1] > 0);
  const half = born({ reaction: () => (params.reactionMin + params.reactionFull) / 2 });
  assert.ok(half.length > 0);
  assert.equal(birthEmber(0, 0, params, packEmberSources([]), null, domain, { ...still, reaction: () => 5 }).age, -1, 'no source');
  // Wood: only next to a cell that burns, in hot gas.
  const wood = { offset: [4, 2, 4], dims: [8, 8, 8], origin: domain.min, h: 1 / 16 };
  const onlyWood = resolveEmbers({ rate: 45, woodShare: 1 });
  const woodBorn = (burning, heat) => Array.from({ length: 300 }, (_, i) => birthEmber(i, i, onlyWood, sources, wood, domain, { ...still, reaction: () => 5, heat: () => heat, wood: burning })).filter((e) => e.age === 0);
  assert.equal(woodBorn(() => 0, 1).length, 0);
  assert.equal(woodBorn(() => 0.01, 0).length, 0);
  assert.ok(woodBorn(() => 0.01, 1).length === 300);
  const lit = woodBorn((cell) => (cell[0] < 4 ? 0.01 : 0), 1);
  assert.ok(lit.length > 200 && lit.every((e) => e.position[0] < domain.min[0] + (4 + 4) / 16 + 1.6 / 16));
  const c = woodCandidate(wood, [0.999999, 0, 0.5, 0.2, 0.4]);
  assert.deepEqual(c.cell, [7, 0, 4]);
  near(Math.hypot(...c.position.map((v, a) => v - (domain.min[a] + (wood.offset[a] + c.cell[a] + 0.5) / 16))), 1.6 / 16, 1e-9);
}

// Integration.
{
  const start = { position: [0, 1, 0], age: 0.1, velocity: [0, 0, 0], temperature: 1600 };
  const run = (fields, steps, from = start, slot = 5, p = params) => { let e = from; for (let i = 0; i < steps; i += 1) e = stepEmber(e, slot, p, domain, { ...still, ...fields }, DT); return e; };
  assert.deepEqual(stepEmber(deadEmber(), 0, params, domain, still, DT), deadEmber());
  const long = resolveEmbers({ rate: 45, lifeMin: 8, lifeMax: 9 });
  const fallen = run({}, 60, { ...start, position: [0, 1.5, 0] }, 5, long);
  near(fallen.velocity[1], -emberTraits(5, long).fall, 2e-3);
  const carried = run({ velocity: () => [0.3, 2, -0.1] }, 24, { ...start, position: [0, 0.3, 0] }, 5, long);
  assert.ok(Math.abs(carried.velocity[0] - 0.3) < 0.03 && carried.velocity[1] > 1.3 && carried.position[1] > 0.6, 'follows the updraft');
  // Cooling: monotone, slower in hot gas, dead under the first colour of the table.
  assert.ok(run({}, 30).temperature < 1600 && run({ heat: () => 2 }, 30).temperature > run({}, 30).temperature);
  let e = start, previous = Infinity, steps = 0;
  while (e.age >= 0 && steps < 1000) { assert.ok(e.temperature < previous); previous = e.temperature; e = stepEmber(e, 5, params, domain, still, DT); steps += 1; }
  assert.deepEqual(e, deadEmber());
  assert.ok(steps * DT <= params.lifeMax + 1);
  assert.equal(run({}, 1, { ...start, temperature: EMBER_COLD_K }).age, -1);
  assert.equal(run({}, 1, { ...start, age: 10 }).age, -1);
  // Solid: stops in front, gone once inside; floor: rests.
  const wall = { solid: (p) => (p[1] > 1.005 ? 1 : 0), velocity: () => [0, 3, 0] };
  const stopped = run(wall, 3, { ...start, velocity: [0, 3, 0] });
  assert.ok(stopped.position[1] <= 1.005 && stopped.age > 0);
  assert.equal(run({ solid: () => 1 }, 1).age, -1);
  const rest = run({}, 5, { ...start, position: [0, 0.001, 0], velocity: [0, -2, 0] });
  assert.equal(rest.position[1], 0);
  // Outside the box the gas loses its grip and the solids do not count; speeds stay bounded and finite.
  near(outsideDistance([0, 2.3, 0], domain), 0.3);
  near(outsideDistance([0.9, 2.3, 0], domain), 0.5);
  assert.equal(outsideDistance([0, -1, 0], domain), 0);
  const out = run({ velocity: () => [0, 4, 0], solid: () => 1 }, 10, { ...start, position: [0, 2.05, 0], velocity: [0, 2, 0] });
  assert.ok(out.age > 0 && out.velocity[1] < 4);
  const wild = run({ velocity: () => [1e6, 1e6, -1e6], noise: () => [1, -1, 1] }, 20, start, 5, long);
  assert.ok([...wild.position, ...wild.velocity].every(Number.isFinite) && Math.hypot(...wild.velocity) <= EMBER_MAX_SPEED + 1e-6);
  assert.ok(Math.abs(run({ noise: () => [0.5, 0, 0] }, 30).position[0]) > 0.01, 'flutter');
}

// Deterministic replay of a whole population.
{
  const sources = packEmberSources(getPreset('bois').brushes), capacity = emberCapacity(params);
  const fields = { ...still, reaction: () => 3, velocity: (p) => [p[2], 1.5, -p[0]], noise: (p) => [Math.sin(p[1] * 9) / 2, 0, Math.cos(p[0] * 7) / 2] };
  const play = () => {
    const state = Array.from({ length: capacity }, deadEmber);
    for (let step = 0; step < 300; step += 1) {
      const { start, count } = birthWindow(step, params.rate, DT, capacity);
      for (let slot = 0; slot < capacity; slot += 1) {
        state[slot] = (slot - start + capacity) % capacity < count ? birthEmber(slot, step, params, sources, null, domain, fields) : stepEmber(state[slot], slot, params, domain, fields, DT);
      }
    }
    return state;
  };
  const a = play();
  assert.deepEqual(a, play());
  const alive = a.filter((e) => e.age >= 0).length;
  assert.ok(alive > 20 && alive < 150, `${alive} alive`);
}

// Radiance and smoke in front: front, middle and back of a slab.
{
  const traits = { life: 2, phase: 0.3 };
  assert.equal(emberRadiance({ age: -1, temperature: 1600 }, traits, params), 0);
  assert.equal(emberRadiance({ age: 0, temperature: 1600 }, traits, params), 0);
  near(emberRadiance({ age: 2, temperature: 1600 }, traits, params), 0, 1e-12);
  assert.equal(emberRadiance({ age: 0.5, temperature: EMBER_COLD_K }, traits, params), 0);
  assert.ok(emberRadiance({ age: 0.5, temperature: 1700 }, traits, params) > emberRadiance({ age: 0.5, temperature: 1200 }, traits, params));
  const soot = (p) => (p[2] > -0.1 && p[2] < 0.1 ? 2 : 0), eye = [0, 1, 3];
  const T = (z) => emberTransmittance(eye, [0, 1, z], domain, soot, 5, 2000);
  near(T(0.4), 1, 1e-12);
  near(T(0.1), 1, 0.01);
  near(T(0), Math.exp(-1), 0.01);
  near(T(-0.1), Math.exp(-2), 0.01);
  near(T(-0.4), Math.exp(-2), 0.01);
  near(T(-3), Math.exp(-2), 0.01);
  near(emberTransmittance(eye, [0, 1, -0.4], domain, soot, 0), 1, 0);
  near(emberTransmittance([0, 1, 0.3], [0, 1, -0.4], domain, soot, 5, 2000), Math.exp(-2), 0.01); // eye in the box
  near(emberTransmittance([0, 5, 3], [0, 5, -3], domain, () => 2, 5), 1, 0); // ray misses the box
  near(emberTransmittance(eye, eye, domain, soot, 5), 1, 0);
  // The drawn step count stays close on a plausible smoke.
  const puff = (p) => 0.5 * Math.exp(-40 * (p[0] ** 2 + (p[1] - 1) ** 2 + p[2] ** 2));
  near(emberTransmittance(eye, [0, 1, -0.45], domain, puff, 8), emberTransmittance(eye, [0, 1, -0.45], domain, puff, 8, 2000), 0.01);
}

// GPU object on a fake renderer: passes, ping-pong, reset, idempotent dispose, repeated recipes.
{
  const build = (id, rate) => {
    const preset = getPreset(id), grid = createGridSpec('S', preset.worldHeight, preset.aspect), encoded = [];
    const renderer = { compute: (batch) => encoded.push((Array.isArray(batch) ? batch : [batch]).map((node) => node.name)) };
    const solver = new FlameSolver({ renderer, grid });
    return { encoded, solver, embers: new FlameEmbers({ renderer, solver, brushes: preset.brushes, params: { rate } }) };
  };
  assert.throws(() => build('bois', 0), RangeError);
  let first = null;
  for (let round = 0; round < 6; round += 1) {
    const { embers, encoded, solver } = build(round % 2 ? 'cabane' : 'bois', 45);
    let released = 0;
    const [a, b] = embers.states;
    for (const texture of [a, b]) texture.addEventListener('dispose', () => { released += 1; });
    assert.equal(embers.stateTexture, a);
    assert.deepEqual(embers.warmupPasses(DT).map((p) => p.name), ['core/embers-reset', 'core/embers-step-ab', 'core/embers-step-ba']);
    embers.step(DT); embers.step(DT); embers.step(DT);
    assert.equal(embers.stateTexture, b);
    assert.deepEqual(encoded, [['core/embers-reset', 'core/embers-step-ab'], ['core/embers-step-ba'], ['core/embers-step-ab']]);
    const windows = [embers.u.birthStart.value, embers.u.birthCount.value, embers.u.step.value];
    embers.reset();
    assert.deepEqual([embers.steps, embers.stateTexture], [0, a]);
    encoded.length = 0;
    embers.step(DT); embers.step(DT); embers.step(DT);
    assert.deepEqual(encoded, [['core/embers-reset', 'core/embers-step-ab'], ['core/embers-step-ba'], ['core/embers-step-ab']]);
    assert.deepEqual([embers.u.birthStart.value, embers.u.birthCount.value, embers.u.step.value], windows, 'same births after reset');
    encoded.length = 0;
    embers.clearNow();
    embers.step(DT);
    assert.deepEqual(encoded, [['core/embers-reset'], ['core/embers-step-ab']]);
    const shape = [embers.capacity, a.image.width, a.image.height, a.image.depth];
    first ??= shape;
    assert.deepEqual(shape, first);
    embers.radiance({ camera: new THREE.PerspectiveCamera(), sceneViewZ: vec3(0).x });
    assert.throws(() => embers.radiance({ camera: new THREE.PerspectiveCamera(), sceneViewZ: vec3(0).x }), /déjà construite/);
    assert.equal(embers.scene.children.length, 1);
    embers.dispose(); embers.dispose();
    assert.equal(released, 2, 'both states released once');
    assert.equal(embers.scene.children.length, 0);
    assert.throws(() => embers.step(DT), /détruites/);
    assert.throws(() => embers.clearNow(), /détruites/);
    solver.dispose();
  }
}

// Seam: absent, the resolved volume feeds the halo itself; present, one node holds the sum.
{
  const grid = createGridSpec('S', 1.8), renderer = { compute() {} };
  const make = (extraRadiance) => {
    const solver = new FlameSolver({ renderer, grid });
    return new FlameVolumeRenderer({ renderer, solver, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), extraRadiance });
  };
  const plain = make(undefined);
  // C210: the film of the fire is the only thing between the volume and the halo.
  plain.filmFire = (volume) => volume;
  assert.equal(plain.hdrBeforeHalo(plain.temporalPass), plain.temporalPass, 'no seam without extra radiance');
  let calls = 0, context = null;
  const extra = vec3(1, 2, 3);
  const lit = make((value) => { calls += 1; context = value; return extra; });
  assert.equal(calls, 1);
  // C77×C79: the seam also lets the radiance size its pass on the exported image.
  assert.deepEqual(Object.keys(context), ['camera', 'sceneViewZ', 'sizeWithExport']);
  lit.filmFire = (volume) => volume;
  assert.notEqual(lit.hdrBeforeHalo(lit.temporalPass), lit.temporalPass);
  plain.dispose(); lit.dispose(); lit.dispose();
}

// Recipe data: embers over wood, and since C212/C221 in the whirl, blast and brasier; the other reference recipes build no pass.
for (const preset of PRESETS) if (!['bois', 'brasier', 'cabane', 'tornade', 'explosion', 'jet'].includes(preset.id)) assert.equal(preset.embers, undefined, `${preset.id} : débit nul`);
for (const preset of PRESETS) if (preset.embers) emberCapacity(resolveEmbers(preset.embers));
assert.ok(getPreset('cabane').embers.rate > 0);

console.log('core-embers: PASS — hash, births, integration, smoke, lifecycle on a fake renderer, composition seam. No GPU qualification.');
