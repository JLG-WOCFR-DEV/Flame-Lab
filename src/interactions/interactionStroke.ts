import { flickerGain } from '../volume/flameFlicker.ts';
import { FLAMETHROWER_ENVELOPE_METHOD } from './flamethrowerGesture.ts';
export const INTERACTION_STROKE_SCHEMA_VERSION = 1 as const;
export const INTERACTION_POINT_QUANTUM = 1 / 1_024;
export const INTERACTION_POINT_SPACING = 0.04;
export const MAX_INTERACTION_POINTS_PER_STROKE = 64;
export const MAX_QUEUED_INTERACTION_STROKES = 8;

export type VolumeInteractionTool =
  | 'select'
  | 'ignition'
  | 'match'
  | 'breath'
  | 'water'
  | 'liquid-fuel'
  | 'flamethrower';

export type VolumeInteractionKind = Exclude<VolumeInteractionTool, 'select' | 'match' | 'breath'>;

export interface VolumeInteractionSettings {
  radius: number;
  amountPerSecond: number;
  cameraShake?: boolean;
}

export interface QuantizedWorldPoint {
  x: number;
  y: number;
  z: number;
}

export type VolumeInteractionSurface = 'emitter' | 'floor' | 'volume';

export interface VolumeInteractionHit {
  emitterId?: string;
  /** CPU picking label. Never persisted in an interaction stroke. */
  targetLabel?: string;
  point: readonly [number, number, number];
  normal: readonly [number, number, number];
  /** Optional CPU tool plane for the preview; never persisted in a stroke. */
  projectionNormal?:readonly [number,number,number];
  direction: readonly [number, number, number];
  origin: readonly [number, number, number];
  simulationTime: number;
  surface: VolumeInteractionSurface;
}

/** Each live point owns its current target; leaving a source drops its ID. */
export function retargetInteractionStroke(stroke: InteractionStrokeV1, hit: VolumeInteractionHit): InteractionStrokeV1 {
  return { ...stroke, targetEmitterId: hit.emitterId };
}

export interface InteractionStrokeV1 {
  schemaVersion: typeof INTERACTION_STROKE_SCHEMA_VERSION;
  id: string;
  kind: VolumeInteractionKind;
  startedAtSimulationTime: number;
  targetEmitterId?: string;
  radius: number;
  amountPerSecond: number;
  seed: number;
  points: QuantizedWorldPoint[];
  direction?: QuantizedWorldPoint;
  /** World-space length of a flamethrower cone from nozzle to hit. */
  streamLength?: number;
  /**
   * Live pointer hold. The GPU capsule stays packed until release so a jet,
   * puddle or fuel film keeps applying while the button is down.
   */
  sustain?: boolean;
  /** Missing preserves historical instant gesture behaviour. */
  flamethrowerEnvelope?: typeof FLAMETHROWER_ENVELOPE_METHOD;
  /** Missing retains the historical water/whole-source bridge. */
  waterResponse?: 'visual-water-steam-v1';
  cameraShake?: boolean;
}

export interface AppendInteractionPointResult {
  stroke: InteractionStrokeV1;
  outcome: 'appended' | 'too-close' | 'capacity-reached' | 'invalid';
}

export interface EnqueueInteractionStrokeResult {
  queue: InteractionStrokeV1[];
  outcome: 'enqueued' | 'coalesced' | 'rejected-capacity';
}

export const DEFAULT_VOLUME_INTERACTION_SETTINGS: VolumeInteractionSettings = {
  radius: 0.45,
  amountPerSecond: 1,
  cameraShake: false,
};

const TOOL_ORDER: readonly VolumeInteractionTool[] = [
  'select',
  'ignition',
  'match',
  'water',
  'breath',
  'liquid-fuel',
  'flamethrower',
];

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function sanitizeVolumeInteractionSettings(
  value: Partial<VolumeInteractionSettings> | null | undefined,
): VolumeInteractionSettings {
  return {
    cameraShake: value?.cameraShake === true,
    radius: clamp(
      finiteOr(value?.radius, DEFAULT_VOLUME_INTERACTION_SETTINGS.radius),
      0.05,
      3,
    ),
    amountPerSecond: clamp(
      finiteOr(value?.amountPerSecond, DEFAULT_VOLUME_INTERACTION_SETTINGS.amountPerSecond),
      0.05,
      4,
    ),
  };
}

