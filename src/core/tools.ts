/**
 * Flame Core v2 tools: pure CPU descriptions of visual effects, no DOM/GPU.
 *
 * API (world units, seconds of simulated time):
 *   createToolBrushes(tool, aim, room = 1) returns a stateless held sample.
 *     The default preserves the original single-slot API. Pass more room for
 *     the radial blast; this helper has no duration.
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
 * The watering can wets one vertical capsule at the aim point until empty.
 * The radial force is a spherical-lobe approximation: six balanced axis
 * lobes with >= 7 slots, four tetrahedral lobes with >= 5, two opposite
 * lobes with >= 3 (axial fallback). One slot always reserves the hot puff;
 * with < 3 slots only that puff remains. No analytic cone/radial GPU kernel.
 * Gas has zero pilot heat: ignition uses the core's existing heat gate.
 * Invalid dt, aim or domain height throws before changing session state;
 * a zero camera direction falls back to [0, 0, -1]. All effects are visual.
 */
import { DEFAULT_BRUSH, MAX_BRUSHES, brushSignedDistance, createBrush, type FlameBrush, type Vec3 } from './sim/emitters.ts';
import type { SolidShape } from './sim/solids.ts';

/** Watering can capsule, as fractions of the domain height (C170: the aim preview uses the same radius). */
export const WATER_BRUSH = { radius: 0.087, softness: 0.035, rise: 0.065 } as const;

/** `porte` (C66) is the carried flamethrower of first-person recipes; it is not in TOOLS. */
export type ToolId = 'none' | 'lance' | 'souffle' | 'eau' | 'etincelle' | 'explosion' | 'gaz' | 'porte';

export const TOOLS: readonly { id: ToolId; label: string; hint: string }[] = [
  { id: 'none', label: 'Orbite', hint: 'Tourner autour de la scène.' },
  { id: 'lance', label: 'Lance-flammes', hint: 'Maintenir pour projeter du combustible enflammé visuel.' },
  { id: 'souffle', label: 'Souffle', hint: 'Pousser les flammes et la fumée. Viser les braises rouges du brasier pour les raviver.' },
  { id: 'eau', label: 'Arrosoir', hint: 'Maintenir pour arroser en pluie. Relâcher pour remplir l’arrosoir.' },
  { id: 'etincelle', label: 'Étincelle', hint: 'Allumer visuellement un combustible froid.' },
  { id: 'explosion', label: 'Explosion', hint: 'Une bouffée chaude et un souffle radial visuels par appui.' },
  { id: 'gaz', label: 'Gaz', hint: 'Fuite froide visuelle à allumer avec une flamme ou une étincelle.' },
];

export interface ToolInput {
  readonly radiusScale?: number;
  /**
   * C171.3b: share (0 < s ≤ 1) of the radius and softness kept by the cooling
   * of the watering can, on top of `radiusScale`. Set by the core on a log that
   * keeps a water trace; never a user setting.
   */
  readonly waterQuench?: number;
  /** Aimed world point inside the domain; the watering can lands here. */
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
interface MutableAim { radiusScale?: number; waterQuench?: number; point: MutableVec3; cameraForward: MutableVec3; domainHeight: number }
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
  if (input.radiusScale !== undefined && !(input.radiusScale >= 0.5 && input.radiusScale <= 2)) {
    throw new RangeError('Rayon d’action hors limites.');
  }
  if (input.waterQuench !== undefined && !(input.waterQuench > 0 && input.waterQuench <= 1)) {
    throw new RangeError('Refroidissement de l’eau hors limites.');
  }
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
  out.radiusScale = input.radiusScale;
  out.waterQuench = input.waterQuench;
}

const AXES: readonly Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const TETRAHEDRON: readonly Vec3[] = ([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]] satisfies MutableVec3[]).map((v) => {
  normaliseInto(v, v[0], v[1], v[2]);
  return v;
});
const WATERING_SECONDS = 3.2;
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
        const b = this.next('outil-eau', point);
        b.kind = 'quench'; b.shape = 'capsule';
        copyInto(b.b,point);
        b.b[1] += h * WATER_BRUSH.rise;
        const quench = input.waterQuench ?? 1;
        b.radius = h * WATER_BRUSH.radius * quench; b.softness = h * WATER_BRUSH.softness * quench;
        copyInto(b.direction,forward);
        b.strength = 14;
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
      const scale = input.radiusScale ?? 1;
      b.radius *= scale; b.softness *= scale;
      b.fuelRate *= gain; b.heat *= gain; b.strength *= gain; b.velocityResponse *= gain;
    }
  }
}

