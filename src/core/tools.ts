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
 *
 * Continuous tools ramp up in 0.08 s and down in 0.16 s. Explosion (0.3 s)
 * and spark (0.12 s) fire on press/tool-change edges, keep their captured
 * aim after release, and do not repeat while held. A new shot of the same
 * kind replaces the old one. Envelopes are averaged over dt, including the
 * last partial interval. Inputs/returned brushes never alias session state.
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
import { MAX_BRUSHES, createBrush, type FlameBrush, type Vec3 } from './sim/emitters.ts';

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
interface HeldEffect { aim: ToolInput; level: number }
interface ShotEffect { tool: ShotTool; aim: ToolInput; age: number }

const slotCount = (room: number) => Number.isFinite(room) ? Math.max(0, Math.min(MAX_BRUSHES, Math.floor(room))) : 0;
const offset = (p: Vec3, d: Vec3, length: number): Vec3 => [p[0] + d[0] * length, p[1] + d[1] * length, p[2] + d[2] * length];

function normalised(v: Vec3): Vec3 {
  const scale = Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2]));
  if (scale === 0) return [0, 0, -1];
  const scaled: Vec3 = [v[0] / scale, v[1] / scale, v[2] / scale];
  const length = Math.hypot(...scaled);
  return [scaled[0] / length, scaled[1] / length, scaled[2] / length];
}

function checkAim(input: ToolInput): void {
  // Leave ample arithmetic headroom for world offsets and packed Float32 rates.
  const worldValues = [...input.point, input.domainHeight];
  if (input.domainHeight <= 0 || !worldValues.every((v) => Number.isFinite(v) && Number.isFinite(Math.fround(v * 128)))
    || !input.cameraForward.every(Number.isFinite)) {
    throw new RangeError('Visée et hauteur de domaine finies et représentables requises.');
  }
}

function captureAim(input: ToolInput): ToolInput {
  return { point: [...input.point], cameraForward: normalised(input.cameraForward), domainHeight: input.domainHeight };
}

const AXES: readonly Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const TETRAHEDRON: readonly Vec3[] = ([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]] satisfies Vec3[]).map(normalised);