export function quantizeWorldPoint(
  point: readonly [number, number, number],
): QuantizedWorldPoint | null {
  if (point.length !== 3 || point.some((value) => !Number.isFinite(value))) return null;
  return {
    x: Math.round(point[0] / INTERACTION_POINT_QUANTUM) * INTERACTION_POINT_QUANTUM,
    y: Math.round(point[1] / INTERACTION_POINT_QUANTUM) * INTERACTION_POINT_QUANTUM,
    z: Math.round(point[2] / INTERACTION_POINT_QUANTUM) * INTERACTION_POINT_QUANTUM,
  };
}

/** Accessible "apply to selection" fallback: target the top fluid-facing side
 * of the world bounds instead of their solid interior center. */
export function interactionPointForWorldBounds(
  center: readonly [number, number, number],
  size: readonly [number, number, number],
  radius: number,
): readonly [number, number, number] {
  const safeCenter = center.map((value) => finiteOr(value, 0));
  const safeHeight = Math.max(0, finiteOr(size[1], 0));
  const safeRadius = sanitizeVolumeInteractionSettings({ radius }).radius;
  return [
    safeCenter[0],
    safeCenter[1] + safeHeight * 0.5 + Math.min(0.1, safeRadius * 0.15),
    safeCenter[2],
  ];
}

export function normalizeInteractionDirection(
  direction: readonly [number, number, number] | undefined,
): QuantizedWorldPoint | null {
  if (!direction || direction.length !== 3 || direction.some((value) => !Number.isFinite(value))) {
    return null;
  }
  const length = Math.hypot(direction[0], direction[1], direction[2]);
  if (length < 1e-5) return null;
  return quantizeWorldPoint([
    direction[0] / length,
    direction[1] / length,
    direction[2] / length,
  ]);
}

/** World length of the visual jet, from nozzle to impact. */
export interface FlamethrowerFillLightV1 {
  x: number;
  y: number;
  z: number;
  intensity: number;
  distance: number;
}

/** End of the packed visual jet, including quantized direction normalization. */
export function flamethrowerImpactPoint(stroke: InteractionStrokeV1): QuantizedWorldPoint | null {
  if (stroke.kind !== 'flamethrower') return null;
  const point = stroke.points.at(-1), direction = stroke.direction ?? { x: 0, y: 0, z: 1 };
  if (!point) return null;
  const norm = Math.hypot(direction.x, direction.y, direction.z);
  if (!(norm > 1e-5)) return null;
  const length = clamp(finiteOr(stroke.streamLength, stroke.radius * 6), .6, 14);
  return { x: point.x + direction.x / norm * length, y: point.y + direction.y / norm * length,
    z: point.z + direction.z / norm * length };
}

/** CPU pose of the visual fill light that rides a held flamethrower. */
export function flamethrowerFillLight(stroke: InteractionStrokeV1, time = 0, strength = 1): FlamethrowerFillLightV1 | null {
  if (stroke.kind !== 'flamethrower') return null;
  const point = stroke.points[stroke.points.length - 1];
  if (!point) return null;
  const settings = sanitizeVolumeInteractionSettings(stroke);
  const direction = stroke.direction ?? { x: 0, y: 0, z: 1 };
  const axisLength = Math.hypot(direction.x, direction.y, direction.z);
  const stream = clamp(finiteOr(stroke.streamLength, settings.radius * 6), 0.6, 14);
  const enhanced = stroke.flamethrowerEnvelope === FLAMETHROWER_ENVELOPE_METHOD;
  const along = enhanced ? Math.max(0, stream - Math.min(.25, settings.radius * .35)) : stream * 0.42;
  const nx = axisLength > 1e-5 ? direction.x / axisLength : 0;
  const ny = axisLength > 1e-5 ? direction.y / axisLength : 0;
  const nz = axisLength > 1e-5 ? direction.z / axisLength : 1;
  return {
    x: point.x + nx * along,
    y: point.y + ny * along,
    z: point.z + nz * along,
    intensity: (11 + settings.amountPerSecond * 6) * (enhanced
      ? Math.min(1, Math.max(0, finiteOr(strength, 0))) * flickerGain(time, stroke.seed & 7, .8).gain : 1),
    distance: Math.max(7, stream * 1.35),
  };
}