/**
 * C216: what the tools of a step sound like. Air and water from 0 to 1, from the strength the session
 * gives them: they swell and fade with it, and a can that runs out falls silent. A spark counts once.
 */
export function createToolEar() {
  let sparking = false;
  return (fx: { sparks?: number; breath?: number; pour?: number }, brushes: readonly FlameBrush[], domainHeight: number): void => {
    let breath = 0, pour = 0, spark = false;
    for (const b of brushes) {
      if (!b.enabled) continue;
      if (b.id === 'outil-souffle') breath = Math.min(1, Math.max(0, b.strength) / (domainHeight * 25));
      else if (b.id === 'outil-eau') pour = Math.min(1, Math.max(0, b.strength) / 14);
      else if (b.id === 'outil-etincelle') spark = true;
    }
    fx.breath = breath; fx.pour = pour;
    if (spark && !sparking) fx.sparks = (fx.sparks ?? 0) + 1;
    sparking = spark;
  };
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
  let waterRemaining = WATERING_SECONDS;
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
    if (tool !== 'eau') waterRemaining = WATERING_SECONDS;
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
      if (id === 'eau' && active) {
        const available = Math.min(dt, waterRemaining);
        const fullness = Math.min(1, waterRemaining / 0.35);
        buffer.append(id, state.aim, gain * fullness * available / dt, room - buffer.length);
        waterRemaining -= available;
        if (waterRemaining === 0) { state.level = 0; continue; }
      } else buffer.append(id, state.aim, gain, room - buffer.length);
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

// -----------------------------------------------------------------------------
// C66 first-person view and carried flamethrower. Pure CPU, no DOM/GPU.
//
// The view lives inside the domain: an eye (world), a heading and a pitch.
// moveEye() walks the eye on the horizontal plane and never lets the body
// (three spheres down from the eye) enter a recipe solid or leave the domain.
// The carried tool is a fixed point of the camera frame (the nozzle); its jet
// is a cold fuel capsule along the aim, swept back to the previous step's
// nozzle, lit only by a small heat brush at the nozzle (the pilot). Two brush
// slots at most. All effects are visual: no gravity on the jet (the fuel is a
// gas field, not a liquid) and nothing sticks to the walls.
// -----------------------------------------------------------------------------

export const CARRIED_TOOL: { readonly id: 'porte'; readonly label: string; readonly hint: string } = {
  id: 'porte', label: 'Lance porté',
  hint: 'Maintenir pour projeter un gaz froid visuel qui s’allume à la veilleuse de la buse.',
};

/** C251: the same tool where the recipe puts a real weapon in the hands (`stream`): it throws a burning liquid. */
export const HANDHELD_TOOL: typeof CARRIED_TOOL = { id: 'porte', label: 'Lance en main', hint: 'Maintenir pour tirer, bouger pour balayer.' };

export interface FirstPersonParams {
  /** Body radius (m) kept clear of solids and of the domain sides. */
  readonly radius: number;
  /** Walking speed (m/s). */
  readonly walkSpeed: number;
  /** Keyboard turn rate (rad/s). */
  readonly turnRate: number;
  /** Largest pointer yaw offset from the heading (rad). */
  readonly lookYaw: number;
  /** Largest pitch, up or down (rad). */
  readonly lookPitch: number;
}

export interface FirstPersonSpace {
  readonly min: Vec3;
  readonly max: Vec3;
  readonly params: FirstPersonParams;
  /** One probe per recipe solid, built once (same signed distances as the mask). */
  readonly probes: readonly FlameBrush[];
}

/** Heights below the eye (m) whose spheres make up the body; the lowest stops at the knee. */
const BODY_DROPS = [0, 0.55, 1.1] as const;

export function createFirstPersonSpace(
  bounds: { readonly min: Vec3; readonly max: Vec3 }, solids: readonly SolidShape[], params: FirstPersonParams,
): FirstPersonSpace {
  if (!(params.radius > 0) || !Number.isFinite(params.radius)) throw new RangeError('Rayon de vue subjective fini et positif requis.');
  return {
    min: [bounds.min[0], bounds.min[1], bounds.min[2]],
    max: [bounds.max[0], bounds.max[1], bounds.max[2]],
    params,
    probes: solids.map((solid, index) => createBrush(`vue-solide-${index}`, { shape: solid.shape, a: solid.a, b: solid.b, radius: solid.radius })),
  };
}

/** Signed distance from `p` to the nearest solid or domain face (positive inside the free space). */
export function pointClearance(space: FirstPersonSpace, p: Vec3): number {
  let d = Math.min(
    p[0] - space.min[0], space.max[0] - p[0],
    p[1] - space.min[1], space.max[1] - p[1],
    p[2] - space.min[2], space.max[2] - p[2],
  );
  for (let i = 0; i < space.probes.length; i += 1) d = Math.min(d, brushSignedDistance(space.probes[i], p));
  return d;
}

const bodyPoint: MutableVec3 = [0, 0, 0];
/** Smallest clearance of the body spheres below the eye (floor excluded, the body stands on it). */
export function eyeClearance(space: FirstPersonSpace, eye: Vec3): number {
  let d = Infinity;
  for (let i = 0; i < BODY_DROPS.length; i += 1) {
    bodyPoint[0] = eye[0];
    bodyPoint[1] = Math.max(space.min[1] + space.params.radius, eye[1] - BODY_DROPS[i]);
    bodyPoint[2] = eye[2];
    d = Math.min(d, pointClearance(space, bodyPoint));
  }
  return d;
}

const trial: MutableVec3 = [0, 0, 0];
function tryEye(space: FirstPersonSpace, eye: MutableVec3, dx: number, dz: number): boolean {
  trial[0] = eye[0] + dx; trial[1] = eye[1]; trial[2] = eye[2] + dz;
  const after = eyeClearance(space, trial);
  // An eye that starts too close may only move away from the obstacle.
  if (after < space.params.radius && after <= eyeClearance(space, eye)) return false;
  eye[0] = trial[0]; eye[2] = trial[2];
  return true;
}

/**
 * Walk the eye by (dx, dz) in place, in sub-moves of at most a quarter radius
 * so a thin wall cannot be skipped. A blocked sub-move slides along x, then z.
 * Height never changes. Non-finite moves are refused before any change.
 */
export function moveEye(space: FirstPersonSpace, eye: MutableVec3, dx: number, dz: number): void {
  if (!Number.isFinite(dx) || !Number.isFinite(dz)) throw new RangeError('Déplacement de vue fini requis.');
  const length = Math.hypot(dx, dz);
  if (length === 0) return;
  const count = Math.min(64, Math.ceil(length / (space.params.radius / 4)));
  const sx = dx / count, sz = dz / count;
  for (let i = 0; i < count; i += 1) {
    if (tryEye(space, eye, sx, sz)) continue;
    if (!tryEye(space, eye, sx, 0)) tryEye(space, eye, 0, sz);
  }
}

/** View basis for a heading (about +y, 0 = +x) and a pitch; right-handed, up close to +y. */
export function viewBasis(yaw: number, pitch: number, forward: MutableVec3, right: MutableVec3, up: MutableVec3): void {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  forward[0] = cp * cy; forward[1] = sp; forward[2] = cp * sy;
  right[0] = -sy; right[1] = 0; right[2] = cy;
  // up = right × forward
  up[0] = right[1] * forward[2] - right[2] * forward[1];
  up[1] = right[2] * forward[0] - right[0] * forward[2];
  up[2] = right[0] * forward[1] - right[1] * forward[0];
}

export interface CarriedParams {
  /** Nozzle tip in the camera frame (m): right, up, forward. */
  readonly nozzle: Vec3;
  /** The jet crosses the view axis this far ahead of the eye (m). */
  readonly convergence: number;
  /** Emission capsule length (m), radius and edge. */
  readonly jetLength: number;
  readonly jetRadius: number;
  readonly jetSoftness: number;
  /** Exit speed (m/s) and velocity response (1/s). */
  readonly speed: number;
  readonly velocityResponse: number;
  /** Full fuel rate (fuel units / s per unit weight); the jet heat is always 0. */
  readonly fuelRate: number;
  readonly flicker: number;
  /** Trigger ramp to full rate and release (s). */
  readonly ramp: number;
  readonly release: number;
  /** Seconds of full jet in a full tank, seconds to refill it, refill level that ends a dry tank. */
  readonly tankSeconds: number;
  readonly refillSeconds: number;
  readonly resume: number;
  /** Pilot heat brush at the nozzle tip. */
  readonly pilotRadius: number;
  readonly pilotSoftness: number;
  readonly pilotHeat: number;
  /** Longest swept segment (m); beyond it (teleport) the capsule restarts at the nozzle. */
  readonly maxSweep: number;
  /** The CPU fire light sits this far along the aim from the nozzle (m), stopped `lightMargin` before a solid. */
  readonly lightReach: number;
  readonly lightMargin: number;
  /** Nozzle tip closer than this to a solid or a domain face: no jet, no pilot (m). */
  readonly clearance: number;
}

/** Settings retained in C66 for the corridor (grid M, 4.06 cm cells). Visual tuning only. */
export const CARRIED: CarriedParams = {
  nozzle: [0.17, -0.2, 0.4],
  convergence: 3,
  jetLength: 0.3,
  jetRadius: 0.05,
  jetSoftness: 0.04,
  speed: 18,
  velocityResponse: 40,
  fuelRate: 60,
  flicker: 0.25,
  ramp: 0.3,
  release: 0.1,
  tankSeconds: 12,
  refillSeconds: 6,
  resume: 0.25,
  pilotRadius: 0.035,
  pilotSoftness: 0.03,
  pilotHeat: 1,
  maxSweep: 0.5,
  lightReach: 1.6,
  lightMargin: 0.2,
  clearance: 0.04,
};

export interface CarriedFrame {
  readonly eye: Vec3;
  readonly forward: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
}

export interface CarriedInput extends CarriedFrame {
  /** Trigger held. */
  readonly trigger: boolean;
  /** Pilot lit (the user can turn it off: the gas then leaves cold, as expected). */
  readonly pilot: boolean;
  /** Free slots for the carried tool (at most two are used). */
  readonly room: number;
}

export interface CarriedState {
  /** Visual tank 0…1. */
  tank: number;
  /** Trigger envelope 0…1 at the end of the last step. */
  level: number;
  /** Emptied tank: no jet until it refills to `resume`, trigger released. */
  dry: boolean;
  /** Pilot brush emitted on the last step. */
  pilot: boolean;
  /** Nozzle inside or against a solid on the last step: no jet, no pilot. */
  blocked: boolean;
  /** Jet brush emitted on the last step. */
  firing: boolean;
  /** Mean fuel rate of the last step (fuel units / s per unit weight). */
  fuelRate: number;
  readonly nozzle: MutableVec3;
  readonly aim: MutableVec3;
  readonly light: MutableVec3;
}

export interface CarriedSession {
  /** Live state, updated in place by each step. */
  readonly state: Readonly<CarriedState>;
  /** The owned jet slot: a light estimate may recognise it by identity. */
  readonly jet: FlameBrush;
  /** Borrowed view (pilot first, then jet), invalidated by the next update. dt = 0 returns []. */
  update(dt: number, input: CarriedInput): readonly FlameBrush[];
  /** Full tank, trigger at rest, no sweep history. */
  reset(): void;
}

/** Nozzle tip in world space for a camera frame. */
export function carriedNozzle(out: MutableVec3, frame: CarriedFrame, params: CarriedParams = CARRIED): MutableVec3 {
  const [r, u, f] = params.nozzle;
  for (let axis = 0; axis < 3; axis += 1) {
    out[axis] = frame.eye[axis] + r * frame.right[axis] + u * frame.up[axis] + f * frame.forward[axis];
  }
  return out;
}

/** Unit aim from the nozzle to the point `convergence` metres ahead of the eye. */
export function carriedAim(out: MutableVec3, frame: CarriedFrame, nozzle: Vec3, params: CarriedParams = CARRIED): MutableVec3 {
  normaliseInto(out,
    frame.eye[0] + params.convergence * frame.forward[0] - nozzle[0],
    frame.eye[1] + params.convergence * frame.forward[1] - nozzle[1],
    frame.eye[2] + params.convergence * frame.forward[2] - nozzle[2]);
  return out;
}

function checkFrame(frame: CarriedFrame): void {
  // Unrolled: no array per step.
  for (let i = 0; i < 3; i += 1) {
    if (!worldValue(frame.eye[i]) || !worldValue(frame.forward[i]) || !worldValue(frame.right[i]) || !worldValue(frame.up[i])) {
      throw new RangeError('Repère de caméra fini requis.');
    }
  }
}

/** A bounded carried flamethrower. `space` (optional) blocks a nozzle buried in a wall. */
export function createCarriedSession(space: FirstPersonSpace | null = null, params: CarriedParams = CARRIED): CarriedSession {
  const state: CarriedState = {
    tank: 1, level: 0, dry: false, pilot: false, blocked: false, firing: false, fuelRate: 0,
    nozzle: [0, 0, 0], aim: [1, 0, 0], light: [0, 0, 0],
  };
  const make = (id: string): MutableBrush => ({ ...DEFAULT_BRUSH, id, a: [0, 0, 0], b: [0, 0, 0], direction: [0, 1, 0] });
  const jet = make('porte-jet');
  jet.kind = 'fuel'; jet.shape = 'capsule'; jet.radius = params.jetRadius; jet.softness = params.jetSoftness;
  jet.heat = 0; jet.strength = 0; jet.flicker = params.flicker; jet.speed = params.speed;
  const pilot = make('porte-veilleuse');
  pilot.kind = 'heat'; pilot.shape = 'sphere'; pilot.radius = params.pilotRadius; pilot.softness = params.pilotSoftness;
  pilot.heat = params.pilotHeat; pilot.fuelRate = 0; pilot.strength = 0; pilot.speed = 0; pilot.velocityResponse = 0; pilot.flicker = 0;
  const out: FlameBrush[] = [];
  const previous: MutableVec3 = [0, 0, 0];
  let swept = false;
  const reset = () => {
    state.tank = 1; state.level = 0; state.dry = false; state.pilot = false; state.blocked = false;
    state.firing = false; state.fuelRate = 0; swept = false; out.length = 0;
  };
  return {
    state,
    jet,
    reset,
    update(dt, input) {
      if (!Number.isFinite(dt) || dt < 0) throw new RangeError('Pas de temps fini et positif ou nul requis.');
      checkFrame(input);
      out.length = 0;
      if (dt === 0) return out;
      const room = slotCount(input.room);
      const nozzle = carriedNozzle(state.nozzle, input, params);
      const aim = carriedAim(state.aim, input, nozzle, params);
      const blocked = space !== null && pointClearance(space, nozzle) < params.clearance;
      // Trigger envelope: linear ramp over `ramp`, release over `release`, averaged over dt.
      const target = input.trigger && !state.dry && !blocked ? 1 : 0;
      const rising = target > state.level;
      const duration = rising ? params.ramp : params.release;
      const movingTime = Math.min(dt, Math.abs(target - state.level) * duration);
      const end = rising ? Math.min(1, state.level + dt / duration)
        : target < state.level ? Math.max(0, state.level - dt / duration) : state.level;
      // A buried nozzle cuts the jet at once (no release tail inside a wall).
      const gain = blocked ? 0 : ((state.level + end) * 0.5 * movingTime + target * (dt - movingTime)) / dt;
      state.level = blocked ? 0 : end;
      if (gain > 0) {
        state.tank = Math.max(0, state.tank - gain * dt / params.tankSeconds);
        if (state.tank === 0) state.dry = true;
      } else if (!input.trigger) {
        state.tank = Math.min(1, state.tank + dt / params.refillSeconds);
        if (state.dry && state.tank >= params.resume) state.dry = false;
      }
      state.blocked = blocked;
      state.pilot = input.pilot && !blocked && room >= 1;
      if (state.pilot) {
        copyInto(pilot.a, nozzle);
        out.push(pilot);
      }
      state.firing = gain > 0 && room - out.length >= 1;
      state.fuelRate = state.firing ? params.fuelRate * gain : 0;
      if (state.firing) {
        // Swept capsule: from the previous step's nozzle to the end of this step's emission zone.
        const jump = Math.hypot(nozzle[0] - previous[0], nozzle[1] - previous[1], nozzle[2] - previous[2]);
        copyInto(jet.a, swept && jump <= params.maxSweep ? previous : nozzle);
        offsetInto(jet.b, nozzle, aim, params.jetLength);
        copyInto(jet.direction, aim);
        jet.fuelRate = state.fuelRate;
        jet.velocityResponse = params.velocityResponse * gain;
        out.push(jet);
      }
      // The light stays in front of the first solid along the aim (a wall is lit from the jet's side).
      let reach = params.lightReach;
      if (space !== null) {
        for (let s = 0.1; s <= params.lightReach + 1e-9; s += 0.1) {
          offsetInto(state.light, nozzle, aim, s);
          if (pointClearance(space, state.light) < params.lightMargin) { reach = Math.max(0, s - params.lightMargin); break; }
        }
      }
      offsetInto(state.light, nozzle, aim, reach);
      copyInto(previous, nozzle);
      swept = true;
      return out;
    },
  };
}