/** Stateless sample; use a session for ramps, press edges and finite shots. */
export function createToolBrushes(tool: ToolId, input: ToolInput, room = 1): FlameBrush[] {
  checkAim(input);
  const slots = slotCount(room);
  if (slots === 0) return [];
  const h = input.domainHeight;
  const forward = normalised(input.cameraForward);
  const [fx, fy, fz] = forward;
  const point: Vec3 = [...input.point];
  switch (tool) {
    case 'lance':
      return [createBrush('outil-lance', {
        kind: 'fuel', shape: 'sphere', a: point, radius: h * 0.025, softness: h * 0.02,
        fuelRate: 60, heat: 1, speed: h * 2.5, velocityResponse: 30,
        direction: normalised([fx, Math.max(fy, 0) + 0.1, fz]), flicker: 0.3,
      })];
    case 'souffle':
      return [createBrush('outil-souffle', {
        kind: 'force', shape: 'sphere', a: point, radius: h * 0.12, softness: h * 0.08,
        strength: h * 25, direction: normalised([fx, 0.15, fz]),
      })];
    case 'eau': {
      const count = Math.min(4, slots);
      return Array.from({ length: count }, (_, index) => {
        const start = index / count;
        const end = (index + 1) / count;
        return createBrush(index === 0 ? 'outil-eau' : `outil-eau-${index}`, {
          kind: 'quench', shape: 'capsule',
          a: offset(point, forward, h * 0.3 * start), b: offset(point, forward, h * 0.3 * end),
          radius: h * (0.015 + 0.085 * (start + end) / 2), softness: h * 0.025,
          direction: [...forward], strength: count === 1 ? 14 : 7,
        });
      });
    }
    case 'etincelle':
      return [createBrush('outil-etincelle', {
        kind: 'heat', shape: 'sphere', a: point, radius: h * 0.03, softness: h * 0.02, heat: 1.2,
      })];
    case 'gaz':
      return [createBrush('outil-gaz', {
        kind: 'fuel', shape: 'sphere', a: point, radius: h * 0.04, softness: h * 0.025,
        fuelRate: 18, heat: 0, speed: h * 0.35, velocityResponse: 8, direction: forward, flicker: 0,
      })];
    case 'explosion': {
      // Compact visual shot: dose and radial impulse are tuned together so
      // the puff remains legible without being flung across the whole domain.
      const brushes = [createBrush('outil-explosion-chaud', {
        kind: 'fuel', shape: 'sphere', a: point, radius: h * 0.065, softness: h * 0.03,
        fuelRate: 20, heat: 1.15, flicker: 0.1,
      })];
      const directions = slots >= 7 ? AXES : slots >= 5 ? TETRAHEDRON : slots >= 3 ? AXES.slice(0, 2) : [];
      for (const [index, direction] of directions.entries()) {
        brushes.push(createBrush(`outil-explosion-force-${index}`, {
          kind: 'force', shape: 'sphere', a: offset(point, direction, h * 0.05),
          radius: h * 0.09, softness: h * 0.06, direction: [...direction], strength: h * 12,
        }));
      }
      return brushes;
    }
    default:
      return [];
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

function scaleBrush(brush: FlameBrush, gain: number): FlameBrush {
  return { ...brush, fuelRate: brush.fuelRate * gain, heat: brush.heat * gain,
    strength: brush.strength * gain, velocityResponse: brush.velocityResponse * gain };
}

/** A bounded, deterministic session. Owns only CPU envelopes and aim copies. */
export function createToolSession(): ToolSession {
  const held = new Map<ContinuousTool, HeldEffect>();
  let shots: ShotEffect[] = [];
  let pressed: ToolId = 'none';
  return {
    update(dt, input) {
      if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Pas de temps fini et positif ou nul requis.');
      checkAim(input);
      if (dt === 0) return [];
      const room = slotCount(input.room);
      const tool = input.active ? input.tool : 'none';
      if (tool !== pressed && (tool === 'explosion' || tool === 'etincelle')) {
        shots = shots.filter((shot) => shot.tool !== tool);
        shots.unshift({ tool, aim: captureAim(input), age: 0 });
      }
      pressed = tool;
      const out: FlameBrush[] = [];
      const append = (id: ToolId, aim: ToolInput, gain: number) => {
        if (gain > 0 && out.length < room) {
          out.push(...createToolBrushes(id, aim, room - out.length).map((brush) => scaleBrush(brush, gain)));
        }
      };
      for (const shot of shots) {
        const duration = TOOL_SESSION_TIMING[shot.tool];
        const end = Math.min(duration, shot.age + dt);
        append(shot.tool, shot.aim, (shotIntegral(end, duration) - shotIntegral(shot.age, duration)) / dt);
        shot.age = end;
      }
      shots = shots.filter((shot) => shot.age < TOOL_SESSION_TIMING[shot.tool] - 1e-12);
      // Held tool first, followed by a fixed order of fading tools.
      const order = [...CONTINUOUS].sort((a, b) => Number(b === tool) - Number(a === tool));
      for (const id of order) {
        const active = id === tool;
        let state = held.get(id);
        if (active) {
          state ??= { aim: captureAim(input), level: 0 };
          state.aim = captureAim(input);
          held.set(id, state);
        }
        if (!state) continue;
        const target = active ? 1 : 0;
        const duration = active ? TOOL_SESSION_TIMING.attack : TOOL_SESSION_TIMING.release;
        const movingTime = Math.min(dt, Math.abs(target - state.level) * duration);
        const end = active ? Math.min(1, state.level + dt / duration) : Math.max(0, state.level - dt / duration);
        const gain = ((state.level + end) * 0.5 * movingTime + target * (dt - movingTime)) / dt;
        append(id, state.aim, gain);
        state.level = end;
        if (end === 0) held.delete(id);
      }
      return out;
    },
  };
}
