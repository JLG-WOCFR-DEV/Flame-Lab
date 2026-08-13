import assert from 'node:assert/strict';
import {
  RIGID_MOTION_TRAJECTORY_METHOD,
  createRigidMotionSamplePhases,
  createRigidMotionTrajectoryOptions,
  evaluateRigidMotionTrajectory,
  sanitizeRigidMotionTrajectoryOptions,
} from '../src/volume/rigidMotionTrajectory.ts';

const nearly = (actual, expected, tolerance = 1e-9, label = 'value') => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected}, received ${actual}`,
  );
};

const vectorNearly = (actual, expected, tolerance = 1e-9, label = 'vector') => {
  assert.equal(actual.length, expected.length, `${label}: incompatible length`);
  for (let index = 0; index < actual.length; index += 1) {
    nearly(actual[index], expected[index], tolerance, `${label}[${index}]`);
  }
};

const base = {
  position: [2, 3, 4],
  quaternion: [0, 0, 0, 1],
  scale: [1, 1, 1],
};

const combined = createRigidMotionTrajectoryOptions('combined');
assert.equal(combined.preset, 'combined');
assert.equal(combined.durationSeconds, 6);
assert.equal(combined.translationAmplitude, 1);
assert.equal(combined.rotationAmplitudeDegrees, 60);

const sanitized = sanitizeRigidMotionTrajectoryOptions({
  preset: 'translation-fast',
  durationSeconds: Number.NaN,
  cycles: 99,
  translationAmplitude: -2,
  rotationAmplitudeDegrees: 999,
  sampleCount: 2,
});
assert.equal(sanitized.durationSeconds, 3);
assert.equal(sanitized.cycles, 4);
assert.equal(sanitized.translationAmplitude, 0);
assert.equal(sanitized.rotationAmplitudeDegrees, 180);
assert.equal(sanitized.sampleCount, 3);

assert.deepEqual(createRigidMotionSamplePhases(3), [0.25, 0.5, 0.75]);
assert.deepEqual(
  createRigidMotionSamplePhases(7).map((value) => Number(value.toFixed(3))),
  [0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875],
);

const start = evaluateRigidMotionTrajectory(base, combined, 0);
assert.equal(start.method, RIGID_MOTION_TRAJECTORY_METHOD);
vectorNearly(start.transform.position, base.position, 1e-12, 'start position');
vectorNearly(start.transform.quaternion, base.quaternion, 1e-12, 'start quaternion');
assert.equal(start.complete, false);

const speedPeak = evaluateRigidMotionTrajectory(base, combined, combined.durationSeconds * 0.25);
nearly(speedPeak.displacementEnvelope, 0.5, 1e-12, 'quarter envelope');
nearly(speedPeak.linearSpeed, Math.PI / combined.durationSeconds, 1e-12, 'linear speed peak');
nearly(
  speedPeak.angularSpeed,
  Math.PI / 3 * Math.PI / combined.durationSeconds,
  1e-12,
  'angular speed peak',
);
assert.ok(speedPeak.transform.position[0] > base.position[0]);
assert.ok(Math.abs(speedPeak.transform.quaternion[1]) > 0);

const farthest = evaluateRigidMotionTrajectory(base, combined, combined.durationSeconds * 0.5);
nearly(farthest.displacementEnvelope, 1, 1e-12, 'half envelope');
vectorNearly(farthest.linearVelocity, [0, 0, 0], 1e-12, 'half linear velocity');
vectorNearly(farthest.angularVelocity, [0, 0, 0], 1e-12, 'half angular velocity');
nearly(farthest.transform.position[0], base.position[0] + 1, 1e-12, 'half position');

const returnPeak = evaluateRigidMotionTrajectory(base, combined, combined.durationSeconds * 0.75);
assert.ok(returnPeak.linearVelocity[0] < 0, 'return path must reverse linear velocity');
assert.ok(returnPeak.angularVelocity[1] < 0, 'return path must reverse angular velocity');

const finish = evaluateRigidMotionTrajectory(base, combined, combined.durationSeconds);
vectorNearly(finish.transform.position, base.position, 1e-12, 'finish position');
vectorNearly(finish.transform.quaternion, base.quaternion, 1e-12, 'finish quaternion');
vectorNearly(finish.linearVelocity, [0, 0, 0], 1e-12, 'finish linear velocity');
vectorNearly(finish.angularVelocity, [0, 0, 0], 1e-12, 'finish angular velocity');
assert.equal(finish.complete, true);

const twoCycles = evaluateRigidMotionTrajectory(
  base,
  { ...combined, cycles: 2, rotationAmplitudeDegrees: 0 },
  combined.durationSeconds * 0.25,
);
nearly(twoCycles.displacementEnvelope, 1, 1e-12, 'two-cycle quarter envelope');

const quaternionLength = Math.hypot(...speedPeak.transform.quaternion);
nearly(quaternionLength, 1, 1e-12, 'normalized quaternion');

console.log('[rigid-motion-trajectory:behavior] presets, simulation-time trajectory, velocities, reversibility and quaternion normalization verified.');
