#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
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
  syncFloorStainRgba,
} from '../src/interactions/floorStainModel.ts';

assert.equal(FLOOR_STAIN_METHOD, 'visual-floor-stain-v1');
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
assert.ok((puddle.heat[nearIndex] ?? 0) > 0.08, 'connected fuel must catch visually');
assert.ok((puddle.heat[farIndex] ?? 0) < 0.02, 'an isolated island must stay cold');
syncFloorStainRgba(puddle);
assert.ok((puddle.rgba[texelIndex(0, 0) * 4] ?? 0) > 160, 'burning albedo must read bright orange');
const heatBeforeWater = puddle.heat[texelIndex(0, 0)] ?? 0;
depositFloorWater(puddle, 0, 0, 0.9, 1.4, domain);
assert.ok((puddle.heat[texelIndex(0, 0)] ?? 0) < heatBeforeWater, 'water must quench visual heat');

console.log('[floor-stain:behavior] dépôt gaussien, packing RGBA et évaporation visuelle bornés vérifiés.');
