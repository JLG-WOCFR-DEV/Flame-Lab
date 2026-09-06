import {
  MAX_QUEUED_INTERACTION_STROKES,
  sanitizeVolumeInteractionSettings,
  type InteractionStrokeV1,
  type QuantizedWorldPoint,
  type VolumeInteractionKind,
} from './interactionStroke.ts';

export const INTERACTION_CAPSULE_BUFFER_METHOD = 'interaction-capsule-buffer-v1' as const;
export const MAX_INTERACTION_CAPSULES = 8;
export const INTERACTION_CAPSULE_VEC4S = 2;
export const INTERACTION_CAPSULE_FLOATS = INTERACTION_CAPSULE_VEC4S * 4;

export const INTERACTION_KIND_CODE: Readonly<Record<VolumeInteractionKind, number>> = {
  ignition: 1,
  water: 2,
  'liquid-fuel': 3,
};

export interface PackedInteractionCapsulesV1 {
  method: typeof INTERACTION_CAPSULE_BUFFER_METHOD;
  capacity: number;
  count: number;
  validPointCount: number;
  deferredPointCount: number;
  data: Float32Array;
}

export interface ConsumedInteractionCapsulesV1 {
  consumedPointCount: number;
  queue: InteractionStrokeV1[];
}

interface ScheduledPoint {
  stroke: InteractionStrokeV1;
  point: QuantizedWorldPoint;
  pointIndex: number;
}

function finitePoint(point: QuantizedWorldPoint | undefined): point is QuantizedWorldPoint {
  return Boolean(point)
    && Number.isFinite(point?.x)
    && Number.isFinite(point?.y)
    && Number.isFinite(point?.z);
}

function validKind(kind: string): kind is VolumeInteractionKind {
  return kind === 'ignition' || kind === 'water' || kind === 'liquid-fuel';
}

/**
 * Select at most one point per stroke per round. This keeps every accepted
 * gesture represented before a long stroke receives a second capsule.
 */
export function scheduleInteractionCapsulePoints(
  strokes: readonly InteractionStrokeV1[],
  capacity = MAX_INTERACTION_CAPSULES,
): ScheduledPoint[] {
  const safeCapacity = Math.max(1, Math.min(
    MAX_INTERACTION_CAPSULES,
    Math.floor(Number.isFinite(capacity) ? capacity : MAX_INTERACTION_CAPSULES),
  ));
  const boundedStrokes = strokes.slice(0, MAX_QUEUED_INTERACTION_STROKES);
  const cursors = new Uint8Array(boundedStrokes.length);
  const scheduled: ScheduledPoint[] = [];
  while (scheduled.length < safeCapacity) {
    let appended = false;
    for (let strokeIndex = 0; strokeIndex < boundedStrokes.length; strokeIndex += 1) {
      if (scheduled.length >= safeCapacity) break;
      const stroke = boundedStrokes[strokeIndex];
      if (!validKind(stroke.kind)) continue;
      let pointIndex = cursors[strokeIndex];
      let point = stroke.points[pointIndex];
      while (pointIndex < stroke.points.length && !finitePoint(point)) {
        pointIndex += 1;
        point = stroke.points[pointIndex];
      }
      cursors[strokeIndex] = Math.min(255, pointIndex + 1);
      if (!finitePoint(point)) continue;
      scheduled.push({ stroke, point, pointIndex });
      appended = true;
    }
    if (!appended) break;
  }
  return scheduled;
}

/**
 * Fixed layout consumed by future V1 resolve integration:
 *   vec4 0 = world xyz, radius
 *   vec4 1 = amount/s, kind code, deterministic seed16, simulation time
 */
export function packInteractionCapsules(
  strokes: readonly InteractionStrokeV1[],
  capacity = MAX_INTERACTION_CAPSULES,
): PackedInteractionCapsulesV1 {
  const safeCapacity = Math.max(1, Math.min(
    MAX_INTERACTION_CAPSULES,
    Math.floor(Number.isFinite(capacity) ? capacity : MAX_INTERACTION_CAPSULES),
  ));
  const scheduled = scheduleInteractionCapsulePoints(strokes, safeCapacity);
  const data = new Float32Array(safeCapacity * INTERACTION_CAPSULE_FLOATS);
  for (let index = 0; index < scheduled.length; index += 1) {
    const { stroke, point } = scheduled[index];
    const settings = sanitizeVolumeInteractionSettings(stroke);
    const offset = index * INTERACTION_CAPSULE_FLOATS;
    data[offset] = point.x;
    data[offset + 1] = point.y;
    data[offset + 2] = point.z;
    data[offset + 3] = settings.radius;
    data[offset + 4] = settings.amountPerSecond;
    data[offset + 5] = INTERACTION_KIND_CODE[stroke.kind];
    data[offset + 6] = (Math.max(0, Math.floor(stroke.seed)) >>> 0) & 0xffff;
    data[offset + 7] = Math.max(0, Number(stroke.startedAtSimulationTime) || 0);
  }
  const validPointCount = strokes.slice(0, MAX_QUEUED_INTERACTION_STROKES).reduce(
    (total, stroke) => total + (validKind(stroke.kind)
      ? stroke.points.filter(finitePoint).length
      : 0),
    0,
  );
  return {
    method: INTERACTION_CAPSULE_BUFFER_METHOD,
    capacity: safeCapacity,
    count: scheduled.length,
    validPointCount,
    deferredPointCount: Math.max(0, validPointCount - scheduled.length),
    data,
  };
}

/**
 * Drop exactly the points selected by the current fixed pack. Invalid points
 * are discarded as well so malformed input can never wedge the bounded queue.
 */
export function consumeInteractionCapsulePoints(
  strokes: readonly InteractionStrokeV1[],
  capacity = MAX_INTERACTION_CAPSULES,
): ConsumedInteractionCapsulesV1 {
  const boundedStrokes = strokes.slice(0, MAX_QUEUED_INTERACTION_STROKES);
  const scheduled = scheduleInteractionCapsulePoints(boundedStrokes, capacity);
  const consumedByStroke = new Map<InteractionStrokeV1, Set<number>>();
  for (const { stroke, pointIndex } of scheduled) {
    const indexes = consumedByStroke.get(stroke) ?? new Set<number>();
    indexes.add(pointIndex);
    consumedByStroke.set(stroke, indexes);
  }
  const queue = boundedStrokes.flatMap((stroke) => {
    if (!validKind(stroke.kind)) return [];
    const consumed = consumedByStroke.get(stroke);
    const points = stroke.points.filter(
      (point, pointIndex) => finitePoint(point) && !consumed?.has(pointIndex),
    );
    return points.length > 0 ? [{ ...stroke, points }] : [];
  });
  return {
    consumedPointCount: scheduled.length,
    queue,
  };
}
