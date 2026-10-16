#!/usr/bin/env node
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import {
  INTERACTION_CAPSULE_FLOATS,
  INTERACTION_CAPSULE_BUFFER_METHOD,
  MAX_INTERACTION_CAPSULES,
  consumeInteractionCapsulePoints,
  packInteractionCapsules,
  packedCapsulesHaveVelocity,
  scheduleInteractionCapsulePoints,
} from '../src/interactions/interactionCapsuleBuffer.ts';
import { createInteractionStroke } from '../src/interactions/interactionStroke.ts';
import { volumeInteractionOps } from '../src/volume/engine/volumeInteractionOps.ts';
import { createFloorStainModel } from '../src/interactions/floorStainModel.ts';

function makeStroke({
  id,
  kind = 'water',
  targetEmitterId = 'emitter-001',
  startedAtSimulationTime = 1.25,
  radius = 0.4,
  amountPerSecond = 1.5,
  seed = 0x123456,
  pointCount = 1,
  offset = 0,
} = {}) {
  const stroke = createInteractionStroke({
    id,
    kind,
    targetEmitterId,
    startedAtSimulationTime,
    radius,
    amountPerSecond,
    seed,
    point: [offset, 2, 3],
  });
  assert.ok(stroke);
  stroke.points = Array.from({ length: pointCount }, (_, index) => ({
    x: offset + index,
    y: 2,
    z: 3,
  }));
  return stroke;
}

const longStroke = makeStroke({ id: 'long', pointCount: 10 });
const packedLong = packInteractionCapsules([longStroke]);
assert.equal(packedLong.method, 'interaction-capsule-buffer-v2');
assert.equal(packedLong.capacity, MAX_INTERACTION_CAPSULES);
assert.equal(packedLong.count, MAX_INTERACTION_CAPSULES);
assert.equal(packedLong.validPointCount, 10);
assert.equal(packedLong.deferredPointCount, 2);
assert.equal(INTERACTION_CAPSULE_FLOATS, 12);
assert.equal(
  packedLong.data.length,
  MAX_INTERACTION_CAPSULES * INTERACTION_CAPSULE_FLOATS,
);
assert.deepEqual(
  packedLong.data.slice(0, 12),
  new Float32Array([
    0, 2, 3, 0.4,
    1.5, 2, 0x3456, 1.25,
    0, 0, 0, 0,
  ]),
);
assert.equal(packedCapsulesHaveVelocity(packedLong.data, packedLong.count), false);

const ignition = makeStroke({ id: 'ignition', kind: 'ignition', pointCount: 4, offset: 10 });
const fuel = makeStroke({ id: 'fuel', kind: 'liquid-fuel', pointCount: 4, offset: 20 });
const alternating = scheduleInteractionCapsulePoints([ignition, fuel], 6);
assert.deepEqual(
  alternating.map(({ stroke, pointIndex }) => [stroke.id, pointIndex]),
  [
    ['ignition', 0], ['fuel', 0],
    ['ignition', 1], ['fuel', 1],
    ['ignition', 2], ['fuel', 2],
  ],
  'round-robin must represent concurrent gestures before consuming later points',
);

const withInvalidPoint = makeStroke({ id: 'invalid-gap', pointCount: 3 });
withInvalidPoint.points[0] = { x: Number.NaN, y: 0, z: 0 };
const validAfterGap = scheduleInteractionCapsulePoints([withInvalidPoint], 8);
assert.deepEqual(validAfterGap.map(({ pointIndex }) => pointIndex), [1, 2]);
assert.equal(packInteractionCapsules([withInvalidPoint]).validPointCount, 2);
assert.equal(packInteractionCapsules([longStroke], 99).capacity, MAX_INTERACTION_CAPSULES);
assert.equal(packInteractionCapsules([longStroke], 0).capacity, 1);

const jetStroke = makeStroke({
  id: 'jet',
  kind: 'flamethrower',
  pointCount: 2,
  offset: 30,
});
jetStroke.direction = { x: 0, y: 0, z: 1 };
const packedJet = packInteractionCapsules([jetStroke]);
assert.equal(packedJet.data[5], 4, 'flamethrower kind code');
assert.ok(packedCapsulesHaveVelocity(packedJet.data, packedJet.count));
assert.ok(packedJet.data[10] > 12, 'the directed jet is fast enough to stay collimated');
assert.ok(packedJet.data[11] > 0, 'jet capsules store the stream length in w');

