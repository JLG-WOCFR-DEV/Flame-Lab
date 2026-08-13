import type { VolumeSceneTransformSnapshot } from '../types';

export const RIGID_MOTION_TRAJECTORY_METHOD = 'smooth-out-and-back-rigid-trajectory-v1' as const;

export type RigidMotionTrajectoryPreset =
  | 'translation-slow'
  | 'translation-fast'
  | 'rotation-slow'
  | 'rotation-fast'
  | 'combined';

export type RigidMotionAxis = 'x' | 'y' | 'z';

export const RIGID_MOTION_TRAJECTORY_LABELS: Record<RigidMotionTrajectoryPreset, string> = {
  'translation-slow': 'Translation lente',
  'translation-fast': 'Translation rapide',
  'rotation-slow': 'Rotation lente',
  'rotation-fast': 'Rotation rapide',
  combined: 'Translation + rotation',
};

export interface RigidMotionTrajectoryOptions {
  preset: RigidMotionTrajectoryPreset;
  durationSeconds: number;
  cycles: number;
  translationAxis: RigidMotionAxis;
  translationAmplitude: number;
  rotationAxis: RigidMotionAxis;
  rotationAmplitudeDegrees: number;
  sampleCount: number;
}

export interface RigidMotionTrajectorySample {
  method: typeof RIGID_MOTION_TRAJECTORY_METHOD;
  elapsedSeconds: number;
  normalizedTime: number;
  cyclePhase: number;
  displacementEnvelope: number;
  displacementEnvelopeDerivative: number;
  transform: VolumeSceneTransformSnapshot;
  linearVelocity: readonly [number, number, number];
  angularVelocity: readonly [number, number, number];
  linearSpeed: number;
  angularSpeed: number;
  complete: boolean;
}

const PRESETS: Record<RigidMotionTrajectoryPreset, Omit<RigidMotionTrajectoryOptions, 'preset'>> = {
  'translation-slow': {
    durationSeconds: 6,
    cycles: 1,
    translationAxis: 'x',
    translationAmplitude: 1,
    rotationAxis: 'y',
    rotationAmplitudeDegrees: 0,
    sampleCount: 7,
  },
  'translation-fast': {
    durationSeconds: 3,
    cycles: 1,
    translationAxis: 'x',
    translationAmplitude: 1.5,
    rotationAxis: 'y',
    rotationAmplitudeDegrees: 0,
    sampleCount: 7,
  },
  'rotation-slow': {
    durationSeconds: 6,
    cycles: 1,
    translationAxis: 'x',
    translationAmplitude: 0,
    rotationAxis: 'y',
    rotationAmplitudeDegrees: 50,
    sampleCount: 7,
  },
  'rotation-fast': {
    durationSeconds: 3,
    cycles: 1,
    translationAxis: 'x',
    translationAmplitude: 0,
    rotationAxis: 'y',
    rotationAmplitudeDegrees: 100,
    sampleCount: 7,
  },
  combined: {
    durationSeconds: 6,
    cycles: 1,
    translationAxis: 'x',
    translationAmplitude: 1,
    rotationAxis: 'y',
    rotationAmplitudeDegrees: 60,
    sampleCount: 7,
  },
};

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function normalizeAxis(axis: unknown, fallback: RigidMotionAxis): RigidMotionAxis {
  return axis === 'x' || axis === 'y' || axis === 'z' ? axis : fallback;
}

function axisVector(axis: RigidMotionAxis): [number, number, number] {
  if (axis === 'x') return [1, 0, 0];
  if (axis === 'y') return [0, 1, 0];
  return [0, 0, 1];
}

function normalizeQuaternion(
  quaternion: readonly [number, number, number, number],
): [number, number, number, number] {
  const length = Math.hypot(quaternion[0], quaternion[1], quaternion[2], quaternion[3]);
  if (!(length > 1e-12)) return [0, 0, 0, 1];
  return [
    quaternion[0] / length,
    quaternion[1] / length,
    quaternion[2] / length,
    quaternion[3] / length,
  ];
}

function multiplyQuaternions(
  left: readonly [number, number, number, number],
  right: readonly [number, number, number, number],
): [number, number, number, number] {
  const [lx, ly, lz, lw] = left;
  const [rx, ry, rz, rw] = right;
  return normalizeQuaternion([
    lw * rx + lx * rw + ly * rz - lz * ry,
    lw * ry - lx * rz + ly * rw + lz * rx,
    lw * rz + lx * ry - ly * rx + lz * rw,
    lw * rw - lx * rx - ly * ry - lz * rz,
  ]);
}

function quaternionFromAxisAngle(
  axis: readonly [number, number, number],
  angleRadians: number,
): [number, number, number, number] {
  const half = angleRadians * 0.5;
  const sine = Math.sin(half);
  return normalizeQuaternion([
    axis[0] * sine,
    axis[1] * sine,
    axis[2] * sine,
    Math.cos(half),
  ]);
}

