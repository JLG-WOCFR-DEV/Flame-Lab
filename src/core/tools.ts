/**
 * Flame Core v2 tools: pure CPU descriptions of visual effects, no DOM/GPU.
 *
 * API (world units, seconds of simulated time):
 *   createToolBrushes(tool, aim, room = 1) returns a stateless held sample.
 *     The default preserves the original single-slot API. Pass more room for
 *     the composed water cone / radial blast; this helper has no duration.
 *   const session = createToolSession();
 *   session.update(dt, { tool, active, point, cameraForward, domainHeight,
 *     room: MAX_BRUSHES - preset.brushes.length }) returns FlameBrush[].
 *     Call once per simulated step, then pass the result to setToolBrushes.
 *     Keep updating after release for the tails; dt = 0 pauses everything
 *     and returns []. Recreate the session on recipe change/reset.
 *   session.updateReused(dt, input) borrows the same buffer and brush/vector
 *     slots until the next update. Consume synchronously; do not mutate/retain.
 *
 * Continuous tools ramp up in 0.08 s and down in 0.16 s. Explosion (0.3 s)
 * and spark (0.12 s) fire on press/tool-change edges, keep their captured
 * aim after release, and do not repeat while held. A new shot of the same
 * kind replaces the old one. Envelopes are averaged over dt, including the
 * last partial interval. Inputs and detached results never alias captured aims.
 *
 * room is floored/clamped to [0, MAX_BRUSHES]; non-finite room means zero.
 * Shots take priority, then the held tool, then release tails. Timers keep
 * advancing when room is exhausted; there is no queue of deferred shots.
 * The water cone uses up to four widening capsules along cameraForward.
 * The radial force is a spherical-lobe approximation: six balanced axis
 * lobes with >= 7 slots, four tetrahedral lobes with >= 5, two opposite
 * lobes with >= 3 (axial fallback). One slot always reserves the hot puff;
 * with < 3 slots only that puff remains. No analytic cone/radial GPU kernel.
 * Gas has zero pilot heat: ignition uses the core's existing heat gate.
 * Invalid dt, aim or domain height throws before changing session state;
 * a zero camera direction falls back to [0, 0, -1]. All effects are visual.
 */
import { DEFAULT_BRUSH, MAX_BRUSHES, type FlameBrush, type Vec3 } from './sim/emitters.ts';

export type ToolId = 'none' | 'lance' | 'souffle' | 'eau' | 'etincelle' | 'explosion' | 'gaz';

export const TOOLS: readonly { id: ToolId; label: string; hint: string }[] = [
  { id: 'none', label: 'Orbite', hint: 'Tourner autour de la scène.' },
  { id: 'lance', label: 'Lance-flammes', hint: 'Maintenir pour projeter du combustible enflammé visuel.' },
  { id: 'souffle', label: 'Souffle', hint: 'Pousser visuellement les flammes et la fumée.' },
  { id: 'eau', label: 'Eau', hint: 'Refroidir et éteindre visuellement en cône.' },
  { id: 'etincelle', label: 'Étincelle', hint: 'Allumer visuellement un combustible froid.' },
  { id: 'explosion', label: 'Explosion', hint: 'Une bouffée chaude et un souffle radial visuels par appui.' },
  { id: 'gaz', label: 'Gaz', hint: 'Fuite froide visuelle à allumer avec une flamme ou une étincelle.' },
];

export interface ToolInput {
  /** Aimed world point inside the domain; water starts its cone here. */
  readonly point: Vec3;
  /** Camera forward direction (world); need not be normalised. */
  readonly cameraForward: Vec3;
  /** Domain height (m): tool sizes scale with the scene. */
  readonly domainHeight: number;
}

export interface ToolSessionInput extends ToolInput {
  readonly tool: ToolId;
  /** Pointer/key held. One-shot tools trigger on a rising edge/tool change. */
  readonly active: boolean;
  /** Slots remaining after the recipe's brushes. */
  readonly room: number;
}

export interface ToolSession {
  update(dt: number, input: ToolSessionInput): FlameBrush[];
  /** Borrowed read-only view; invalidated by the next update on this session. */
  updateReused(dt: number, input: ToolSessionInput): readonly FlameBrush[];
}

