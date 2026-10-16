import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { createFloorStainModel, igniteFloorFuel, snapshotFloorStain, restoreFloorStain } from '../src/interactions/floorStainModel.ts';
import { advanceFloorStain } from '../src/interactions/floorStainFront.ts';
import { FLOOR_FILM_GAS_SOURCE_METHOD, packFloorFilmEmission } from '../src/interactions/floorFilmEmission.ts';
import { volumeInteractionOps } from '../src/volume/engine/volumeInteractionOps.ts';

const model = createFloorStainModel(32, 'albedo');
const data = new Uint8Array(32 * 32);
model.fuel.fill(1);
assert.equal(packFloorFilmEmission(model, data), false, 'cold stock never emits gas');
model.heat[16 + 16 * 32] = 1;
assert.equal(packFloorFilmEmission(model, data), true);
assert.equal(data.filter((v) => v > 0).length, 1, 'only the hot stock emits');
model.fuel[0] = 0; model.heat[0] = 1;
model.fuel[1] = .01; model.heat[1] = 1;
model.water[2] = 1; model.heat[2] = 1;
model.fuel[3] = NaN; model.heat[3] = 1;
packFloorFilmEmission(model, data);
assert.deepEqual([...data.slice(0, 4)], [0, 0, 0, 0], 'empty, depleted, wet and invalid cells cannot emit');
model.fuel[16 + 16 * 32] = 0;
assert.equal(packFloorFilmEmission(model, data), false);
assert.equal(data.some((v) => v > 0), false, 'repacking removes stale hot stock');
assert.throws(() => packFloorFilmEmission(model, new Uint8Array(1)), /size/);

const trail = createFloorStainModel(64);
const domain = { minX: -2, maxX: 2, minZ: -2, maxZ: 2 };
for (let z = 0; z < 64; z += 1) for (let x = 0; x < 64; x += 1) {
  if (x >= 18 && x <= 55 && Math.abs(z - 32) <= 1) trail.fuel[x + z * 64] = 1;
}
const emission = new Uint8Array(trail.fuel.length);
igniteFloorFuel(trail, -.7, 0, .15, 1, domain);
packFloorFilmEmission(trail, emission);
const first = emission.slice();
const at = (worldX) => Math.round((worldX + 2) / 4 * 63) + 32 * 64;
assert.equal(first[at(.7)], 0, 'remote cold stock has no gas source at ignition');
for (let step = 0; step < 240; step += 1) advanceFloorStain(trail, 1 / 120, domain);
assert.ok(packFloorFilmEmission(trail, emission));
assert.ok(emission[at(.3)] > 0, 'the gas source advances to the newly hot part of the trail');
assert.equal(emission[at(-.7)], 0, 'spent initial stock no longer emits');
const restored = createFloorStainModel(64);
assert.ok(restoreFloorStain(restored, snapshotFloorStain(trail)));
const restoredMask = new Uint8Array(restored.fuel.length);
packFloorFilmEmission(restored, restoredMask);
assert.deepEqual(restoredMask, emission, 'the derived source restores exactly without a serialized mask');

const calls = [], disposed = [];
const host = {
  floorStain: createFloorStainModel(32), interactiveMaterialsEnabled: true,
  controlsSnapshot: { emissionEnabled: true }, interactionStrokeQueue: [],
  interactionCapsuleCount: 0, interactionCapsuleAttribute: null,
  interactionWarmupGeneration: 0, interactionWarmupCount: 0,
  interactionParticlePool: null, floorFilmEmissionData: null, floorFilmEmissionTexture: null,
  floorFilmResolvePass: null, floorFilmInteractionResolvePass: null,
  createFloorFilmResolvePass(texture, storage = null, count = null) {
    const pass = { name: storage ? 'combined' : 'film', dispose() { disposed.push(this.name); } };
    calls.push({ texture, storage, count, pass }); return pass;
  },
};
assert.equal(volumeInteractionOps.prepareFloorFilmGasEmission.call(host), false);
assert.equal(host.floorFilmEmissionData, null, 'cold idle allocates no bridge resources');
host.floorStain.frontActive = true;
host.floorStain.fuel[500] = 1; host.floorStain.heat[500] = 1;
assert.equal(volumeInteractionOps.prepareFloorFilmGasEmission.call(host), true);
const texture = host.floorFilmEmissionTexture, mask = host.floorFilmEmissionData;
assert.equal(texture.format, THREE.RedFormat);
assert.equal(texture.type, THREE.UnsignedByteType);
assert.equal(texture.flipY, false);
assert.equal(texture.colorSpace, THREE.NoColorSpace);
assert.equal(texture.image.data, mask);
assert.equal(mask.length, 32 * 32, 'one byte per film cell');
const version = texture.version;
assert.ok(volumeInteractionOps.prepareFloorFilmGasEmission.call(host));
assert.equal(host.floorFilmEmissionData, mask);
assert.equal(host.floorFilmEmissionTexture, texture);
assert.equal(calls.length, 1, 'the pass is reused');
assert.equal(texture.version, version + 1, 'each encoded step requests its current CPU mask upload');
host.interactionCapsuleCount = 1; host.interactionCapsuleStorage = {};
host.uInteractionCapsuleCount = { value: 1 };
assert.ok(volumeInteractionOps.prepareFloorFilmGasEmission.call(host));
assert.equal(calls.length, 2);
assert.equal(calls[1].storage, host.interactionCapsuleStorage);
assert.equal(calls[1].count, host.uInteractionCapsuleCount);
host.controlsSnapshot.emissionEnabled = false;
assert.equal(volumeInteractionOps.prepareFloorFilmGasEmission.call(host), false, 'master emission suspends the gas bridge');
host.controlsSnapshot.emissionEnabled = true; host.interactiveMaterialsEnabled = false;
assert.equal(volumeInteractionOps.prepareFloorFilmGasEmission.call(host), false, 'tool master flag is the rollback');
texture.addEventListener('dispose', () => disposed.push('texture'));
volumeInteractionOps.clearInteractionCapsuleBuffer.call(host);
assert.deepEqual(disposed, ['film', 'combined', 'texture']);
assert.equal(host.floorFilmEmissionData, null);
assert.equal(host.floorFilmEmissionTexture, null);
assert.equal(host.floorFilmResolvePass, null);
assert.equal(host.floorFilmInteractionResolvePass, null);
console.log(JSON.stringify({ method: FLOOR_FILM_GAS_SOURCE_METHOD, result: 'PASS', claim: 'CPU mask and lifecycle; shader/runtime qualification separate' }));