const firstDrain = consumeInteractionCapsulePoints([ignition, fuel], 3);
assert.equal(firstDrain.consumedPointCount, 3);
assert.deepEqual(firstDrain.queue.map((stroke) => [stroke.id, stroke.points.map((point) => point.x)]), [
  ['ignition', [12, 13]],
  ['fuel', [21, 22, 23]],
]);
const secondDrain = consumeInteractionCapsulePoints(firstDrain.queue, 8);
assert.equal(secondDrain.consumedPointCount, 5);
assert.deepEqual(secondDrain.queue, []);
assert.deepEqual(consumeInteractionCapsulePoints([withInvalidPoint], 1).queue[0].points, [
  { x: 2, y: 2, z: 3 },
]);

function makeHost() {
  return {
    interactiveMaterialsEnabled: false,
    interactionStrokeQueue: [],
    interactionCapsuleAttribute: null,
    interactionCapsuleStorage: null,
    interactionResolvePass: null,
    uInteractionCapsuleCount: null,
    createInteractionResolvePass: () => ({
      dispose() {
        hostResolveDisposed = true;
      },
    }),
    interactionCapsuleCount: 0,
    interactionCapsuleDeferredPointCount: 0,
    interactionCapsuleUploadRevision: 0,
    interactionCapsuleAllocationCount: 0,
    interactionCapsuleReleaseCount: 0,
    interactionCapsuleDispatchCount: 0,
    interactionCapsuleAppliedPointCount: 0,
    interactionParticlePool: null,
    interactionParticleGeometry: null,
    interactionParticleMaterial: null,
    interactionParticleTexture: null,
    interactionParticleMesh: null,
    interactionParticleMatrix: null,
    interactionParticlePosition: null,
    interactionParticleScale: null,
    camera: new THREE.PerspectiveCamera(),
    renderPipeline: { needsUpdate: false },
    interactionParticleSpawnedCount: 0,
    interactionParticleRecycledCount: 0,
    interactionParticleAllocationCount: 0,
    interactionParticleReleaseCount: 0,
    interactionWarmupStatus: 'idle',
    interactionWarmupCount: 0,
    interactionWarmupGeneration: 0,
    interactionWarmupPromise: null,
    scene: new THREE.Scene(),
    profile: { role: 'interactive' },
    domainBottomY: 0,
    emitters: new Map([['emitter-001', {}]]),
    disposed: false,
    renderer: {
      async compileAsync() {
        hostRenderCompileCount += 1;
      },
      compute(_node, workgroupCount) {
        assert.equal(workgroupCount, 0, 'warmup must encode no voxel workgroups');
        hostZeroWorkgroupComputeCount += 1;
      },
    },
    device: {
      queue: {
        async onSubmittedWorkDone() {
          hostQueueDrainCount += 1;
        },
      },
    },
  };
}

let hostResolveDisposed = false;
let hostRenderCompileCount = 0;
let hostZeroWorkgroupComputeCount = 0;
let hostQueueDrainCount = 0;
const host = makeHost();
let state = volumeInteractionOps.getInteractionCapsuleState.call(host);
assert.deepEqual(
  {
    enabled: state.enabled,
    allocated: state.allocated,
    dispatchCount: state.dispatchCount,
    allocationCount: state.allocationCount,
  },
  { enabled: false, allocated: false, dispatchCount: 0, allocationCount: 0 },
  'the historical runtime must remain allocation- and dispatch-free',
);
assert.equal(volumeInteractionOps.queueInteractionStroke.call(host, longStroke).outcome, 'disabled');

state = volumeInteractionOps.setInteractiveMaterialsEnabled.call(host, true);
assert.equal(state.enabled, true);
assert.equal(state.allocated, false, 'enabling alone must stay lazy');

const rejectedTarget = makeStroke({ id: 'missing', targetEmitterId: 'missing-emitter' });
const rejected = volumeInteractionOps.queueInteractionStroke.call(host, rejectedTarget);
assert.equal(rejected.outcome, 'rejected-target');
assert.equal(rejected.allocated, false, 'rejected gestures must not allocate');

const warmed = await volumeInteractionOps.prepareInteractiveMaterials.call(host);
assert.equal(warmed.warmupStatus, 'ready');
assert.equal(warmed.warmupCount, 1);
assert.equal(warmed.allocated, true, 'explicit activation warmup must allocate the fixed capsule pack');
assert.equal(warmed.particleAllocated, true, 'explicit activation warmup must allocate the fixed particle pool');
assert.equal(warmed.activeCapsules, 0);
assert.equal(warmed.activeParticles, 0);
assert.equal(warmed.particleDrawEnabled, false);
assert.equal(hostRenderCompileCount, 1);
assert.equal(hostZeroWorkgroupComputeCount, 1);
assert.equal(hostQueueDrainCount, 1);
await volumeInteractionOps.prepareInteractiveMaterials.call(host);
assert.equal(hostRenderCompileCount, 1, 'a ready warmup must be idempotent');
assert.equal(hostZeroWorkgroupComputeCount, 1, 'a ready warmup must not resubmit compute');

