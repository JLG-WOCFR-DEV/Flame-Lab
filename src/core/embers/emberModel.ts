/**
 * Embers (C77): pure CPU formulas, mirrored by the compute and vertex stages of
 * FlameEmbers.ts. Keep both in lockstep.
 *
 * Visual effect only: births, motion, cooling and colours validate no real
 * ember. An ember never acts on the gas, the smoke or the wood.
 *
 * State of one slot (RGBA32F, two texels, full state in each ping-pong texture):
 *   slice 0  position (m, world), age (s; < 0 = dead)
 *   slice 1  velocity (m/s), temperature (K)
 *
 * One fixed step:
 *   1. slots of the birth window (ring, `birthWindow`) draw up to EMBER_ATTEMPTS
 *      candidates from a hash of (slot, step) and keep the first accepted one;
 *   2. the other living slots age, follow the gas (relaxation, slow fall,
 *      flutter from the noise volume), stop on solids and cool;
 *   3. too old or too cold is dead.
 * The ring is long enough for the longest life: a birth never replaces a living
 * ember. Everything depends on the step index only: reset() replays the same.
 */
import { BLACKBODY_TEMPERATURE_MIN_K } from '../../shared/blackbody.ts';
import { BRUSH_SHAPE_CODE, MAX_BRUSHES, estimateBrushPower, type FlameBrush, type Vec3 } from '../sim/emitters.ts';
import { smoothstep } from '../sim/stabilizers.ts';

export interface EmberParams {
  /** Candidate births per simulated second; 0 = no embers, no pass. */
  rate: number;
  /** Share of candidates drawn in the burning wood, when the recipe has some (0–1). */
  woodShare: number;
  /** Local reaction rate that starts / surely accepts a brush candidate. */
  reactionMin: number;
  reactionFull: number;
  /** Pyrolysis rate per face above which a wood cell throws embers. */
  woodEmission: number;
  /** Gas heat required where a wood candidate appears. */
  woodHeat: number;
  /** Life bounds (s), drawn per slot. */
  lifeMin: number;
  lifeMax: number;
  /** Birth temperature bounds (K). */
  heatMin: number;
  heatMax: number;
  /** Cooling rate toward `ambient` (1/s) and the share removed inside hot gas. */
  cooling: number;
  shelter: number;
  ambient: number;
  /** Relaxation toward the gas velocity (1/s), terminal fall (m/s), noise acceleration (m/s²). */
  response: number;
  fall: number;
  flutter: number;
  flutterScale: number;
  /** Launch speed (m/s). */
  kick: number;
  /** Drawn radius (m), before the 0.45–1.55 factor drawn per slot (small ones more common). */
  radius: number;
  /** HDR radiance at `heatMax`. */
  intensity: number;
  /** Exposure time of the drawn streak (s). */
  shutter: number;
}

export const DEFAULT_EMBERS: EmberParams = {
  rate: 0,
  woodShare: 0.85,
  reactionMin: 0.3,
  reactionFull: 2,
  woodEmission: 0.001,
  woodHeat: 0.3,
  lifeMin: 0.9,
  lifeMax: 2.8,
  heatMin: 1350,
  heatMax: 1750,
  cooling: 0.45,
  shelter: 0.85,
  ambient: 450,
  response: 7,
  fall: 0.35,
  flutter: 13,
  flutterScale: 1.7,
  kick: 0.7,
  radius: 0.0019,
  intensity: 22,
  shutter: 1 / 150,
};

/** Hard cap: a few thousand embers at most. */
export const MAX_EMBERS = 4096;
export const EMBER_ROW = 64;
export const EMBER_ATTEMPTS = 8;
/** Samples of the soot integral between the box entry and an ember. */
export const EMBER_SMOKE_STEPS = 16;
/** Coldest drawn and living temperature: the first entry of the blackbody table. */
export const EMBER_COLD_K = BLACKBODY_TEMPERATURE_MIN_K;
export const EMBER_MAX_SPEED = 12;
/** Gas influence outside the domain decays over this length (m). */
export const EMBER_OUTSIDE_LENGTH = 0.6;
export const EMBER_FADE_IN = 0.06;
/** The last share of a life fades out. */
export const EMBER_FADE_OUT = 0.35;