export const TOOL_SESSION_TIMING = {
  attack: 0.08,
  release: 0.16,
  explosion: 0.3,
  etincelle: 0.12,
} as const;

const CONTINUOUS = ['lance', 'souffle', 'eau', 'gaz'] as const;
type ContinuousTool = typeof CONTINUOUS[number];
type ShotTool = 'explosion' | 'etincelle';
interface HeldEffect { aim: MutableAim; level: number }
interface ShotEffect { tool: ShotTool; aim: MutableAim; age: number }

type MutableVec3 = [number, number, number];
interface MutableAim { point: MutableVec3; cameraForward: MutableVec3; domainHeight: number }
type MutableBrush = { -readonly [K in keyof FlameBrush]: FlameBrush[K] } & {
  a: MutableVec3; b: MutableVec3; direction: MutableVec3;
};

const slotCount = (room: number) => Number.isFinite(room) ? Math.max(0, Math.min(MAX_BRUSHES, Math.floor(room))) : 0;
function normaliseInto(out: MutableVec3, x: number, y: number, z: number): void {
  const scale = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  if (scale === 0) { out[0] = 0; out[1] = 0; out[2] = -1; return; }
  const sx = x / scale, sy = y / scale, sz = z / scale;
  const length = Math.hypot(sx, sy, sz);
  out[0] = sx / length; out[1] = sy / length; out[2] = sz / length;
}

function copyInto(out: MutableVec3, v: Vec3): void {
  out[0] = v[0]; out[1] = v[1]; out[2] = v[2];
}

function offsetInto(out: MutableVec3, p: Vec3, d: Vec3, length: number): void {
  out[0] = p[0] + d[0] * length;
  out[1] = p[1] + d[1] * length;
  out[2] = p[2] + d[2] * length;
}

function checkAim(input: ToolInput): void {
  // Leave ample arithmetic headroom for world offsets and packed Float32 rates.
  if (input.domainHeight <= 0 || !worldValue(input.domainHeight)) {
    throw new RangeError('Visée et hauteur de domaine finies et représentables requises.');
  }
  for (let i = 0; i < input.point.length; i += 1) {
    if (!worldValue(input.point[i])) throw new RangeError('Visée et hauteur de domaine finies et représentables requises.');
  }
  for (let i = 0; i < input.cameraForward.length; i += 1) {
    if (!Number.isFinite(input.cameraForward[i])) throw new RangeError('Visée et hauteur de domaine finies et représentables requises.');
  }
}

const worldValue = (value: number) => Number.isFinite(value) && Number.isFinite(Math.fround(value * 128));
const createAim = (): MutableAim => ({ point: [0, 0, 0], cameraForward: [0, 0, -1], domainHeight: 1 });

function captureAim(out: MutableAim, input: ToolInput): void {
  copyInto(out.point, input.point);
  normaliseInto(out.cameraForward, input.cameraForward[0], input.cameraForward[1], input.cameraForward[2]);
  out.domainHeight = input.domainHeight;
}

const AXES: readonly Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const TETRAHEDRON: readonly Vec3[] = ([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]] satisfies MutableVec3[]).map((v) => {
  normaliseInto(v, v[0], v[1], v[2]);
  return v;
});
const WATER_IDS = ['outil-eau', 'outil-eau-1', 'outil-eau-2', 'outil-eau-3'] as const;
const BLAST_IDS = ['outil-explosion-force-0', 'outil-explosion-force-1', 'outil-explosion-force-2', 'outil-explosion-force-3', 'outil-explosion-force-4', 'outil-explosion-force-5'] as const;

/** Stateless sample; use a session for ramps, press edges and finite shots. */
export function createToolBrushes(tool: ToolId, input: ToolInput, room = 1): FlameBrush[] {
  checkAim(input);
  const buffer = new ToolBrushBuffer();
  buffer.append(tool, input, 1, slotCount(room));
  return buffer.finish();
}

