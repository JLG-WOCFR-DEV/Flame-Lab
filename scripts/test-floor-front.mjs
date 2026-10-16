import assert from 'node:assert/strict';
import * as film from '../src/interactions/floorStainModel.ts';
import { advanceFloorStain, FLOOR_STAIN_FRONT_METHOD, FLOOR_STAIN_FRONT_STEP } from '../src/interactions/floorStainFront.ts';
import { volumeInteractionOps } from '../src/volume/engine/volumeInteractionOps.ts';
import { createInteractionStroke } from '../src/interactions/interactionStroke.ts';

const domain = { minX: 0, maxX: 2.48, minZ: 0, maxZ: 2.48 };
const model = film.createFloorStainModel(32);
for (let x = 3; x < 29; x += 1) model.fuel[x + 16 * 32] = 1;
const stockBeforeIgnition = model.fuel.slice();
film.igniteFloorFuel(model, 0.64, 1.28, 0.05, 1, domain);
assert.deepEqual(model.fuel, stockBeforeIgnition, 'heating in Pause does not consume stock before simulated time');
assert.ok(model.heat[8 + 16 * 32] > 0.5, 'the gesture must light its own texel');
assert.equal(model.heat[10 + 16 * 32], 0,
  'connected fuel outside the gesture must stay cold until simulated time advances');
assert.equal(FLOOR_STAIN_FRONT_METHOD, 'simulation-time-four-neighbor-visual-film-front-v1');
const dt = FLOOR_STAIN_FRONT_STEP;
const scratch = model.heatScratch;
advanceFloorStain(model, dt, domain);
assert.ok(model.heat[9 + 16 * 32] > 0, 'the first ring warms on the first simulated step');
assert.equal(model.heat[10 + 16 * 32], 0, 'a newly heated texel cannot relay in the same step');
for (let step = 0; step < 180; step += 1) advanceFloorStain(model, dt, domain);
assert.ok(model.heat[16 + 16 * 32] > 0.55, 'the connected trail advances after removing the igniter');
assert.equal(model.heatScratch, scratch, 'front stepping reuses its only heat workspace');
assert.ok(model.fuel[8 + 16 * 32] < 0.08, 'the initial stock recedes while the front advances');

function trail(size = 64, packing = 'amount') {
  const m = film.createFloorStainModel(size, packing);
  const d = { minX: -2, maxX: 2, minZ: -2, maxZ: 2 };
  for (let z = 0; z < size; z += 1) for (let x = 0; x < size; x += 1) {
    const wx = -2 + x * 4 / (size - 1);
    const wz = -2 + z * 4 / (size - 1);
    if (wx >= -0.8 && wx <= 1.6 && Math.abs(wz) < 0.13) m.fuel[x + z * size] = 1;
  }
  return { m, d, at: (x, z = 0) => Math.round((x + 2) / 4 * (size - 1)) + Math.round((z + 2) / 4 * (size - 1)) * size };
}
function light(f) { film.igniteFloorFuel(f.m, -0.5, 0, 0.12, 1, f.d); }
function run(f, seconds) { for (let i = 0; i < Math.round(seconds / dt); i += 1) advanceFloorStain(f.m, dt, f.d); }
const cold = trail();
run(cold, 3);
assert.equal(cold.m.heat.some((v) => v > 0), false, 'cold stock cannot start itself');
const islands = trail();
for (let z = 0; z < 64; z += 1) for (let x = 31; x <= 33; x += 1) islands.m.fuel[x + z * 64] = 0;
light(islands); run(islands, 3);
assert.equal(islands.m.heat[islands.at(0.9)], 0, 'a gap in fuel isolates the second island');
const wet = trail();
for (let z = 0; z < 64; z += 1) for (let x = 31; x <= 33; x += 1) wet.m.water[x + z * 64] = 1;
light(wet); run(wet, 3);
assert.equal(wet.m.heat[wet.at(0.9)], 0, 'a wet band blocks visual relaying while wet');

const state = trail(); light(state); run(state, 0.5);
const snapshot = film.snapshotFloorStain(state.m);
assert.ok(snapshot);
assert.deepEqual(Object.keys(snapshot).sort(), ['fuel', 'heat', 'method', 'resolution', 'water'], 'the snapshot layout stays v1');
const restored = trail();
assert.ok(film.restoreFloorStain(restored.m, snapshot));
assert.equal(restored.m.frontActive, true);
run(state, 0.8); run(restored, 0.8);
assert.deepEqual(restored.m.heat, state.m.heat, 'same-grid restore resumes the same temporal front');
assert.deepEqual(restored.m.fuel, state.m.fuel);
const beforePause = state.m.heat.slice();
assert.equal(advanceFloorStain(state.m, 0, state.d), false);
assert.equal(advanceFloorStain(state.m, NaN, state.d), false);
assert.equal(advanceFloorStain(state.m, dt, { ...state.d, maxX: Infinity }), false);
assert.deepEqual(state.m.heat, beforePause, 'pause and invalid input do not move the front');
film.resetFloorStain(state.m);
assert.equal(state.m.frontActive, false);
assert.equal(state.m.heatScratch.some((v) => v !== 0), false);

const partitioned = trail(); const grouped = trail(); light(partitioned); light(grouped);
for (let i = 0; i < 120; i += 1) advanceFloorStain(partitioned.m, dt, partitioned.d);
for (let i = 0; i < 60; i += 1) advanceFloorStain(grouped.m, dt * 2, grouped.d);
assert.deepEqual(partitioned.m.heat, grouped.m.heat, 'equal fixed simulated steps give the same front');
assert.deepEqual(partitioned.m.fuel, grouped.m.fuel);