/** Validated parameters: an unusable value throws before any GPU allocation. */
export function resolveEmbers(patch: Partial<EmberParams>): EmberParams {
  const params = { ...DEFAULT_EMBERS, ...patch };
  for (const [key, value] of Object.entries(params)) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(`Braises : ${key} invalide (${value}).`);
  }
  if (params.rate > 1000) throw new RangeError(`Braises : débit ${params.rate} au-delà de 1000 par seconde.`);
  if (params.woodShare > 1 || params.shelter > 1) throw new RangeError('Braises : part hors de 0–1.');
  if (params.lifeMin > params.lifeMax || params.heatMin > params.heatMax || params.lifeMax <= 0 || params.lifeMax > 10) throw new RangeError('Braises : bornes de vie ou de température incohérentes.');
  return params;
}

/** Slots: whole workgroups, longer than the longest life, at most MAX_EMBERS. */
export function emberCapacity(params: Pick<EmberParams, 'rate' | 'lifeMax'>): number {
  if (params.rate <= 0) return 0;
  // +4 steps: births of one window land on whole steps, deaths one step late.
  const needed = Math.ceil(params.rate * (params.lifeMax + 4 / 60)) + 1;
  const capacity = Math.ceil(needed / EMBER_ROW) * EMBER_ROW;
  if (capacity > MAX_EMBERS) throw new RangeError(`Braises : ${capacity} emplacements, ${MAX_EMBERS} au plus.`);
  return capacity;
}

/** Ring window [start, start + count) of the slots reborn on step `step`; `span` > 1: a wind that stokes the fire throws more (C248). */
export function birthWindow(step: number, rate: number, dt: number, capacity: number, span = 1): { start: number; count: number } {
  const before = Math.floor(step * rate * dt + 1e-9);
  const after = Math.floor((step + span) * rate * dt + 1e-9);
  return { start: before % capacity, count: Math.min(capacity, after - before) };
}

// --- Hash ------------------------------------------------------------------------

/** PCG permutation of a uint32 (Jarzynski & Olano 2020), same integers in WGSL. */
export function pcg(value: number): number {
  const state = (Math.imul(value >>> 0, 747796405) + 2891336453) >>> 0;
  const word = Math.imul(((state >>> ((state >>> 28) + 4)) ^ state) >>> 0, 277803737) >>> 0;
  return ((word >>> 22) ^ word) >>> 0;
}

/** uint32 → [0, 1), through the f32 conversion of WGSL. */
export function unitFloat(value: number): number {
  return Math.min(Math.fround(value) * 2 ** -32, 1 - 2 ** -24);
}

export function emberSeed(slot: number, step: number): number {
  return pcg((slot + pcg(step)) >>> 0);
}

export function createEmberRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = pcg(state);
    return unitFloat(state);
  };
}

/** Constant per slot: life, fall, size, twinkle phase. */
export interface EmberTraits { life: number; fall: number; size: number; phase: number }
export function emberTraits(slot: number, params: EmberParams): EmberTraits {
  const random = createEmberRandom(pcg((slot + 0x5bd1e995) >>> 0));
  const [a, b, c, d] = [random(), random(), random(), random()];
  return {
    life: params.lifeMin + (params.lifeMax - params.lifeMin) * a * a,
    fall: params.fall * (0.5 + b),
    size: params.radius * (0.45 + 1.1 * c * c * c),
    phase: d,
  };
}

// --- Births ------------------------------------------------------------------------

/** Fuel brushes packed as three vec4 per slot: [a, radius], [b, shape], [cumulative share, softness, 0, 0]. */
export interface EmberSources { readonly data: Float32Array; readonly count: number }
export function packEmberSources(brushes: readonly FlameBrush[]): EmberSources {
  const fuel = brushes.filter((brush) => estimateBrushPower(brush) > 0).slice(0, MAX_BRUSHES);
  const total = fuel.reduce((sum, brush) => sum + estimateBrushPower(brush), 0);
  const data = new Float32Array(fuel.length * 12);
  let cumulative = 0;
  fuel.forEach((brush, index) => {
    cumulative += estimateBrushPower(brush) / total;
    data.set([
      ...brush.a, brush.radius,
      ...(brush.shape === 'sphere' ? brush.a : brush.b), BRUSH_SHAPE_CODE[brush.shape],
      index === fuel.length - 1 ? 1 : cumulative, brush.softness, 0, 0,
    ], index * 12);
  });
  return { data, count: fuel.length };
}

type Tuple = [number, number, number];

/** Unit direction, upper half favoured; `lift` 0 is isotropic. */
export function emberDirection(r0: number, r1: number, lift: number): Tuple {
  const y = r0 * 2 - 1;
  const ring = Math.sqrt(Math.max(0, 1 - y * y));
  const angle = r1 * 2 * Math.PI;
  const d: Tuple = [ring * Math.cos(angle), y + lift, ring * Math.sin(angle)];
  const length = Math.max(1e-6, Math.hypot(...d));
  return [d[0] / length, d[1] / length, d[2] / length];
}

