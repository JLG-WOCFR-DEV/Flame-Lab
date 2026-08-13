export const RIGID_COLLISION_MOTION_METHOD = 'reference-field-rigid-warp-moving-wall-v1' as const;
export const RIGID_COLLISION_APERTURE_METHOD = 'warped-sdf-face-fraction-v1' as const;

export type Vector3Tuple = readonly [number, number, number];
export type QuaternionTuple = readonly [number, number, number, number];

export interface RigidCollisionPoseInput {
  position: Vector3Tuple;
  quaternion: QuaternionTuple;
  scale: Vector3Tuple;
  center: Vector3Tuple;
}

export interface RigidCollisionPose {
  position: [number, number, number];
  quaternion: [number, number, number, number];
  uniformScale: number;
  center: [number, number, number];
}

export interface RigidCollisionMotionLimits {
  maximumLinearSpeed: number;
  maximumAngularSpeed: number;
}

export interface RigidCollisionMotionFrame {
  valid: boolean;
  reason: string | null;
  linearVelocity: [number, number, number];
  angularVelocity: [number, number, number];
  linearSpeed: number;
  angularSpeed: number;
  linearVelocityClamped: boolean;
  angularVelocityClamped: boolean;
}

const EPSILON = 1e-9;
const DEFAULT_UNIFORM_SCALE_TOLERANCE = 1e-4;

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function vectorLength(vector: Vector3Tuple): number {
  return Math.hypot(vector[0], vector[1], vector[2]);
}

function normalizeQuaternion(quaternion: QuaternionTuple): [number, number, number, number] {
  const normalized = [
    finite(quaternion[0]),
    finite(quaternion[1]),
    finite(quaternion[2]),
    finite(quaternion[3], 1),
  ] as [number, number, number, number];
  const length = Math.hypot(...normalized);
  if (length < EPSILON) return [0, 0, 0, 1];
  return normalized.map((component) => component / length) as [number, number, number, number];
}

function quaternionDot(left: QuaternionTuple, right: QuaternionTuple): number {
  return left[0] * right[0]
    + left[1] * right[1]
    + left[2] * right[2]
    + left[3] * right[3];
}

function quaternionConjugate(
  quaternion: QuaternionTuple,
): [number, number, number, number] {
  return [-quaternion[0], -quaternion[1], -quaternion[2], quaternion[3]];
}

function quaternionMultiply(
  left: QuaternionTuple,
  right: QuaternionTuple,
): [number, number, number, number] {
  const [lx, ly, lz, lw] = left;
  const [rx, ry, rz, rw] = right;
  return [
    lw * rx + lx * rw + ly * rz - lz * ry,
    lw * ry - lx * rz + ly * rw + lz * rx,
    lw * rz + lx * ry - ly * rx + lz * rw,
    lw * rw - lx * rx - ly * ry - lz * rz,
  ];
}

export function rotateVectorByQuaternion(
  vector: Vector3Tuple,
  quaternionInput: QuaternionTuple,
): [number, number, number] {
  const quaternion = normalizeQuaternion(quaternionInput);
  const [qx, qy, qz, qw] = quaternion;
  const [vx, vy, vz] = vector;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}

export function createRigidCollisionPose(
  input: RigidCollisionPoseInput,
  uniformScaleTolerance = DEFAULT_UNIFORM_SCALE_TOLERANCE,
): { pose: RigidCollisionPose | null; reason: string | null } {
  const position = input.position.map((component) => finite(component)) as [number, number, number];
  const center = input.center.map((component) => finite(component)) as [number, number, number];
  const scale = input.scale.map((component) => finite(component, 1)) as [number, number, number];
  if (scale.some((component) => component <= EPSILON)) {
    return { pose: null, reason: 'Échelle nulle ou négative incompatible avec un solide rigide.' };
  }
  const meanScale = (scale[0] + scale[1] + scale[2]) / 3;
  const maximumDeviation = Math.max(
    Math.abs(scale[0] - meanScale),
    Math.abs(scale[1] - meanScale),
    Math.abs(scale[2] - meanScale),
  );
  if (maximumDeviation > Math.max(uniformScaleTolerance, meanScale * uniformScaleTolerance)) {
    return {
      pose: null,
      reason: 'Le warp rigide exige une échelle uniforme et constante sur les trois axes.',
    };
  }
  return {
    pose: {
      position,
      quaternion: normalizeQuaternion(input.quaternion),
      uniformScale: meanScale,
      center,
    },
    reason: null,
  };
}