function arrival(size, packing, rotate = false) {
  const f = trail(size, packing);
  if (rotate) {
    const transposed = f.m.fuel.slice();
    for (let z = 0; z < size; z += 1) for (let x = 0; x < size; x += 1) f.m.fuel[x + z * size] = transposed[z + x * size];
    film.igniteFloorFuel(f.m, 0, -0.5, 0.12, 1, f.d);
  } else light(f);
  const target = rotate ? f.at(0, 0.5) : f.at(0.5);
  for (let i = 1; i <= 480; i += 1) {
    advanceFloorStain(f.m, dt, f.d);
    if (f.m.heat[target] >= 0.55) return i * dt;
  }
  assert.fail(`front did not arrive on grid ${size}`);
}
const arrivals = [arrival(128, 'albedo'), arrival(256, 'amount')];
assert.ok(Math.abs(arrivals[0] - arrivals[1]) < 0.16, 'the two profile resolutions retain comparable world-space timing');
assert.equal(arrival(128, 'albedo', true), arrivals[0], 'swapping X/Z preserves timing on a square domain');

function rectangularArrival(vertical) {
  const size = 128;
  const m = film.createFloorStainModel(size);
  const d = { minX: -2, maxX: 2, minZ: -4, maxZ: 4 };
  for (let z = 0; z < size; z += 1) for (let x = 0; x < size; x += 1) {
    const wx = -2 + x * 4 / (size - 1), wz = -4 + z * 8 / (size - 1);
    const along = vertical ? wz : wx, across = vertical ? wx : wz;
    if (along >= -0.8 && along <= 1.6 && Math.abs(across) < 0.13) m.fuel[x + z * size] = 1;
  }
  film.igniteFloorFuel(m, vertical ? 0 : -0.5, vertical ? -0.5 : 0, 0.12, 1, d);
  const target = vertical
    ? Math.round(2 / 4 * (size - 1)) + Math.round(4.5 / 8 * (size - 1)) * size
    : Math.round(2.5 / 4 * (size - 1)) + Math.round(4 / 8 * (size - 1)) * size;
  for (let i = 1; i <= 480; i += 1) {
    advanceFloorStain(m, dt, d);
    if (m.heat[target] >= 0.55) return i * dt;
  }
  assert.fail('front did not cross the rectangular-domain trail');
}
const rectangularArrivals = [rectangularArrival(false), rectangularArrival(true)];
assert.ok(Math.abs(rectangularArrivals[0] - rectangularArrivals[1]) < 0.16,
  'different X/Z texel sizes retain comparable timing over the same world distance');

const clock = trail(); light(clock);
const clockHost = {
  interactionStrokeQueue: [],
  floorStain: clock.m, floorStainTexture: { needsUpdate: false },
  domainMinimum: { x: -2, z: -2 }, domainMaximum: { x: 2, z: 2 },
};
const clockFuel = clock.m.fuel.slice();
volumeInteractionOps.updateInteractionParticles.call(clockHost, 0.05);
assert.deepEqual(clock.m.fuel, clockFuel, 'render/particle time no longer ages film');
volumeInteractionOps.advanceVisualFloorFilm.call(clockHost, dt);
assert.notDeepEqual(clock.m.fuel, clockFuel, 'encoded simulated time advances film');
assert.equal(clockHost.floorStainTexture.needsUpdate, true, 'the initial frame packs dirty film');
clockHost.floorStainTexture.needsUpdate = false;
volumeInteractionOps.advanceVisualFloorFilm.call(clockHost, dt);
assert.equal(clockHost.floorStainTexture.needsUpdate, false, 'substeps leave packing to the render frame');
volumeInteractionOps.updateInteractionParticles.call(clockHost, 0);
assert.equal(clockHost.floorStainTexture.needsUpdate, true);
const held = trail();
const heldHost = {
  ...clockHost, floorStain: held.m, interactiveMaterialsEnabled: true,
  interactionSustainStroke: createInteractionStroke({
    id: 'held-igniter', kind: 'ignition', startedAtSimulationTime: 0,
    radius: 0.12, amountPerSecond: 1, point: [-0.5, 0.8, 0], sustain: true,
  }),
};
assert.ok(heldHost.interactionSustainStroke);
for (let i = 0; i < 240; i += 1) volumeInteractionOps.advanceVisualFloorFilm.call(heldHost, dt);
assert.ok(held.m.heat[held.at(-0.5)] > 0.55, 'a held stationary igniter heats film without new pointer moves');
heldHost.interactionSustainStroke = null;
for (let i = 0; i < 240; i += 1) volumeInteractionOps.advanceVisualFloorFilm.call(heldHost, dt);
assert.ok(held.m.heat[held.at(0.5)] > 0, 'after releasing the stationary igniter the connected front continues');
for (const f of [model, restored.m, wet.m, islands.m]) {
  assert.ok(f.heat.every((v) => Number.isFinite(v) && v >= 0 && v <= 1));
  assert.ok(f.fuel.every((v) => Number.isFinite(v) && v >= 0 && v <= 1));
}
console.log(JSON.stringify({ method: FLOOR_STAIN_FRONT_METHOD, result: 'PASS', arrivalSeconds128256: arrivals, rectangularArrivalSecondsXZ: rectangularArrivals, stepSeconds: dt, claim: 'CPU visual film only; not a GPU or physical validation' }));