/** Candidate near a fuel brush: `r` are five draws in [0, 1). */
export function brushCandidate(sources: EmberSources, r: readonly number[]): Tuple {
  const { data, count } = sources;
  let slot = 0;
  while (slot < count - 1 && r[0] >= data[slot * 12 + 8]) slot += 1;
  const o = slot * 12;
  const a = data.subarray(o, o + 3), b = data.subarray(o + 4, o + 7);
  const radius = data[o + 3], shape = data[o + 7], softness = data[o + 9];
  const d = emberDirection(r[2], r[3], 0.35);
  if (shape > 1.5) {
    // Box: anywhere in the slab, thrown from its upper half.
    return [a[0] + (r[1] * 2 - 1) * b[0], a[1] + r[4] * (b[1] + radius + softness), a[2] + (r[2] * 2 - 1) * b[2]];
  }
  const distance = radius + softness * (r[4] * 2 - 1);
  const t = shape > 0.5 ? r[1] : 0;
  return [0, 1, 2].map((axis) => a[axis] + (b[axis] - a[axis]) * t + d[axis] * Math.max(0, distance)) as Tuple;
}

export interface WoodSource {
  readonly offset: readonly [number, number, number];
  readonly dims: readonly [number, number, number];
  readonly origin: Vec3;
  readonly h: number;
}

/** Wood cell and the point just outside it: same five draws. */
export function woodCandidate(wood: WoodSource, r: readonly number[]): { cell: Tuple; position: Tuple } {
  const cell = [0, 1, 2].map((axis) => Math.min(wood.dims[axis] - 1, Math.floor(r[axis] * wood.dims[axis]))) as Tuple;
  const d = emberDirection(r[3], r[4], 0.5);
  return {
    cell,
    position: [0, 1, 2].map((axis) => wood.origin[axis] + (wood.offset[axis] + cell[axis] + 0.5) * wood.h + d[axis] * 1.6 * wood.h) as Tuple,
  };
}

/** Fields read by one ember, at a world position (`gas` heat and reaction, `noise` centred on 0). */
export interface EmberFields {
  velocity(p: Vec3): Vec3;
  heat(p: Vec3): number;
  reaction(p: Vec3): number;
  solid(p: Vec3): number;
  noise(p: Vec3): Vec3;
  /** Pyrolysis rate of a wood box cell. */
  wood?(cell: Vec3): number;
}

export interface Ember { position: Tuple; age: number; velocity: Tuple; temperature: number }
export const deadEmber = (): Ember => ({ position: [0, 0, 0], age: -1, velocity: [0, 0, 0], temperature: 0 });

export interface EmberDomain { readonly min: Vec3; readonly size: Vec3 }

/** Accepted birth of `slot` on `step`, or a dead ember. */
export function birthEmber(
  slot: number, step: number, params: EmberParams, sources: EmberSources, wood: WoodSource | null, domain: EmberDomain, fields: EmberFields,
): Ember {
  const random = createEmberRandom(emberSeed(slot, step));
  const pick = random();
  const fromWood = wood !== null && pick < params.woodShare;
  for (let attempt = 0; attempt < EMBER_ATTEMPTS; attempt += 1) {
    const r = [random(), random(), random(), random(), random()];
    const accept = random();
    let position: Tuple, valid: boolean;
    if (fromWood) {
      const candidate = woodCandidate(wood, r);
      position = candidate.position;
      valid = fields.wood!(candidate.cell) > params.woodEmission && fields.heat(position) > params.woodHeat;
    } else {
      if (sources.count === 0) continue;
      position = brushCandidate(sources, r);
      valid = accept < smoothstep(params.reactionMin, params.reactionFull, fields.reaction(position));
    }
    const inside = position.every((value, axis) => value > domain.min[axis] && value < domain.min[axis] + domain.size[axis]);
    if (!valid || !inside || fields.solid(position) > 0.5) continue;
    const gas = fields.velocity(position);
    const d = emberDirection(r[3], r[1], 0.8);
    const speed = params.kick * (0.4 + r[0]);
    return {
      position, age: 0,
      velocity: [0, 1, 2].map((axis) => gas[axis] * 0.6 + d[axis] * speed) as Tuple,
      temperature: params.heatMin + (params.heatMax - params.heatMin) * r[4],
    };
  }
  return deadEmber();
}