export function clampVectorMagnitude(
  vector: Vector3Tuple,
  maximumMagnitude: number,
): { value: [number, number, number]; magnitude: number; clamped: boolean } {
  const magnitude = vectorLength(vector);
  const maximum = Math.max(0, finite(maximumMagnitude));
  if (magnitude <= maximum || magnitude < EPSILON || maximum <= 0) {
    return {
      value: maximum <= 0 ? [0, 0, 0] : [...vector] as [number, number, number],
      magnitude: maximum <= 0 ? 0 : magnitude,
      clamped: maximum <= 0 && magnitude > EPSILON,
    };
  }
  const ratio = maximum / magnitude;
  return {
    value: [vector[0] * ratio, vector[1] * ratio, vector[2] * ratio],
    magnitude: maximum,
    clamped: true,
  };
}

/** Clamp analytic trajectory velocities with the same limits as FD frames. */
export function clampRigidMotionVelocities({
  linearVelocity,
  angularVelocity,
  limits,
}: {
  linearVelocity: Vector3Tuple;
  angularVelocity: Vector3Tuple;
  limits: RigidCollisionMotionLimits;
}): {
  linearVelocity: [number, number, number];
  angularVelocity: [number, number, number];
  linearSpeed: number;
  angularSpeed: number;
  linearVelocityClamped: boolean;
  angularVelocityClamped: boolean;
} {
  const linear = clampVectorMagnitude(linearVelocity, limits.maximumLinearSpeed);
  const angular = clampVectorMagnitude(angularVelocity, limits.maximumAngularSpeed);
  return {
    linearVelocity: linear.value,
    angularVelocity: angular.value,
    linearSpeed: linear.magnitude,
    angularSpeed: angular.magnitude,
    linearVelocityClamped: linear.clamped,
    angularVelocityClamped: angular.clamped,
  };
}

export function computeAngularVelocity(
  previousInput: QuaternionTuple,
  currentInput: QuaternionTuple,
  deltaSeconds: number,
): [number, number, number] {
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= EPSILON) return [0, 0, 0];
  const previous = normalizeQuaternion(previousInput);
  let current = normalizeQuaternion(currentInput);
  // q and -q encode the same orientation. Choose the shortest arc so a sign
  // change in serialized or decomposed quaternions never produces a 2π spike.
  if (quaternionDot(previous, current) < 0) {
    current = current.map((component) => -component) as [number, number, number, number];
  }
  const delta = normalizeQuaternion(
    quaternionMultiply(current, quaternionConjugate(previous)),
  );
  const vectorMagnitude = Math.hypot(delta[0], delta[1], delta[2]);
  if (vectorMagnitude < EPSILON) return [0, 0, 0];
  let angle = 2 * Math.atan2(vectorMagnitude, clamp(delta[3], -1, 1));
  if (angle > Math.PI) angle -= Math.PI * 2;
  const scale = angle / (vectorMagnitude * deltaSeconds);
  return [delta[0] * scale, delta[1] * scale, delta[2] * scale];
}

export function createRigidCollisionMotionFrame({
  previousPose,
  currentPose,
  deltaSeconds,
  limits,
}: {
  previousPose: RigidCollisionPose | null;
  currentPose: RigidCollisionPose | null;
  deltaSeconds: number;
  limits: RigidCollisionMotionLimits;
}): RigidCollisionMotionFrame {
  if (!previousPose || !currentPose) {
    return {
      valid: false,
      reason: 'Pose rigide de référence ou pose courante absente.',
      linearVelocity: [0, 0, 0],
      angularVelocity: [0, 0, 0],
      linearSpeed: 0,
      angularSpeed: 0,
      linearVelocityClamped: false,
      angularVelocityClamped: false,
    };
  }
  if (!Number.isFinite(deltaSeconds) || deltaSeconds <= EPSILON) {
    return {
      valid: true,
      reason: null,
      linearVelocity: [0, 0, 0],
      angularVelocity: [0, 0, 0],
      linearSpeed: 0,
      angularSpeed: 0,
      linearVelocityClamped: false,
      angularVelocityClamped: false,
    };
  }
  const linear = [
    (currentPose.center[0] - previousPose.center[0]) / deltaSeconds,
    (currentPose.center[1] - previousPose.center[1]) / deltaSeconds,
    (currentPose.center[2] - previousPose.center[2]) / deltaSeconds,
  ] as [number, number, number];
  const angular = computeAngularVelocity(
    previousPose.quaternion,
    currentPose.quaternion,
    deltaSeconds,
  );
  const clampedLinear = clampVectorMagnitude(linear, limits.maximumLinearSpeed);
  const clampedAngular = clampVectorMagnitude(angular, limits.maximumAngularSpeed);
  return {
    valid: true,
    reason: null,
    linearVelocity: clampedLinear.value,
    angularVelocity: clampedAngular.value,
    linearSpeed: clampedLinear.magnitude,
    angularSpeed: clampedAngular.magnitude,
    linearVelocityClamped: clampedLinear.clamped,
    angularVelocityClamped: clampedAngular.clamped,
  };
}