const accepted = volumeInteractionOps.queueInteractionStroke.call(host, longStroke);
assert.equal(accepted.outcome, 'enqueued');
assert.equal(accepted.allocated, true);
assert.equal(accepted.activeCapsules, MAX_INTERACTION_CAPSULES);
assert.equal(accepted.deferredPoints, 2);
assert.equal(accepted.uploadRevision, 1);
assert.equal(accepted.allocationCount, 1);
assert.equal(accepted.dispatchCount, 0, 'V0 transport must not dispatch compute work');
assert.equal(accepted.particleAllocated, true);
assert.ok(accepted.activeParticles > 0);
assert.equal(accepted.particleDrawEnabled, true);
assert.equal(host.interactionCapsuleAttribute.isStorageBufferAttribute, true);
assert.equal(host.interactionCapsuleAttribute.array.length, MAX_INTERACTION_CAPSULES * 12);
assert.deepEqual(
  Array.from(host.interactionCapsuleAttribute.array.slice(0, 12)),
  Array.from(packedLong.data.slice(0, 12)),
);
let particleGeometryDisposed = false;
host.interactionParticleGeometry.addEventListener('dispose', () => {
  particleGeometryDisposed = true;
});

const particleAllocationCount = accepted.particleAllocationCount;
const resetHost = makeHost();
resetHost.floorStain = createFloorStainModel(64);
resetHost.floorStain.fuel[0] = 1;
resetHost.floorStainTexture = { needsUpdate: false };
volumeInteractionOps.setInteractiveMaterialsEnabled.call(resetHost, true);
const resetBefore = volumeInteractionOps.queueInteractionStroke.call(resetHost, { ...fuel, sustain: true });
assert.ok(resetBefore.activeParticles > 0 && resetBefore.activeCapsules > 0);
resetHost.interactionFillLight = { intensity: 12 };
const resetAfter = volumeInteractionOps.resetSceneInteractionFeedback.call(resetHost);
assert.equal(resetAfter.activeParticles, 0, 'a replaced scene has no stale interaction markers');
assert.equal(resetAfter.particleDrawEnabled, false);
assert.equal(resetAfter.activeCapsules, 0, 'a held gesture must not resume in the next scene');
assert.equal(resetAfter.queuedStrokes, 0);
assert.equal(resetHost.interactionSustainStroke, null);
assert.equal(resetHost.interactionFillLight.intensity, 0);
assert.equal(resetAfter.allocationCount, resetBefore.allocationCount);
assert.equal(resetAfter.particleAllocationCount, resetBefore.particleAllocationCount);
assert.equal(resetAfter.dispatchCount, resetBefore.dispatchCount, 'clearing transient feedback adds no GPU simulation dispatch');
assert.equal(resetHost.floorStain.fuel.some((value) => value > 0), false);
for (let index = 0; index < 80; index += 1) {
  state = volumeInteractionOps.updateInteractionParticles.call(host, 0.05);
}
assert.equal(state.activeParticles, 0);
assert.equal(state.particleDrawEnabled, false, 'empty pools must disable their draw');
assert.equal(state.particleAllocationCount, particleAllocationCount, 'frame updates must not allocate');

state = volumeInteractionOps.consumeInteractionCapsules.call(host);
assert.equal(state.dispatchCount, 1);
assert.equal(state.appliedPointCount, 8);
assert.equal(state.activeCapsules, 2);
assert.equal(state.deferredPoints, 0);
assert.equal(state.uploadRevision, 2);
state = volumeInteractionOps.consumeInteractionCapsules.call(host);
assert.equal(state.dispatchCount, 2);
assert.equal(state.appliedPointCount, 10);
assert.equal(state.activeCapsules, 0);
assert.equal(state.queuedStrokes, 0);

let disposed = false;
host.interactionCapsuleAttribute.addEventListener('dispose', () => {
  disposed = true;
});
state = volumeInteractionOps.setInteractiveMaterialsEnabled.call(host, false);
assert.equal(disposed, true);
assert.equal(hostResolveDisposed, true);
assert.equal(state.enabled, false);
assert.equal(state.allocated, false);
assert.equal(state.queuedStrokes, 0);
assert.equal(state.activeCapsules, 0);
assert.equal(state.releaseCount, 1);
assert.equal(state.particleAllocated, false);
assert.equal(state.particleDrawEnabled, false);
assert.equal(state.particleReleaseCount, 1);
assert.equal(particleGeometryDisposed, true);
assert.equal(state.warmupStatus, 'idle');

