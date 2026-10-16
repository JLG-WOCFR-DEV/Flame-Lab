#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  FLOOR_FILM_BURN_ALBEDO,
  FLOOR_FILM_BURN_METHOD,
  FLOOR_STAIN_ALBEDO_RESOLUTION,
  FLOOR_STAIN_METHOD,
  FLOOR_STAIN_RESOLUTION,
  createFloorStainModel,
  depositFloorFuel,
  depositFloorWater,
  fadeFloorStain,
  floorStainPlateScale,
  igniteFloorFuel,
  resetFloorStain,
  restoreFloorStain,
  snapshotFloorStain,
  syncFloorStainRgba,
} from '../src/interactions/floorStainModel.ts';
import { advanceFloorStain } from '../src/interactions/floorStainFront.ts';

assert.equal(FLOOR_STAIN_METHOD, 'visual-floor-stain-v1');
assert.equal(FLOOR_FILM_BURN_METHOD, 'warm-stain-v1');
assert.ok(FLOOR_FILM_BURN_ALBEDO.every((channel) => channel > 0 && channel < 1));
assert.equal(FLOOR_STAIN_RESOLUTION, 256);
assert.equal(FLOOR_STAIN_ALBEDO_RESOLUTION, 128);

const model = createFloorStainModel(64);
assert.equal(model.packing, 'amount');
const domain = { minX: -6, maxX: 6, minZ: -12, maxZ: 12 };
const touched = depositFloorWater(model, 0, 0, 0.8, 1.2, domain);
assert.ok(touched > 8, 'a water stroke must mark a compact neighbourhood');
assert.equal(syncFloorStainRgba(model), true);
const center = (32 + 32 * 64) * 4;
assert.ok((model.rgba[center] ?? 0) > 40, 'the puddle centre must be visible in the packed stain');
assert.equal(syncFloorStainRgba(model), false, 'an unchanged stain must not re-upload');

const faded = fadeFloorStain(model, 0.05);
assert.equal(faded, true);
assert.ok(model.water[32 + 32 * 64] < 1.2);

assert.equal(depositFloorWater(model, 0, 0, 0.8, 1, { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }), 0);
assert.equal(fadeFloorStain(model, 0), false);
resetFloorStain(model);
assert.equal(model.water[32 + 32 * 64], 0);
assert.ok(model.dirty);

const amountFuel = createFloorStainModel(64, 'amount');
depositFloorFuel(amountFuel, 0, 0, 0.8, 1.4, domain);
depositFloorFuel(amountFuel, 1.35, 0, 0.8, 1.4, domain);
syncFloorStainRgba(amountFuel);
assert.ok((amountFuel.rgba[center + 1] ?? 0) > 40, 'amount packing must store fuel in G');
assert.equal(amountFuel.rgba[center], 0, 'a dry fuel film must leave water R empty');
const amountFar = texelIndex(5, 10);
depositFloorFuel(amountFuel, 5, 10, 0.6, 1.6, domain);
igniteFloorFuel(amountFuel, 0, 0, 0.55, 1.2, domain);
assert.ok((amountFuel.heat[texelIndex(0, 0)] ?? 0) > 0.2);
syncFloorStainRgba(amountFuel);
assert.ok((amountFuel.rgba[center + 2] ?? 0) > 40, 'amount packing must store initial heat in B');
assert.equal(amountFuel.heat[texelIndex(1.35, 0)], 0, 'connected fuel is cold until time advances');
for (let step = 0; step < 300; step += 1) advanceFloorStain(amountFuel, 1 / 120, domain);
assert.ok((amountFuel.heat[texelIndex(1.35, 0)] ?? 0) > 0.08);
assert.ok((amountFuel.heat[amountFar] ?? 0) < 0.02);
syncFloorStainRgba(amountFuel);
assert.ok((amountFuel.rgba[texelIndex(1.35, 0) * 4 + 2] ?? 0) > 20, 'the later front is packed at its current position');

const albedo = createFloorStainModel(64, 'albedo');
assert.equal(albedo.packing, 'albedo');
assert.equal(albedo.dirty, false, 'an unused albedo plate must pack slate once at creation');
const slate = albedo.rgba[0] ?? 0;
assert.ok(slate > 10 && slate < 40, 'empty albedo must show a dark slate, not black');
assert.equal(albedo.rgba[3], 255);