export function flamethrowerStreamLength(
  nozzle: readonly [number, number, number],
  hitPoint: readonly [number, number, number],
): number {
  const dx = finiteOr(hitPoint[0], 0) - finiteOr(nozzle[0], 0);
  const dy = finiteOr(hitPoint[1], 0) - finiteOr(nozzle[1], 0);
  const dz = finiteOr(hitPoint[2], 0) - finiteOr(nozzle[2], 0);
  return clamp(Math.hypot(dx, dy, dz), 0.6, 14);
}

function sanitizeStreamLength(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return clamp(value, 0.6, 14);
}

/** Place the flamethrower nozzle along the view ray, in front of the hit. */
export function interactionPointForFlamethrower(
  origin: readonly [number, number, number],
  direction: readonly [number, number, number],
  hitPoint: readonly [number, number, number],
): readonly [number, number, number] {
  const unit = normalizeInteractionDirection(direction);
  const safeOrigin = origin.map((value) => finiteOr(value, 0));
  const safeHit = hitPoint.map((value) => finiteOr(value, 0));
  const dx = safeHit[0] - safeOrigin[0];
  const dy = safeHit[1] - safeOrigin[1];
  const dz = safeHit[2] - safeOrigin[2];
  const distance = Math.hypot(dx, dy, dz);
  const along = clamp(distance * 0.10, 0.4, 1.4);
  if (!unit) {
    return [
      safeOrigin[0] + dx * (distance > 1e-5 ? along / distance : 0),
      safeOrigin[1] + dy * (distance > 1e-5 ? along / distance : 0),
      safeOrigin[2] + dz * (distance > 1e-5 ? along / distance : 0),
    ];
  }
  return [
    safeOrigin[0] + unit.x * along,
    safeOrigin[1] + unit.y * along,
    safeOrigin[2] + unit.z * along,
  ];
}

function squaredDistance(left: QuantizedWorldPoint, right: QuantizedWorldPoint): number {
  const x = left.x - right.x;
  const y = left.y - right.y;
  const z = left.z - right.z;
  return x * x + y * y + z * z;
}