const depositedHost = makeHost();
volumeInteractionOps.setInteractiveMaterialsEnabled.call(depositedHost, true);
const deposited = volumeInteractionOps.queueInteractionStroke.call(depositedHost, fuel);
assert.equal(deposited.outcome, 'enqueued');
assert.equal(depositedHost.fuelReactionActive, true);
volumeInteractionOps.setInteractiveMaterialsEnabled.call(depositedHost, false);
assert.equal(depositedHost.fuelReactionActive, true,
  'disabling new gestures must preserve previously deposited fuel activity');
assert.equal(depositedHost.interactionCapsuleAttribute, null);
assert.equal(volumeInteractionOps.queueInteractionStroke.call(depositedHost, fuel).outcome, 'disabled');

const jetHost = makeHost();
const warmedNodes = [];
jetHost.createInteractionVelocityPasses = () => ({ inject: { name: 'jet-inject' }, commit: { name: 'jet-commit' } });
jetHost.combustFuelPass = { name: 'fuel-reaction' };
jetHost.renderer.compute = (nodes, count) => {
  assert.equal(count, 0, 'prewarming must not advance or modify any voxel');
  warmedNodes.push(...(Array.isArray(nodes) ? nodes : [nodes]));
};
await volumeInteractionOps.prepareInteractiveMaterials.call(jetHost);
assert.deepEqual(warmedNodes, [
  jetHost.interactionResolvePass,
  jetHost.interactionVelocityInjectPass,
  jetHost.interactionVelocityCommitPass,
  jetHost.combustFuelPass,
], 'ready must cover every optional pipeline before accepting a first jet');
await volumeInteractionOps.prepareInteractiveMaterials.call(jetHost);
assert.equal(warmedNodes.length, 4, 'all-pipeline warmup must stay idempotent');

let jetCommitDisposed = false;
jetHost.interactionVelocityInjectPass.dispose = () => { throw new Error('already released'); };
jetHost.interactionVelocityCommitPass.dispose = () => { jetCommitDisposed = true; };
volumeInteractionOps.clearInteractionCapsuleBuffer.call(jetHost);
assert.equal(jetCommitDisposed, true, 'a failing disposer must not skip later GPU resources');

const sustainHost = makeHost();
await volumeInteractionOps.prepareInteractiveMaterials.call(sustainHost);
const heldJet = makeStroke({
  id: 'held-jet',
  kind: 'flamethrower',
  pointCount: 1,
  offset: 5,
});
heldJet.direction = { x: 0, y: -1, z: 0 };
heldJet.streamLength = 4.5;
heldJet.sustain = true;
const held = volumeInteractionOps.queueInteractionStroke.call(sustainHost, heldJet);
assert.equal(held.outcome, 'enqueued');
assert.equal(held.activeCapsules, 1);
const stillHeld = volumeInteractionOps.consumeInteractionCapsules.call(sustainHost);
assert.equal(stillHeld.activeCapsules, 1, 'a held flamethrower must keep its cone until release');
assert.ok(stillHeld.appliedPointCount > 0);
const released = volumeInteractionOps.releaseInteractionSustain.call(sustainHost);
assert.equal(released.activeCapsules, 1, 'release keeps one last capsule so a click still applies');
assert.equal(released.queuedStrokes, 1);
const drained = volumeInteractionOps.consumeInteractionCapsules.call(sustainHost);
assert.equal(drained.activeCapsules, 0);
assert.equal(drained.queuedStrokes, 0);

const lowHost = makeHost();
lowHost.profile = { role: 'interactive', interactionParticles: false };
const compileBeforeLow = hostRenderCompileCount;
const lowWarm = await volumeInteractionOps.prepareInteractiveMaterials.call(lowHost);
assert.equal(lowWarm.warmupStatus, 'ready');
assert.equal(lowWarm.allocated, true, 'Économe still warms the capsule resolve');
assert.equal(lowWarm.particleAllocated, false, 'Économe must skip the particle InstancedMesh');
assert.equal(hostRenderCompileCount, compileBeforeLow, 'Économe must not compile the particle mesh');

console.log(
  '[interaction-capsules:behavior] layout fixe, équité, préchauffage sans voxel, drain et libération vérifiés.',
);