const fuelTouched = depositFloorFuel(albedo, 0, 0, 0.8, 1.4, domain);
assert.ok(fuelTouched > 8, 'a fuel stroke must mark the albedo plate');
assert.equal(syncFloorStainRgba(albedo), true);
const oilR = albedo.rgba[center] ?? 0;
const oilG = albedo.rgba[center + 1] ?? 0;
assert.ok(oilR > oilG, 'packed fuel albedo must read warmer than the slate');

depositFloorWater(albedo, 0, 0, 0.9, 1.5, domain);
syncFloorStainRgba(albedo);
const wetB = albedo.rgba[center + 2] ?? 0;
assert.ok(wetB > oilG, 'water on albedo must pull the packed colour toward wet cyan');

const waterBefore = albedo.water[32 + 32 * 64];
const fuelBefore = albedo.fuel[32 + 32 * 64];
fadeFloorStain(albedo, 0.05);
assert.ok(albedo.water[32 + 32 * 64] < waterBefore);
assert.ok(albedo.fuel[32 + 32 * 64] < fuelBefore);
assert.ok(
  albedo.fuel[32 + 32 * 64] / fuelBefore
    > albedo.water[32 + 32 * 64] / waterBefore,
  'visual fuel film must fade slower than water',
);

const studio = floorStainPlateScale('amount', { x: 12, z: 24 });
assert.ok(studio.width >= 13);
assert.ok(studio.depth >= 15);
const survival = floorStainPlateScale('albedo', { x: 12, z: 24 });
assert.equal(survival.width, 12);
assert.equal(survival.depth, 24);

function texelIndex(worldX, worldZ) {
  const x = Math.round((worldX - domain.minX) / 12 * 63);
  const z = Math.round((worldZ - domain.minZ) / 24 * 63);
  return x + z * 64;
}

const puddle = createFloorStainModel(64, 'albedo');
depositFloorFuel(puddle, 0, 0, 1.1, 1.6, domain);
depositFloorFuel(puddle, 1.35, 0, 1.1, 1.6, domain);
const farIndex = texelIndex(5, 10);
depositFloorFuel(puddle, 5, 10, 0.6, 1.6, domain);
assert.ok((puddle.fuel[farIndex] ?? 0) > 0.2, 'an isolated fuel island must exist before ignition');
const lit = igniteFloorFuel(puddle, 0, 0, 0.55, 1.2, domain);
assert.ok(lit > 8, 'ignition must mark a neighbourhood');
const nearIndex = texelIndex(1.35, 0);
assert.ok((puddle.heat[texelIndex(0, 0)] ?? 0) > 0.2, 'the ignition centre must heat');
const initial = snapshotFloorStain(puddle);
for (let step = 0; step < 300; step += 1) advanceFloorStain(puddle, 1 / 120, domain);
assert.ok((puddle.heat[nearIndex] ?? 0) > 0.08, 'connected fuel must catch visually');
assert.ok((puddle.heat[farIndex] ?? 0) < 0.02, 'an isolated island must stay cold');
restoreFloorStain(puddle, initial);
syncFloorStainRgba(puddle);
assert.ok((puddle.rgba[texelIndex(0, 0) * 4] ?? 0) > 160, 'burning albedo must read bright orange');
assert.equal(snapshotFloorStain(createFloorStainModel(64, 'amount')), null);
const carried = snapshotFloorStain(puddle);
assert.ok(carried);
assert.equal(carried.method, FLOOR_STAIN_METHOD);
const heatBeforeWater = puddle.heat[texelIndex(0, 0)] ?? 0;
depositFloorWater(puddle, 0, 0, 0.9, 1.4, domain);
assert.ok((puddle.heat[texelIndex(0, 0)] ?? 0) < heatBeforeWater, 'water must quench visual heat');

const target = createFloorStainModel(128, 'amount');
assert.equal(restoreFloorStain(target, carried), true);
assert.ok((target.fuel[64 + 64 * 128] ?? 0) > 0.15, 'resampled fuel must keep the puddle centre');
assert.ok((target.heat[64 + 64 * 128] ?? 0) > 0.08, 'resampled heat must keep the ignition centre');
const empty = createFloorStainModel(64, 'albedo');
assert.equal(restoreFloorStain(empty, null), false);
assert.equal(empty.fuel[32 + 32 * 64], 0);

console.log('[floor-stain:behavior] dépôt gaussien, packing RGBA et évaporation visuelle bornés vérifiés.');