export function sanitizeRigidMotionTrajectoryOptions(
  requested: Partial<RigidMotionTrajectoryOptions> = {},
): RigidMotionTrajectoryOptions {
  const preset = typeof requested.preset === 'string'
    && Object.prototype.hasOwnProperty.call(PRESETS, requested.preset)
    ? requested.preset as RigidMotionTrajectoryPreset
    : 'combined';
  const defaults = PRESETS[preset];
  return {
    preset,
    durationSeconds: clamp(finite(requested.durationSeconds, defaults.durationSeconds), 1, 30),
    cycles: clamp(Math.round(finite(requested.cycles, defaults.cycles)), 1, 4),
    translationAxis: normalizeAxis(requested.translationAxis, defaults.translationAxis),
    translationAmplitude: clamp(
      finite(requested.translationAmplitude, defaults.translationAmplitude),
      0,
      8,
    ),
    rotationAxis: normalizeAxis(requested.rotationAxis, defaults.rotationAxis),
    rotationAmplitudeDegrees: clamp(
      finite(requested.rotationAmplitudeDegrees, defaults.rotationAmplitudeDegrees),
      0,
      180,
    ),
    sampleCount: clamp(Math.round(finite(requested.sampleCount, defaults.sampleCount)), 3, 15),
  };
}

export function createRigidMotionTrajectoryOptions(
  preset: RigidMotionTrajectoryPreset,
  overrides: Partial<RigidMotionTrajectoryOptions> = {},
): RigidMotionTrajectoryOptions {
  return sanitizeRigidMotionTrajectoryOptions({ preset, ...overrides });
}

export function createRigidMotionSamplePhases(sampleCount: number): number[] {
  const count = clamp(Math.round(finite(sampleCount, 7)), 3, 15);
  return Array.from({ length: count }, (_, index) => (index + 1) / (count + 1));
}

export function evaluateRigidMotionTrajectory(
  baseTransform: VolumeSceneTransformSnapshot,
  requestedOptions: Partial<RigidMotionTrajectoryOptions>,
  elapsedSeconds: number,
): RigidMotionTrajectorySample {
  const options = sanitizeRigidMotionTrajectoryOptions(requestedOptions);
  const duration = options.durationSeconds;
  const normalizedTime = clamp(finite(elapsedSeconds, 0) / duration, 0, 1);
  const cyclePhase = normalizedTime * options.cycles;
  const angle = Math.PI * 2 * cyclePhase;
  const envelope = 0.5 - 0.5 * Math.cos(angle);
  const derivative = normalizedTime >= 1
    ? 0
    : Math.PI * options.cycles * Math.sin(angle) / duration;
  const translationAxis = axisVector(options.translationAxis);
  const rotationAxis = axisVector(options.rotationAxis);
  const translation = options.translationAmplitude * envelope;
  const rotationRadians = options.rotationAmplitudeDegrees * Math.PI / 180 * envelope;
  const baseQuaternion = normalizeQuaternion(baseTransform.quaternion);
  const localRotation = quaternionFromAxisAngle(rotationAxis, rotationRadians);
  const quaternion = multiplyQuaternions(baseQuaternion, localRotation);
  const linearVelocity: [number, number, number] = [
    translationAxis[0] * options.translationAmplitude * derivative,
    translationAxis[1] * options.translationAmplitude * derivative,
    translationAxis[2] * options.translationAmplitude * derivative,
  ];
  const angularVelocity: [number, number, number] = [
    rotationAxis[0] * options.rotationAmplitudeDegrees * Math.PI / 180 * derivative,
    rotationAxis[1] * options.rotationAmplitudeDegrees * Math.PI / 180 * derivative,
    rotationAxis[2] * options.rotationAmplitudeDegrees * Math.PI / 180 * derivative,
  ];
  return {
    method: RIGID_MOTION_TRAJECTORY_METHOD,
    elapsedSeconds: clamp(finite(elapsedSeconds, 0), 0, duration),
    normalizedTime,
    cyclePhase,
    displacementEnvelope: envelope,
    displacementEnvelopeDerivative: derivative,
    transform: {
      position: [
        baseTransform.position[0] + translationAxis[0] * translation,
        baseTransform.position[1] + translationAxis[1] * translation,
        baseTransform.position[2] + translationAxis[2] * translation,
      ],
      quaternion,
      scale: [...baseTransform.scale],
    },
    linearVelocity,
    angularVelocity,
    linearSpeed: Math.hypot(...linearVelocity),
    angularSpeed: Math.hypot(...angularVelocity),
    complete: normalizedTime >= 1,
  };
}
