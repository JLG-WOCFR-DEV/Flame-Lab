import assert from 'node:assert/strict';
import {
  RIGID_COLLISION_APERTURE_METHOD,
  RIGID_COLLISION_MOTION_METHOD,
  clampRigidMotionVelocities,
  computeAngularVelocity,
  createRigidCollisionMotionFrame,
  createRigidCollisionPose,
  mapCurrentWorldPointToReference,
  projectVelocityAgainstMovingWall,
  rigidWallVelocityAtPoint,
  transformReferenceNormalToCurrent,
} from '../src/volume/rigidCollisionMotion.ts';

const nearly = (actual, expected, tolerance = 1e-9, label = 'value') => {
  assert(Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected}, received ${actual}`);
};
const vectorNearly = (actual, expected, tolerance = 1e-9, label = 'vector') => {
  assert.equal(actual.length, expected.length, `${label}: incompatible length`);
  for (let index = 0; index < actual.length; index += 1) {
    nearly(actual[index], expected[index], tolerance, `${label}[${index}]`);
  }
};

assert.equal(RIGID_COLLISION_MOTION_METHOD, 'reference-field-rigid-warp-moving-wall-v1');
assert.equal(RIGID_COLLISION_APERTURE_METHOD, 'warped-sdf-face-fraction-v1');

const identityInput = {
  position: [0, 0, 0],
  quaternion: [0, 0, 0, 1],
  scale: [1, 1, 1],
  center: [0, 0, 0],
};
const identity = createRigidCollisionPose(identityInput).pose;
assert(identity);

const almostUniform = createRigidCollisionPose({
  ...identityInput,
  scale: [2, 2.00001, 1.99999],
});
assert(almostUniform.pose, 'small numerical scale deviations must remain valid');

const nonUniform = createRigidCollisionPose({
  ...identityInput,
  scale: [1, 2, 1],
});
assert.equal(nonUniform.pose, null);
assert.match(nonUniform.reason, /échelle uniforme/i);

const translated = createRigidCollisionPose({
  position: [2, 0, 0],
  quaternion: [0, 0, 0, 1],
  scale: [1, 1, 1],
  center: [2, 0, 0],
}).pose;
assert(translated);
vectorNearly(
  mapCurrentWorldPointToReference([3, 0, 0], translated, identity),
  [1, 0, 0],
  1e-9,
  'inverse translation warp',
);

const halfSqrt = Math.sqrt(0.5);
const rotated = createRigidCollisionPose({
  position: [0, 0, 0],
  quaternion: [0, 0, halfSqrt, halfSqrt],
  scale: [1, 1, 1],
  center: [0, 0, 0],
}).pose;
assert(rotated);
vectorNearly(
  mapCurrentWorldPointToReference([0, 1, 0], rotated, identity),
  [1, 0, 0],
  1e-8,
  'inverse quarter-turn warp',
);
vectorNearly(
  transformReferenceNormalToCurrent([1, 0, 0], identity, rotated),
  [0, 1, 0],
  1e-8,
  'normal rotation',
);

vectorNearly(
  computeAngularVelocity([0, 0, 0, 1], [0, 0, halfSqrt, halfSqrt], 0.5),
  [0, 0, Math.PI],
  1e-8,
  'known angular velocity',
);
vectorNearly(
  computeAngularVelocity([0, 0, 0, 1], [0, 0, 0, -1], 1),
  [0, 0, 0],
  1e-12,
  'quaternion sign equivalence',
);

const currentFast = createRigidCollisionPose({
  position: [10, 0, 0],
  quaternion: [0, 0, halfSqrt, halfSqrt],
  scale: [1, 1, 1],
  center: [10, 0, 0],
}).pose;
assert(currentFast);
const frame = createRigidCollisionMotionFrame({
  previousPose: identity,
  currentPose: currentFast,
  deltaSeconds: 0.5,
  limits: {
    maximumLinearSpeed: 4,
    maximumAngularSpeed: 2,
  },
});
assert.equal(frame.valid, true);
assert.equal(frame.linearVelocityClamped, true);
assert.equal(frame.angularVelocityClamped, true);
nearly(frame.linearSpeed, 4, 1e-12, 'clamped linear speed');
nearly(frame.angularSpeed, 2, 1e-12, 'clamped angular speed');
vectorNearly(frame.linearVelocity, [4, 0, 0], 1e-12, 'clamped linear velocity');
vectorNearly(frame.angularVelocity, [0, 0, 2], 1e-8, 'clamped angular velocity');

vectorNearly(
  rigidWallVelocityAtPoint([1, 0, 0], [0, 0, 2], [0, 0, 0], [0, 3, 0]),
  [-5, 0, 0],
  1e-12,
  'rigid wall velocity',
);

vectorNearly(
  projectVelocityAgainstMovingWall({
    velocity: [0, 0, 0],
    wallVelocity: [1, 0, 0],
    outwardNormal: [1, 0, 0],
    slip: 1,
  }),
  [1, 0, 0],
  1e-12,
  'moving-wall no-penetration',
);
vectorNearly(
  projectVelocityAgainstMovingWall({
    velocity: [0, 3, 0],
    wallVelocity: [1, 1, 0],
    outwardNormal: [1, 0, 0],
    slip: 1,
  }),
  [1, 3, 0],
  1e-12,
  'free-slip relative tangential velocity',
);
vectorNearly(
  projectVelocityAgainstMovingWall({
    velocity: [0, 3, 0],
    wallVelocity: [1, 1, 0],
    outwardNormal: [1, 0, 0],
    slip: 0,
  }),
  [1, 1, 0],
  1e-12,
  'no-slip moving wall',
);

const clampedAnalytic = clampRigidMotionVelocities({
  linearVelocity: [100, 0, 0],
  angularVelocity: [0, 50, 0],
  limits: { maximumLinearSpeed: 20, maximumAngularSpeed: 12 },
});
nearly(clampedAnalytic.linearSpeed, 20, 1e-12, 'analytic linear clamp');
nearly(clampedAnalytic.angularSpeed, 12, 1e-12, 'analytic angular clamp');
assert.equal(clampedAnalytic.linearVelocityClamped, true);
assert.equal(clampedAnalytic.angularVelocityClamped, true);

console.log('[rigid-motion:behavior] rigid warp, wall velocity and relative projection verified.');