/** Eight owned CPU slots. No output object/vector is shared with captured aims. */
class ToolBrushBuffer {
  readonly brushes: FlameBrush[] = [];
  private readonly pool: MutableBrush[] = Array.from({ length: MAX_BRUSHES }, () => ({
    ...DEFAULT_BRUSH, id: '', a: [0, 0, 0], b: [0, 0, 0], direction: [0, 1, 0],
  }));
  private readonly forward: MutableVec3 = [0, 0, -1];
  private count = 0;

  get length(): number { return this.count; }
  clear(): void { this.count = 0; }
  finish(): FlameBrush[] {
    // Do not truncate to zero and regrow on every held step: keep the array's
    // backing store while the active count is unchanged.
    this.brushes.length = this.count;
    return this.brushes;
  }

  private next(id: string, point: Vec3): MutableBrush {
    const brush = this.pool[this.count];
    brush.id = id; brush.kind = 'fuel'; brush.shape = 'sphere'; brush.enabled = true;
    copyInto(brush.a, point);
    copyInto(brush.b, DEFAULT_BRUSH.b);
    copyInto(brush.direction, DEFAULT_BRUSH.direction);
    brush.radius = DEFAULT_BRUSH.radius; brush.softness = DEFAULT_BRUSH.softness;
    brush.speed = DEFAULT_BRUSH.speed; brush.velocityResponse = DEFAULT_BRUSH.velocityResponse;
    brush.fuelRate = DEFAULT_BRUSH.fuelRate; brush.heat = DEFAULT_BRUSH.heat;
    brush.strength = DEFAULT_BRUSH.strength; brush.flicker = DEFAULT_BRUSH.flicker;
    this.brushes[this.count++] = brush;
    return brush;
  }

  append(tool: ToolId, input: ToolInput, gain: number, slots: number): void {
    if (gain <= 0 || slots === 0) return;
    const first = this.count;
    const h = input.domainHeight;
    const point = input.point, forward = this.forward;
    normaliseInto(forward, input.cameraForward[0], input.cameraForward[1], input.cameraForward[2]);
    const fx = forward[0], fy = forward[1], fz = forward[2];
    switch (tool) {
      case 'lance': {
        const b = this.next('outil-lance', point);
        b.radius = h * 0.025; b.softness = h * 0.02;
        b.fuelRate = 60; b.heat = 1; b.speed = h * 2.5; b.velocityResponse = 30; b.flicker = 0.3;
        normaliseInto(b.direction, fx, Math.max(fy, 0) + 0.1, fz);
        break;
      }
      case 'souffle': {
        const b = this.next('outil-souffle', point);
        b.kind = 'force'; b.radius = h * 0.12; b.softness = h * 0.08; b.strength = h * 25;
        normaliseInto(b.direction, fx, 0.15, fz);
        break;
      }
      case 'eau': {
        const count = Math.min(4, slots);
        for (let index = 0; index < count; index += 1) {
          const start = index / count, end = (index + 1) / count;
          const b = this.next(WATER_IDS[index], point);
          b.kind = 'quench'; b.shape = 'capsule';
          offsetInto(b.a, point, forward, h * 0.3 * start);
          offsetInto(b.b, point, forward, h * 0.3 * end);
          b.radius = h * (0.015 + 0.085 * (start + end) / 2); b.softness = h * 0.025;
          copyInto(b.direction, forward); b.strength = count === 1 ? 14 : 7;
        }
        break;
      }
      case 'etincelle': {
        const b = this.next('outil-etincelle', point);
        b.kind = 'heat'; b.radius = h * 0.03; b.softness = h * 0.02; b.heat = 1.2;
        break;
      }
      case 'gaz': {
        const b = this.next('outil-gaz', point);
        b.radius = h * 0.04; b.softness = h * 0.025; b.fuelRate = 18; b.heat = 0;
        b.speed = h * 0.35; b.velocityResponse = 8; copyInto(b.direction, forward); b.flicker = 0;
        break;
      }
      case 'explosion': {
        const b = this.next('outil-explosion-chaud', point);
        b.radius = h * 0.065; b.softness = h * 0.03; b.fuelRate = 20; b.heat = 1.15; b.flicker = 0.1;
        const directions = slots >= 5 && slots < 7 ? TETRAHEDRON : AXES;
        const count = slots >= 7 ? 6 : slots >= 5 ? 4 : slots >= 3 ? 2 : 0;
        for (let index = 0; index < count; index += 1) {
          const direction = directions[index];
          const lobe = this.next(BLAST_IDS[index], point);
          lobe.kind = 'force'; offsetInto(lobe.a, point, direction, h * 0.05);
          lobe.radius = h * 0.09; lobe.softness = h * 0.06;
          copyInto(lobe.direction, direction); lobe.strength = h * 12;
        }
        break;
      }
    }
    for (let index = first; index < this.count; index += 1) {
      const b = this.pool[index];
      b.fuelRate *= gain; b.heat *= gain; b.strength *= gain; b.velocityResponse *= gain;
    }
  }
}