/** Distance (m) outside the box; below the floor does not count. */
export function outsideDistance(p: Vec3, domain: EmberDomain): number {
  const beyond = [0, 1, 2].map((axis) => Math.max(0, p[axis] - domain.min[axis] - domain.size[axis], axis === 1 ? 0 : domain.min[axis] - p[axis]));
  return Math.hypot(...beyond);
}

/** One fixed step of a living ember. */
export function stepEmber(ember: Ember, slot: number, params: EmberParams, domain: EmberDomain, fields: EmberFields, dt: number): Ember {
  if (ember.age < 0) return deadEmber();
  const traits = emberTraits(slot, params);
  const p = ember.position;
  const weight = Math.exp(-outsideDistance(p, domain) / EMBER_OUTSIDE_LENGTH);
  const gas = fields.velocity(p);
  const blend = 1 - Math.exp(-params.response * dt);
  const noise = fields.noise([0, 1, 2].map((axis) => p[axis] * params.flutterScale + traits.phase) as Tuple);
  let velocity = [0, 1, 2].map((axis) => {
    const target = gas[axis] * weight - (axis === 1 ? traits.fall : 0);
    return ember.velocity[axis] + (target - ember.velocity[axis]) * blend + noise[axis] * params.flutter * dt;
  }) as Tuple;
  const speed = Math.hypot(...velocity);
  const limit = Math.min(1, EMBER_MAX_SPEED / Math.max(speed, 1e-6));
  velocity = velocity.map((v) => v * limit) as Tuple;
  let position = p.map((value, axis) => value + velocity[axis] * dt) as Tuple;
  let dead = false;
  // The floor and the solids stop an ember; one caught inside a solid is gone.
  if (position[1] < domain.min[1]) { position[1] = domain.min[1]; velocity = [0, 0, 0]; }
  const blocked = (at: Vec3) => outsideDistance(at, domain) <= 0 && fields.solid(at) > 0.5;
  if (blocked(position)) {
    dead = blocked(p);
    position = [...p] as Tuple;
    velocity = [0, 0, 0];
  }
  const sheltered = 1 - params.shelter * smoothstep(0.2, 1, fields.heat(position) * weight);
  const temperature = ember.temperature + (params.ambient - ember.temperature) * (1 - Math.exp(-params.cooling * sheltered * dt));
  const age = ember.age + dt;
  if (dead || age >= traits.life || temperature <= EMBER_COLD_K) return deadEmber();
  return { position, age, velocity, temperature };
}

// --- Drawing -----------------------------------------------------------------------

/** Radiance scale of an ember, without chromaticity nor smoke. */
export function emberRadiance(ember: Pick<Ember, 'age' | 'temperature'>, traits: Pick<EmberTraits, 'life' | 'phase'>, params: EmberParams): number {
  if (ember.age < 0) return 0;
  const t = Math.max(0, (ember.temperature - EMBER_COLD_K) / Math.max(1, params.heatMax - EMBER_COLD_K));
  const fade = smoothstep(0, EMBER_FADE_IN, ember.age) * (1 - smoothstep(traits.life * (1 - EMBER_FADE_OUT), traits.life, ember.age));
  const twinkle = 0.8 + 0.2 * Math.sin(ember.age * (9 + 14 * traits.phase) + traits.phase * 40);
  return params.intensity * t ** 2.2 * fade * twinkle;
}

/**
 * Transmittance of the smoke between the box entry and the ember: midpoint sum
 * of the soot on the view ray, never past the ember nor outside the box.
 */
export function emberTransmittance(
  eye: Vec3, position: Vec3, domain: EmberDomain, soot: (p: Vec3) => number, extinction: number, steps = EMBER_SMOKE_STEPS,
): number {
  const delta = [0, 1, 2].map((axis) => position[axis] - eye[axis]) as Tuple;
  const distance = Math.hypot(...delta);
  if (distance < 1e-6) return 1;
  let near = 0, far = distance;
  for (let axis = 0; axis < 3; axis += 1) {
    const raw = delta[axis] / distance;
    const d = Math.abs(raw) < 1e-6 ? 1e-6 : raw;
    const t0 = (domain.min[axis] - eye[axis]) / d, t1 = (domain.min[axis] + domain.size[axis] - eye[axis]) / d;
    near = Math.max(near, Math.min(t0, t1));
    far = Math.min(far, Math.max(t0, t1));
  }
  const length = Math.max(0, far - near);
  const ds = length / steps;
  let depth = 0;
  for (let i = 0; i < steps; i += 1) {
    const t = near + ds * (i + 0.5);
    depth += Math.max(0, soot([0, 1, 2].map((axis) => eye[axis] + delta[axis] / distance * t) as Tuple)) * ds;
  }
  return Math.exp(-extinction * depth);
}
