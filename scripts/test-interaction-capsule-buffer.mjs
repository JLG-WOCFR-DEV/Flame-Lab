#!/usr/bin/env node
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import {
  INTERACTION_CAPSULE_FLOATS,
  INTERACTION_CAPSULE_BUFFER_METHOD,
  MAX_INTERACTION_CAPSULES,
  consumeInteractionCapsulePoints,
  packInteractionCapsules,
  scheduleInteractionCapsulePoints,
} from '../src/interactions/interactionCapsuleBuffer.ts';
import { createInteractionStroke } from '../src/interactions/interactionStroke.ts';
import { volumeInteractionOps } from '../src/volume/engine/volumeInteractionOps.ts';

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
assert.equal(packedLong.method, INTERACTION_CAPSULE_BUFFER_METHOD);
assert.equal(packedLong.capacity, MAX_INTERACTION_CAPSULES);
assert.equal(packedLong.count, MAX_INTERACTION_CAPSULES);
assert.equal(packedLong.validPointCount, 10);
assert.equal(packedLong.deferredPointCount, 2);
assert.equal(
  packedLong.data.length,
  MAX_INTERACTION_CAPSULES * INTERACTION_CAPSULE_FLOATS,
);
assert.deepEqual(
  packedLong.data.slice(0, 8),
  new Float32Array([
    0, 2, 3, 0.4,
    1.5, 2, 0x3456, 1.25,
  ]),
);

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
assert.equal(host.interactionCapsuleAttribute.array.length, MAX_INTERACTION_CAPSULES * 8);
assert.deepEqual(
  Array.from(host.interactionCapsuleAttribute.array.slice(0, 8)),
  Array.from(packedLong.data.slice(0, 8)),
);
let particleGeometryDisposed = false;
host.interactionParticleGeometry.addEventListener('dispose', () => {
  particleGeometryDisposed = true;
});

const particleAllocationCount = accepted.particleAllocationCount;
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

console.log(
  '[interaction-capsules:behavior] layout fixe, équité, préchauffage sans voxel, drain et libération vérifiés.',
);
