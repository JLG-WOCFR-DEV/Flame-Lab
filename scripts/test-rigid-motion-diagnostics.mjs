import assert from 'node:assert/strict';
import {
  computeRigidMotionBoundaryDiagnostic,
  RIGID_MOTION_BOUNDARY_DIAGNOSTIC_METHOD,
} from '../src/volume/rigidMotionBoundaryDiagnostics.ts';
import { RigidMotionDiagnosticsClient } from '../src/diagnostics/RigidMotionDiagnosticsClient.ts';
import { float32ToFloat16Bits } from '../src/volume/fieldMigration.ts';

const grid = [4, 4, 4];
const bytesPerRow = 256;

function createSnapshot(vector) {
  const [width, height, depth] = grid;
  const buffer = new ArrayBuffer(bytesPerRow * height * depth);
  const view = new DataView(buffer);
  for (let z = 0; z < depth; z += 1) {
    for (let y = 0; y < height; y += 1) {
      const rowOffset = z * bytesPerRow * height + y * bytesPerRow;
      for (let x = 0; x < width; x += 1) {
        for (let component = 0; component < 4; component += 1) {
          view.setUint16(
            rowOffset + x * 8 + component * 2,
            float32ToFloat16Bits(vector[component] ?? 0),
            true,
          );
        }
      }
    }
  }
  return { grid, bytesPerRow, data: buffer };
}

function createSnapshotFrom(sample) {
  const [width, height, depth] = grid;
  const buffer = new ArrayBuffer(bytesPerRow * height * depth);
  const view = new DataView(buffer);
  for (let z = 0; z < depth; z += 1) {
    for (let y = 0; y < height; y += 1) {
      const rowOffset = z * bytesPerRow * height + y * bytesPerRow;
      for (let x = 0; x < width; x += 1) {
        const vector = sample(x, y, z);
        for (let component = 0; component < 4; component += 1) {
          view.setUint16(
            rowOffset + x * 8 + component * 2,
            float32ToFloat16Bits(vector[component] ?? 0),
            true,
          );
        }
      }
    }
  }
  return { grid, bytesPerRow, data: buffer };
}

function createSolidFields() {
  const voxelCount = grid[0] * grid[1] * grid[2];
  const solid = new Uint8Array(voxelCount * 4);
  const geometry = new Uint8Array(voxelCount * 4);
  for (let index = 0; index < voxelCount; index += 1) {
    solid[index * 4] = 128;
    solid[index * 4 + 1] = 255;
    solid[index * 4 + 2] = 128;
    solid[index * 4 + 3] = 128;
    geometry[index * 4] = 255;
    geometry[index * 4 + 1] = 128;
    geometry[index * 4 + 2] = 128;
    geometry[index * 4 + 3] = 255;
  }
  return { solid, geometry };
}

const pose = {
  position: [0, 0, 0],
  quaternion: [0, 0, 0, 1],
  uniformScale: 1,
  center: [0, 0, 0],
};
const { solid, geometry } = createSolidFields();
const common = {
  applicationVersion: 'test',
  quality: 'safe',
  velocity: createSnapshot([0, 0, 0, 0]),
  dye: createSnapshot([1, 2, 0, 1]),
  divergence: createSnapshot([0.25, 0, 0, 0]),
  solidField: solid,
  solidGeometry: geometry,
  collisionGrid: grid,
  domainWorldSize: [4, 4, 4],
  domainCenter: [0, 0, 0],
  capturedAtSimulationTime: 1,
  collisionRevision: 2,
  referenceCollisionRevision: 2,
  emitterId: 'emitter-1',
  referencePose: pose,
  currentPose: pose,
  angularVelocity: [0, 0, 0],
  wallCoupling: 1,
  slip: 1,
  linearVelocityClamped: false,
  angularVelocityClamped: false,
  penetrationVelocityThreshold: 0.01,
};

const movingWall = computeRigidMotionBoundaryDiagnostic({
  ...common,
  linearVelocity: [1, 0, 0],
});
assert.equal(movingWall.method, RIGID_MOTION_BOUNDARY_DIAGNOSTIC_METHOD);
assert.equal(movingWall.absoluteFluid.penetrationSampleCount, 0);
assert.equal(movingWall.relativeToWall.penetrationSampleRatio, 1);
assert.ok(movingWall.relativeToWall.inwardFluxEstimate > 0);
assert.ok(movingWall.wall.outwardFluxEstimate > 0);
assert.ok(movingWall.interior.relativeVelocityInsideSolidRms > 0.99);
assert.ok(movingWall.divergence.interfaceL1 > 0.24);

const matchedFluid = computeRigidMotionBoundaryDiagnostic({
  ...common,
  velocity: createSnapshot([1, 0, 0, 0]),
  linearVelocity: [1, 0, 0],
});
assert.equal(matchedFluid.relativeToWall.penetrationSampleCount, 0);
assert.ok(matchedFluid.relativeToWall.rmsNormalVelocity < 1e-9);
assert.ok(matchedFluid.interior.relativeVelocityInsideSolidRms < 1e-9);

const halfCoupling = computeRigidMotionBoundaryDiagnostic({
  ...common,
  velocity: createSnapshot([0.5, 0, 0, 0]),
  linearVelocity: [1, 0, 0],
  wallCoupling: 0.5,
});
assert.ok(halfCoupling.relativeToWall.rmsNormalVelocity < 1e-9);
assert.equal(halfCoupling.motion.wallCoupling, 0.5);


const subsampledCenter = computeRigidMotionBoundaryDiagnostic({
  ...common,
  velocity: createSnapshotFrom((x) => [x, 0, 0, 0]),
  linearVelocity: [1.5, 0, 0],
  maximumSampleCount: 1,
});
assert.deepEqual(subsampledCenter.sampleStride, [4, 4, 4]);
assert.equal(subsampledCenter.sampledCellCount, 1);
assert.ok(subsampledCenter.relativeToWall.rmsNormalVelocity < 1e-9);

const client = new RigidMotionDiagnosticsClient();
const clientReport = await client.measure({
  ...common,
  velocity: createSnapshot([1, 0, 0, 0]),
  linearVelocity: [1, 0, 0],
});
assert.equal(clientReport.relativeToWall.penetrationSampleCount, 0);
client.dispose();

console.log('[rigid-motion-diagnostic:behavior] flux absolu/relatif, couplage, sampling centré et fallback client vérifiés.');