export function interactionSeedFromId(id: string): number {
  let hash = 2_166_136_261;
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

export function createInteractionStroke({
  id,
  kind,
  startedAtSimulationTime,
  targetEmitterId,
  radius,
  amountPerSecond,
  seed = interactionSeedFromId(id),
  point,
  direction,
  streamLength,
  sustain,
  flamethrowerEnvelope,
  waterResponse,
  cameraShake,
}: {
  id: string;
  kind: VolumeInteractionKind;
  startedAtSimulationTime: number;
  targetEmitterId?: string;
  radius: number;
  amountPerSecond: number;
  seed?: number;
  point: readonly [number, number, number];
  direction?: readonly [number, number, number];
  streamLength?: number;
  sustain?: boolean;
  flamethrowerEnvelope?: typeof FLAMETHROWER_ENVELOPE_METHOD;
  waterResponse?: 'visual-water-steam-v1';
  cameraShake?: boolean;
}): InteractionStrokeV1 | null {
  const firstPoint = quantizeWorldPoint(point);
  if (!firstPoint || !id.trim()) return null;
  const settings = sanitizeVolumeInteractionSettings({ radius, amountPerSecond });
  const unit = normalizeInteractionDirection(direction);
  const jetLength = sanitizeStreamLength(streamLength);
  return {
    schemaVersion: INTERACTION_STROKE_SCHEMA_VERSION,
    id,
    kind,
    startedAtSimulationTime: Math.max(0, finiteOr(startedAtSimulationTime, 0)),
    ...(targetEmitterId?.trim() ? { targetEmitterId: targetEmitterId.trim() } : {}),
    radius: settings.radius,
    amountPerSecond: settings.amountPerSecond,
    seed: Math.max(0, Math.floor(finiteOr(seed, 0))) >>> 0,
    points: [firstPoint],
    ...(unit ? { direction: unit } : {}),
    ...(jetLength !== undefined ? { streamLength: jetLength } : {}),
    ...(sustain ? { sustain: true } : {}),
    ...(kind === 'flamethrower' && sustain && flamethrowerEnvelope === FLAMETHROWER_ENVELOPE_METHOD ? { flamethrowerEnvelope } : {}),
    ...(kind === 'water' && waterResponse === 'visual-water-steam-v1' ? { waterResponse } : {}),
    ...(kind === 'flamethrower' && cameraShake === true ? { cameraShake: true } : {}),
  };
}

/**
 * Deterministic, immutable append used by pointer adapters. Raw pointer samples
 * never reach React state and points closer than the fixed world spacing vanish.
 */
export function appendInteractionStrokePoint(
  stroke: InteractionStrokeV1,
  point: readonly [number, number, number],
): AppendInteractionPointResult {
  const next = quantizeWorldPoint(point);
  if (!next) return { stroke, outcome: 'invalid' };
  if (stroke.points.length >= MAX_INTERACTION_POINTS_PER_STROKE) {
    return { stroke, outcome: 'capacity-reached' };
  }
  const previous = stroke.points.at(-1);
  if (previous && squaredDistance(previous, next) < INTERACTION_POINT_SPACING ** 2) {
    return { stroke, outcome: 'too-close' };
  }
  return {
    stroke: { ...stroke, points: [...stroke.points, next] },
    outcome: 'appended',
  };
}

function canCoalesce(left: InteractionStrokeV1, right: InteractionStrokeV1): boolean {
  return left.kind === right.kind
    && left.targetEmitterId === right.targetEmitterId
    && Math.abs(right.startedAtSimulationTime - left.startedAtSimulationTime) <= 0.2
    && left.points.length + right.points.length <= MAX_INTERACTION_POINTS_PER_STROKE;
}

/**
 * Fixed-capacity queue contract. When full, a compatible adjacent gesture is
 * coalesced; otherwise the newest stroke is rejected without evicting work that
 * the runtime has already accepted.
 */
export function enqueueInteractionStroke(
  queue: readonly InteractionStrokeV1[],
  stroke: InteractionStrokeV1,
  capacity = MAX_QUEUED_INTERACTION_STROKES,
): EnqueueInteractionStrokeResult {
  const safeCapacity = Math.max(1, Math.min(
    MAX_QUEUED_INTERACTION_STROKES,
    Math.floor(finiteOr(capacity, MAX_QUEUED_INTERACTION_STROKES)),
  ));
  const boundedQueue = queue.slice(0, safeCapacity);
  const tail = boundedQueue.at(-1);
  if (tail && canCoalesce(tail, stroke)) {
    return {
      queue: [
        ...boundedQueue.slice(0, -1),
        { ...tail, points: [...tail.points, ...stroke.points] },
      ],
      outcome: 'coalesced',
    };
  }
  if (boundedQueue.length >= safeCapacity) {
    return { queue: boundedQueue, outcome: 'rejected-capacity' };
  }
  return { queue: [...boundedQueue, stroke], outcome: 'enqueued' };
}

export function nextInteractionToolIndex(
  currentIndex: number,
  key: 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End',
): number {
  if (key === 'Home') return 0;
  if (key === 'End') return TOOL_ORDER.length - 1;
  const safeIndex = Number.isInteger(currentIndex)
    ? clamp(currentIndex, 0, TOOL_ORDER.length - 1)
    : 0;
  const delta = key === 'ArrowLeft' ? -1 : 1;
  return (safeIndex + delta + TOOL_ORDER.length) % TOOL_ORDER.length;
}

export function volumeInteractionToolOrder(): readonly VolumeInteractionTool[] {
  return TOOL_ORDER;
}