export function mapCurrentWorldPointToReference(
  worldPoint: Vector3Tuple,
  currentPose: RigidCollisionPose,
  referencePose: RigidCollisionPose,
): [number, number, number] {
  const relative = [
    worldPoint[0] - currentPose.position[0],
    worldPoint[1] - currentPose.position[1],
    worldPoint[2] - currentPose.position[2],
  ] as [number, number, number];
  const localRotated = rotateVectorByQuaternion(
    relative,
    quaternionConjugate(currentPose.quaternion),
  );
  const local = localRotated.map((component) => component / currentPose.uniformScale) as [number, number, number];
  const referenceRotated = rotateVectorByQuaternion(local, referencePose.quaternion);
  return [
    referencePose.position[0] + referenceRotated[0] * referencePose.uniformScale,
    referencePose.position[1] + referenceRotated[1] * referencePose.uniformScale,
    referencePose.position[2] + referenceRotated[2] * referencePose.uniformScale,
  ];
}

export function transformReferenceNormalToCurrent(
  referenceNormal: Vector3Tuple,
  referencePose: RigidCollisionPose,
  currentPose: RigidCollisionPose,
): [number, number, number] {
  const relativeRotation = quaternionMultiply(
    currentPose.quaternion,
    quaternionConjugate(referencePose.quaternion),
  );
  const rotated = rotateVectorByQuaternion(referenceNormal, relativeRotation);
  const length = vectorLength(rotated);
  return length > EPSILON
    ? [rotated[0] / length, rotated[1] / length, rotated[2] / length]
    : [0, 0, 0];
}

export function rigidWallVelocityAtPoint(
  linearVelocity: Vector3Tuple,
  angularVelocity: Vector3Tuple,
  center: Vector3Tuple,
  point: Vector3Tuple,
): [number, number, number] {
  const rx = point[0] - center[0];
  const ry = point[1] - center[1];
  const rz = point[2] - center[2];
  const [wx, wy, wz] = angularVelocity;
  return [
    linearVelocity[0] + wy * rz - wz * ry,
    linearVelocity[1] + wz * rx - wx * rz,
    linearVelocity[2] + wx * ry - wy * rx,
  ];
}

export function projectVelocityAgainstMovingWall({
  velocity,
  wallVelocity,
  outwardNormal,
  slip,
}: {
  velocity: Vector3Tuple;
  wallVelocity: Vector3Tuple;
  outwardNormal: Vector3Tuple;
  slip: number;
}): [number, number, number] {
  const normalLength = vectorLength(outwardNormal);
  if (normalLength < EPSILON) return [...velocity] as [number, number, number];
  const normal = outwardNormal.map((component) => component / normalLength) as [number, number, number];
  const relative = [
    velocity[0] - wallVelocity[0],
    velocity[1] - wallVelocity[1],
    velocity[2] - wallVelocity[2],
  ] as [number, number, number];
  const normalSpeed = relative[0] * normal[0]
    + relative[1] * normal[1]
    + relative[2] * normal[2];
  const correctedNormalSpeed = Math.max(0, normalSpeed);
  const normalComponent = normal.map((component) => component * correctedNormalSpeed) as [number, number, number];
  const tangential = [
    relative[0] - normal[0] * normalSpeed,
    relative[1] - normal[1] * normalSpeed,
    relative[2] - normal[2] * normalSpeed,
  ] as [number, number, number];
  const tangentialScale = clamp(finite(slip, 1), 0, 1);
  return [
    wallVelocity[0] + normalComponent[0] + tangential[0] * tangentialScale,
    wallVelocity[1] + normalComponent[1] + tangential[1] * tangentialScale,
    wallVelocity[2] + normalComponent[2] + tangential[2] * tangentialScale,
  ];
}