/** Integral of an attack/plateau/release envelope, clamped to its lifetime. */
function shotIntegral(time: number, duration: number): number {
  const t = Math.min(duration, Math.max(0, time));
  const attack = Math.min(0.03, duration / 4);
  const release = duration / 2;
  const rise = Math.min(t, attack);
  const fall = Math.max(0, t - (duration - release));
  return rise * rise / (2 * attack) + Math.max(0, Math.min(t, duration - release) - attack)
    + fall - fall * fall / (2 * release);
}

/** A bounded, deterministic session. Owns only CPU envelopes and aim copies. */
export function createToolSession(): ToolSession {
  const held: HeldEffect[] = CONTINUOUS.map(() => ({ aim: createAim(), level: 0 }));
  const shots: ShotEffect[] = [
    { tool: 'explosion', aim: createAim(), age: TOOL_SESSION_TIMING.explosion },
    { tool: 'etincelle', aim: createAim(), age: TOOL_SESSION_TIMING.etincelle },
  ];
  const buffer = new ToolBrushBuffer();
  let pressed: ToolId = 'none';
  const updateReused = (dt: number, input: ToolSessionInput): readonly FlameBrush[] => {
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Pas de temps fini et positif ou nul requis.');
    checkAim(input);
    buffer.clear();
    if (dt === 0) return buffer.finish();
    const room = slotCount(input.room);
    const tool = input.active ? input.tool : 'none';
    if (tool !== pressed && (tool === 'explosion' || tool === 'etincelle')) {
      if (shots[0].tool !== tool) {
        const previous = shots[0]; shots[0] = shots[1]; shots[1] = previous;
      }
      captureAim(shots[0].aim, input);
      shots[0].age = 0;
    }
    pressed = tool;
    for (let i = 0; i < shots.length; i += 1) {
      const shot = shots[i];
      const duration = TOOL_SESSION_TIMING[shot.tool];
      if (shot.age >= duration - 1e-12) continue;
      const end = Math.min(duration, shot.age + dt);
      buffer.append(shot.tool, shot.aim, (shotIntegral(end, duration) - shotIntegral(shot.age, duration)) / dt, room - buffer.length);
      shot.age = end;
    }
    // Held tool first, followed by a fixed order of fading tools.
    const activeIndex = CONTINUOUS.indexOf(tool as ContinuousTool);
    for (let order = -1; order < CONTINUOUS.length; order += 1) {
      const index = order === -1 ? activeIndex : order;
      if (index < 0 || (order >= 0 && index === activeIndex)) continue;
      const id = CONTINUOUS[index];
      const active = id === tool;
      const state = held[index];
      if (active) {
        captureAim(state.aim, input);
      }
      if (!active && state.level === 0) continue;
      const target = active ? 1 : 0;
      const duration = active ? TOOL_SESSION_TIMING.attack : TOOL_SESSION_TIMING.release;
      const movingTime = Math.min(dt, Math.abs(target - state.level) * duration);
      const end = active ? Math.min(1, state.level + dt / duration) : Math.max(0, state.level - dt / duration);
      const gain = ((state.level + end) * 0.5 * movingTime + target * (dt - movingTime)) / dt;
      buffer.append(id, state.aim, gain, room - buffer.length);
      state.level = end;
    }
    return buffer.finish();
  };
  return {
    updateReused,
    update(dt, input) {
      return updateReused(dt, input).map((brush) => ({
        ...brush, a: [...brush.a], b: [...brush.b], direction: [...brush.direction],
      }));
    },
  };
}
