/**
 * C67 grimoire: spells made of the solver's four brushes only (fuel, heat,
 * force, quench). No sprite, no particle, no direct field write. All effects
 * are visual: neither a fireball nor a whirl validates a real behaviour, and
 * the colour comes from the black body, never from the spell.
 *
 * A spell is a small score, in the timing format of the C62/C63 show scores
 * (voices, start and held length in beats, attack and release in seconds,
 * whole simulated steps), written in the frame of the aim and played on demand.
 * The tempo is fixed at 60 beats per minute: one beat is one second. A spell
 * leaves on the gesture; no lead applies (the C63 leads belong to the festival).
 *
 * compileSpell() places the score in the world once, at cast time: trajectory
 * and impact are computed on CPU against the floor, the domain faces and the
 * recipe's declared solids, never read back from the GPU. Each compiled voice
 * owns its brush templates and a closed form of the step since the cast, so
 * playing a spell never allocates.
 */
import { MAX_BRUSHES, brushSignedDistance, createBrush, type FlameBrush, type Vec3 } from '../sim/emitters.ts';
import type { SolidShape } from '../sim/solids.ts';
import { PLANE_AXES, type ShowBolasCue, type ShowDomain } from '../show/score.ts';
import { bolasSpin, bolasTurns } from '../show/session.ts';
import { createToolBrushes } from '../tools.ts';

export type SpellId = 'boule' | 'mur' | 'cercle' | 'tourbillon' | 'souffle' | 'etouffement';

/** Tempo of every spell score: one beat per second. */
export const SPELL_BPM = 60;

/**
 * Aim of a spell, world space: the caster (camera or eye) and the aimed point
 * (pickWorld, or any point of the domain). The frame of the aim is the line
 * from `origin` through `point`.
 */
export interface SpellAim {
  readonly origin: Vec3;
  readonly point: Vec3;
}

export interface SpellInfo {
  readonly id: SpellId;
  readonly label: string;
  readonly hint: string;
  /** Brush slots held at the busiest step. */
  readonly slots: number;
  /** Seconds from a cast to the next cast of the same spell. */
  readonly cooldown: number;
}

export const SPELLS: readonly SpellInfo[] = [
  { id: 'boule', label: 'Boule de feu', hint: 'Une poche de gaz enflammé lancée à 8 m/s, qui éclate à l’impact.', slots: 5, cooldown: 1.5 },
  { id: 'mur', label: 'Mur de flammes', hint: 'Un front de flammes au sol, en travers de la visée, tenu 6 s.', slots: 3, cooldown: 8 },
  { id: 'cercle', label: 'Cercle de feu', hint: 'Deux têtes de combustible qui tournent à plat et ferment un anneau.', slots: 2, cooldown: 5 },
  { id: 'tourbillon', label: 'Tourbillon', hint: 'Un foyer au sol et quatre souffles tangents qui le roulent en colonne.', slots: 5, cooldown: 8 },
  { id: 'souffle', label: 'Souffle', hint: 'Un cône court de gaz froid, allumé à la bouche.', slots: 5, cooldown: 3 },
  { id: 'etouffement', label: 'Étouffement', hint: 'Refroidit la flamme visée et la rabat vers le centre ; la fumée reste.', slots: 2, cooldown: 5 },
];

export const spellInfo = (id: SpellId): SpellInfo => {
  const info = SPELLS.find((spell) => spell.id === id);
  if (!info) throw new RangeError(`Sort inconnu : ${String(id)}`);
  return info;
};

/**
 * Settings of the spells (metres, seconds, fuel units). Visual tuning only.
 * Sizes are in metres and shrink to fit the domain; a spell that cannot fit
 * is refused, never truncated.
 */
export const SPELL_SETTINGS = {
  /** Domain faces and spell geometry keep this clearance (m). */
  margin: 0.12,
  /** A caster inside the domain launches this far ahead of the eye (m). */
  launchOffset: 0.6,
  boule: {
    speed: 8, radius: 0.1, softness: 0.06, fuelRate: 40, heat: 1.1, velocityResponse: 20, flicker: 0.3,
    range: 12, attack: 0.05, blastSlots: 5, blastHold: 0.15, blastAttack: 0.03, blastRelease: 0.15,
  },
  mur: {
    length: 2.5, minLength: 0.6, radius: 0.1, softness: 0.06, height: 0.08, fuelRate: 14, heat: 0.9,
    speed: 0.6, velocityResponse: 6, flicker: 0.6, hold: 6, attack: 0.4, release: 0.6,
  },
  cercle: {
    reach: 0.6, minReach: 0.2, height: 0.12, radius: 0.07, softness: 0.04, fuelRate: 30, heat: 0.9, flicker: 0.3,
    turns: 2.5, follow: 0.3, velocityResponse: 8, hold: 4, attack: 0.15, release: 0.3,
  },
  tourbillon: {
    footRadius: 0.15, footSoftness: 0.08, footHeight: 0.1, fuelRate: 16, heat: 0.9, speed: 0.8, velocityResponse: 4, flicker: 0.5,
    lobeReach: 0.35, minReach: 0.2, lobeRadius: 0.22, lobeSoftness: 0.15, lobeBottom: 0.1, lobeTop: 1.4,
    strength: 8, turns: 0.5, hold: 5, attack: 0.5, release: 0.8,
  },
  souffle: {
    length: 1.2, minLength: 0.3, radii: [0.05, 0.1, 0.16], softness: 0.05, fuelRate: 30, speed: 4, velocityResponse: 10, flicker: 0.3,
    forceAhead: 0.5, forceRadius: 0.35, forceSoftness: 0.2, strength: 12,
    igniterRadius: 0.06, igniterSoftness: 0.03, igniterHeat: 1.2, hold: 1.5, attack: 0.1, release: 0.25,
  },
  etouffement: {
    radius: 0.45, softness: 0.2, strength: 10, lift: 0.45, forceRadius: 0.4, forceSoftness: 0.2, pull: 9,
    hold: 2.5, attack: 0.2, release: 0.4,
  },
} as const;

/** CPU geometry of a recipe for spells: the domain box and one probe per declared solid. */
export interface SpellSpace {
  readonly min: Vec3;
  readonly max: Vec3;
  /** Domain height (m): the fireball's blast is the explosion tool of the recipe, sized by it. */
  readonly height: number;
  readonly probes: readonly FlameBrush[];
}

export function createSpellSpace(domain: ShowDomain, solids: readonly SolidShape[]): SpellSpace {
  for (let axis = 0; axis < 3; axis += 1) {
    if (!Number.isFinite(domain.min[axis]) || !Number.isFinite(domain.max[axis]) || domain.max[axis] <= domain.min[axis]) {
      throw new RangeError('Domaine de sorts fini et non vide requis.');
    }
  }
  return {
    min: [domain.min[0], domain.min[1], domain.min[2]],
    max: [domain.max[0], domain.max[1], domain.max[2]],
    height: domain.max[1] - domain.min[1],
    probes: solids.map((solid, index) => createBrush(`sort-solide-${index}`, { shape: solid.shape, a: solid.a, b: solid.b, radius: solid.radius })),
  };
}

/** Distance from `p` to the nearest declared solid (negative inside). */
export function solidClearance(space: SpellSpace, p: Vec3): number {
  let d = Infinity;
  for (let i = 0; i < space.probes.length; i += 1) d = Math.min(d, brushSignedDistance(space.probes[i], p));
  return d;
}

/** Distance from `p` to the floor, the domain faces and the solids (negative outside the free space). */
export function spellClearance(space: SpellSpace, p: Vec3): number {
  return Math.min(
    p[0] - space.min[0], space.max[0] - p[0],
    p[1] - space.min[1], space.max[1] - p[1],
    p[2] - space.min[2], space.max[2] - p[2],
    solidClearance(space, p),
  );
}

type MutableVec3 = [number, number, number];
export type MutableBrush = { -readonly [K in keyof FlameBrush]: FlameBrush[K] } & { a: MutableVec3; b: MutableVec3; direction: MutableVec3 };

/** One voice of a compiled spell, in whole steps since the cast: active on start <= k < stop. */
export interface SpellVoice {
  readonly start: number;
  readonly holdEnd: number;
  readonly stop: number;
  readonly attackSteps: number;
  readonly releaseSteps: number;
  /** World brush templates: scalars, kind, shape and fixed vectors. */
  readonly brushes: readonly FlameBrush[];
  /** Writes the moving parts of slot `index`, `k` steps after the cast; absent for fixed voices. */
  readonly move?: (k: number, index: number, brush: MutableBrush) => void;
}

export interface CompiledSpell {
  readonly id: SpellId;
  /** Brush slots at the busiest step, counted on the voices. */
  readonly slots: number;
  /** First step after the spell: nothing from there on. */
  readonly steps: number;
  readonly voices: readonly SpellVoice[];
  /** Where the spell sits, for reports and tests (world). */
  readonly anchor: Vec3;
  /** Fireball only: launch point, unit direction, impact point and flight steps. */
  readonly flight?: { readonly launch: Vec3; readonly direction: Vec3; readonly impact: Vec3; readonly steps: number };
}

/** A refusal of the geometry of a spell, with its message. */
export class SpellAimError extends Error {}

const add = (p: Vec3, d: Vec3, s: number): MutableVec3 => [p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s];

function unit(x: number, y: number, z: number): MutableVec3 {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

/** Same rounding as show/score.ts cueSteps (no lead): start and held length in seconds at 60 bpm. */
function voiceSteps(beat: number, beats: number, attack: number, release: number, dt: number) {
  const start = Math.round(beat / dt);
  const holdEnd = Math.max(start + 1, Math.round((beat + beats) / dt));
  const releaseSteps = Math.round(release / dt);
  return { start, holdEnd, stop: holdEnd + releaseSteps, attackSteps: Math.round(attack / dt), releaseSteps };
}

/** Distance along `d` from `p` to the first contact of a ball of `radius`, at most `range` (2 cm march, then bisection). */
export function castRay(space: SpellSpace, p: Vec3, d: Vec3, radius: number, range: number): number {
  const step = 0.02;
  let previous = 0;
  for (let s = step; ; s += step) {
    const at = Math.min(s, range);
    if (spellClearance(space, add(p, d, at)) < radius) {
      let lo = previous, hi = at;
      for (let i = 0; i < 20; i += 1) {
        const mid = (lo + hi) / 2;
        if (spellClearance(space, add(p, d, mid)) < radius) hi = mid; else lo = mid;
      }
      return lo;
    }
    if (at >= range) return range;
    previous = at;
  }
}

/** Launch point of a travelling spell: ahead of a caster inside the domain, else where the aim line enters it. */
export function launchPoint(space: SpellSpace, origin: Vec3, d: Vec3, clearance: number): MutableVec3 {
  const m = SPELL_SETTINGS.margin;
  const inside = [0, 1, 2].every((axis) => origin[axis] > space.min[axis] + m && origin[axis] < space.max[axis] - m);
  let s = 0;
  if (inside) s = SPELL_SETTINGS.launchOffset;
  else {
    // Slab entry into the box shrunk by the margin.
    let enter = 0, exit = Infinity;
    for (let axis = 0; axis < 3; axis += 1) {
      const lo = space.min[axis] + m, hi = space.max[axis] - m;
      if (Math.abs(d[axis]) < 1e-12) {
        if (origin[axis] <= lo || origin[axis] >= hi) throw new SpellAimError('La visée ne traverse pas le domaine.');
        continue;
      }
      const a = (lo - origin[axis]) / d[axis], b = (hi - origin[axis]) / d[axis];
      enter = Math.max(enter, Math.min(a, b));
      exit = Math.min(exit, Math.max(a, b));
    }
    if (!(enter < exit)) throw new SpellAimError('La visée ne traverse pas le domaine.');
    s = enter;
  }
  // A launch point inside a solid moves forward along the aim until it is clear.
  for (let tries = 0; tries < 200; tries += 1, s += 0.02) {
    const p = add(origin, d, s);
    if (spellClearance(space, p) >= clearance) return p;
  }
  throw new SpellAimError('Aucun point de départ dégagé sur la visée.');
}

/**
 * Largest half-length (≤ `wanted`) of a segment centred on `c` along horizontal
 * `u` that stays `m` inside the box and `clear` away from the solids (2 cm steps).
 */
function fitAlong(space: SpellSpace, c: Vec3, u: Vec3, wanted: number, m: number, clear: number): number {
  let half = wanted;
  for (const axis of [0, 2]) {
    if (Math.abs(u[axis]) < 1e-12) continue;
    const room = Math.min(c[axis] - (space.min[axis] + m), space.max[axis] - m - c[axis]) / Math.abs(u[axis]);
    half = Math.min(half, room);
  }
  const blocked = (s: number) => solidClearance(space, add(c, u, s)) < clear || solidClearance(space, add(c, u, -s)) < clear;
  for (let s = 0; s <= half; s += 0.02) if (blocked(s)) return s - 0.02;
  return half;
}

/**
 * Largest radius (≤ `wanted`) of a horizontal circle centred on `c` that stays
 * `m` inside the box and `clear` away from the solids (2 cm steps, 32 points).
 */
function fitRadius(space: SpellSpace, c: Vec3, wanted: number, m: number, clear: number): number {
  const radius = Math.min(wanted, c[0] - space.min[0] - m, space.max[0] - m - c[0], c[2] - space.min[2] - m, space.max[2] - m - c[2]);
  for (let r = 0; r <= radius; r += 0.02) {
    for (let i = 0; i < 32; i += 1) {
      const angle = (TAU * i) / 32;
      if (solidClearance(space, [c[0] + r * Math.cos(angle), c[1], c[2] + r * Math.sin(angle)]) < clear) return r - 0.02;
    }
  }
  return radius;
}

function checkAim(aim: SpellAim): void {
  const ok = (v: Vec3 | undefined) => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && Number.isFinite(Math.fround(x * 128)));
  if (!aim || !ok(aim.origin) || !ok(aim.point)) throw new RangeError('Visée de sort finie requise (origine et point).');
}

/** Ground point under the aimed point, kept `margin` inside the box. */
function groundTarget(space: SpellSpace, point: Vec3): MutableVec3 {
  const m = SPELL_SETTINGS.margin;
  const clamp = (v: number, axis: number) => Math.min(space.max[axis] - m, Math.max(space.min[axis] + m, v));
  return [clamp(point[0], 0), space.min[1], clamp(point[2], 2)];
}

const TAU = 2 * Math.PI;

/**
 * Places spell `id` in the world for `aim`. Throws RangeError on a non-finite
 * aim, SpellAimError (with a French message) when the spell cannot fit.
 */
export function compileSpell(id: SpellId, aim: SpellAim, space: SpellSpace, dt: number): CompiledSpell {
  spellInfo(id);
  checkAim(aim);
  if (!(dt > 0) || !Number.isFinite(dt)) throw new RangeError('Pas de temps fini et positif requis.');
  const { origin, point } = aim;
  const dx = point[0] - origin[0], dy = point[1] - origin[1], dz = point[2] - origin[2];
  if (Math.hypot(dx, dy, dz) < 1e-6) throw new SpellAimError('Visée sans direction : le point visé est l’origine.');
  const d = unit(dx, dy, dz);
  const flat = Math.hypot(d[0], d[2]);
  const forward: Vec3 = flat > 1e-6 ? [d[0] / flat, 0, d[2] / flat] : [1, 0, 0];
  const right: Vec3 = [-forward[2], 0, forward[0]];
  const m = SPELL_SETTINGS.margin;
  let voices: SpellVoice[];
  let anchor: Vec3;
  let flight: CompiledSpell['flight'];

  switch (id) {
    case 'boule': {
      const s = SPELL_SETTINGS.boule;
      const launch = launchPoint(space, origin, d, s.radius);
      const distance = Math.max(0, castRay(space, launch, d, s.radius, s.range));
      const travel = s.speed * dt;
      const steps = Math.max(1, Math.ceil(distance / travel));
      const impact = add(launch, d, distance);
      flight = { launch, direction: d, impact, steps };
      anchor = impact;
      const ball = createBrush('sort-boule', {
        kind: 'fuel', shape: 'capsule', a: launch, b: launch, radius: s.radius, softness: s.softness, fuelRate: s.fuelRate,
        heat: s.heat, speed: s.speed, velocityResponse: s.velocityResponse, direction: d, flicker: s.flicker,
      });
      // The existing explosion tool of the recipe, at the impact, aimed along the flight.
      const blast = createToolBrushes('explosion', { point: impact, cameraForward: d, domainHeight: space.height }, s.blastSlots)
        .map((brush) => createBrush(brush.id.replace('outil-explosion', 'sort-boule-impact'), brush));
      voices = [
        {
          start: 0, holdEnd: steps, stop: steps, attackSteps: Math.round(s.attack / dt), releaseSteps: 0, brushes: [ball],
          // Swept capsule: from the head one step earlier to the current head, stopped at the impact.
          move: (k, _index, brush) => {
            const tail = Math.min(distance, travel * k), head = Math.min(distance, travel * (k + 1));
            for (let axis = 0; axis < 3; axis += 1) {
              brush.a[axis] = launch[axis] + d[axis] * tail;
              brush.b[axis] = launch[axis] + d[axis] * head;
            }
          },
        },
        {
          start: steps, holdEnd: steps + Math.round(s.blastHold / dt),
          stop: steps + Math.round(s.blastHold / dt) + Math.round(s.blastRelease / dt),
          attackSteps: Math.round(s.blastAttack / dt), releaseSteps: Math.round(s.blastRelease / dt), brushes: blast,
        },
      ];
      break;
    }
    case 'mur': {
      const s = SPELL_SETTINGS.mur;
      const c = groundTarget(space, point);
      c[1] += s.height;
      const half = fitAlong(space, c, right, s.length / 2, m + s.radius, s.radius);
      if (2 * half < s.minLength) throw new SpellAimError('Pas la place pour un mur de flammes ici.');
      anchor = c;
      const y = c[1];
      const brushes = [0, 1, 2].map((index) => {
        const from = -half + (2 * half * index) / 3, to = -half + (2 * half * (index + 1)) / 3;
        return createBrush(`sort-mur-${index}`, {
          kind: 'fuel', shape: 'capsule', a: [c[0] + right[0] * from, y, c[2] + right[2] * from], b: [c[0] + right[0] * to, y, c[2] + right[2] * to],
          radius: s.radius, softness: s.softness, fuelRate: s.fuelRate, heat: s.heat, speed: s.speed,
          velocityResponse: s.velocityResponse, direction: [0, 1, 0], flicker: s.flicker,
        });
      });
      voices = [{ ...voiceSteps(0, s.hold, s.attack, s.release, dt), brushes }];
      break;
    }
    case 'cercle': {
      const s = SPELL_SETTINGS.cercle;
      const c = groundTarget(space, point);
      const hub: Vec3 = [c[0], c[1] + s.height, c[2]];
      const reach = fitRadius(space, hub, s.reach, m + s.radius, s.radius);
      if (reach < s.minReach) throw new SpellAimError('Pas la place pour un cercle de feu ici.');
      anchor = hub;
      // A flat bolas (C63): the heads' angle is the show's closed form of the step.
      const cue: ShowBolasCue = {
        effect: 'bolas', voice: 'sort-cercle', beat: 0, beats: s.hold, at: hub, plane: 'xz', reach, radius: s.radius,
        softness: s.softness, fuelRate: s.fuelRate, heat: s.heat, flicker: s.flicker, turns: s.turns,
        follow: s.follow, velocityResponse: s.velocityResponse, attack: s.attack, release: s.release,
        phase: Math.atan2(forward[2], forward[0]) / TAU,
      };
      const steps = voiceSteps(0, s.hold, s.attack, s.release, dt);
      const hold = (steps.holdEnd - steps.start) * dt;
      const [u, v] = PLANE_AXES.xz;
      const head = (out: MutableVec3, turns: number, sign: number) => {
        const cc = Math.cos(TAU * turns) * reach * sign, ss = Math.sin(TAU * turns) * reach * sign;
        for (let axis = 0; axis < 3; axis += 1) out[axis] = hub[axis] + cc * u[axis] + ss * v[axis];
      };
      const brushes = ['a', 'b'].map((name) => createBrush(`sort-cercle-${name}`, {
        kind: 'fuel', shape: 'capsule', a: hub, b: hub, radius: s.radius, softness: s.softness, fuelRate: s.fuelRate,
        heat: s.heat, speed: 0, velocityResponse: s.velocityResponse, flicker: s.flicker,
      }));
      voices = [{
        ...steps, brushes,
        move: (k, index, brush) => {
          const seconds = k * dt, sign = index === 0 ? 1 : -1;
          const turns = bolasTurns(cue, seconds, hold);
          head(brush.a, bolasTurns(cue, Math.max(0, seconds - dt), hold), sign);
          head(brush.b, turns, sign);
          const spin = bolasSpin(cue, seconds, hold);
          const cc = Math.cos(TAU * turns), ss = Math.sin(TAU * turns), way = (spin < 0 ? -1 : 1) * sign;
          for (let axis = 0; axis < 3; axis += 1) brush.direction[axis] = way * (-ss * u[axis] + cc * v[axis]);
          brush.speed = s.follow * Math.abs(TAU * spin * reach);
        },
      }];
      break;
    }
    case 'tourbillon': {
      const s = SPELL_SETTINGS.tourbillon;
      const c = groundTarget(space, point);
      const reach = fitRadius(space, [c[0], c[1] + s.footHeight, c[2]], s.lobeReach, m, 0);
      if (reach < s.minReach) throw new SpellAimError('Pas la place pour un tourbillon ici.');
      anchor = c;
      const bottom = c[1] + s.lobeBottom, top = c[1] + Math.min(s.lobeTop, 0.6 * space.height);
      const foot = createBrush('sort-tourbillon-foyer', {
        kind: 'fuel', shape: 'sphere', a: [c[0], c[1] + s.footHeight, c[2]], radius: s.footRadius, softness: s.footSoftness,
        fuelRate: s.fuelRate, heat: s.heat, speed: s.speed, velocityResponse: s.velocityResponse, direction: [0, 1, 0], flicker: s.flicker,
      });
      const lobes = [0, 1, 2, 3].map((index) => createBrush(`sort-tourbillon-lobe-${index}`, {
        kind: 'force', shape: 'capsule', a: [c[0], bottom, c[2]], b: [c[0], top, c[2]], radius: s.lobeRadius,
        softness: s.lobeSoftness, strength: s.strength, fuelRate: 0, heat: 0, flicker: 0,
      }));
      const steps = voiceSteps(0, s.hold, s.attack, s.release, dt);
      voices = [
        { ...steps, brushes: [foot] },
        {
          ...steps, brushes: lobes,
          // Four lobes a quarter turn apart, each pushing along the tangent (turning from +x toward +z):
          // opposite lobes push opposite ways, so the forces sum to zero and only turn the gas.
          move: (k, index, brush) => {
            const angle = TAU * (s.turns * k * dt + index / 4);
            const cc = Math.cos(angle), ss = Math.sin(angle);
            brush.a[0] = c[0] + reach * cc; brush.a[2] = c[2] + reach * ss;
            brush.b[0] = brush.a[0]; brush.b[2] = brush.a[2];
            brush.direction[0] = -ss; brush.direction[1] = 0; brush.direction[2] = cc;
          },
        },
      ];
      break;
    }
    case 'souffle': {
      const s = SPELL_SETTINGS.souffle;
      const mouth = launchPoint(space, origin, d, s.igniterRadius);
      const length = Math.min(s.length, castRay(space, mouth, d, s.radii[0], s.length));
      if (length < s.minLength) throw new SpellAimError('Le souffle bute tout de suite sur un obstacle.');
      anchor = mouth;
      const cones = [0, 1, 2].map((index) => createBrush(`sort-souffle-${index}`, {
        kind: 'fuel', shape: 'capsule', a: add(mouth, d, (length * index) / 3), b: add(mouth, d, (length * (index + 1)) / 3),
        radius: s.radii[index], softness: s.softness, fuelRate: s.fuelRate, heat: 0, speed: s.speed,
        velocityResponse: s.velocityResponse, direction: d, flicker: s.flicker,
      }));
      const push = createBrush('sort-souffle-force', {
        kind: 'force', shape: 'sphere', a: add(mouth, d, Math.min(s.forceAhead, length / 2)), radius: s.forceRadius, softness: s.forceSoftness,
        direction: d, strength: s.strength, fuelRate: 0, heat: 0, flicker: 0,
      });
      // The only heat of the spell: the cold cone burns because it meets it.
      const igniter = createBrush('sort-souffle-allumage', {
        kind: 'heat', shape: 'sphere', a: mouth, radius: s.igniterRadius, softness: s.igniterSoftness, heat: s.igniterHeat,
        fuelRate: 0, strength: 0, flicker: 0,
      });
      voices = [{ ...voiceSteps(0, s.hold, s.attack, s.release, dt), brushes: [igniter, ...cones, push] }];
      break;
    }
    case 'etouffement': {
      const s = SPELL_SETTINGS.etouffement;
      const clamp = (v: number, axis: number) => Math.min(space.max[axis] - m, Math.max(space.min[axis] + m, v));
      const c: Vec3 = [clamp(point[0], 0), clamp(point[1], 1), clamp(point[2], 2)];
      anchor = c;
      const quench = createBrush('sort-etouffement', {
        kind: 'quench', shape: 'sphere', a: c, radius: s.radius, softness: s.softness, strength: s.strength, fuelRate: 0, heat: 0, flicker: 0,
      });
      // Pushes the rising flame back down into the quench sphere, against its buoyancy.
      const pull = createBrush('sort-etouffement-rabat', {
        kind: 'force', shape: 'sphere', a: [c[0], Math.min(space.max[1] - m, c[1] + s.lift), c[2]], radius: s.forceRadius,
        softness: s.forceSoftness, direction: [0, -1, 0], strength: s.pull, fuelRate: 0, heat: 0, flicker: 0,
      });
      voices = [{ ...voiceSteps(0, s.hold, s.attack, s.release, dt), brushes: [quench, pull] }];
      break;
    }
  }

  // Slots counted on the steps the voices really use, like the show's polyphony.
  const edges = voices.flatMap((voice) => [[voice.start, voice.brushes.length], [voice.stop, -voice.brushes.length]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let active = 0, slots = 0;
  for (const [, change] of edges) { active += change; slots = Math.max(slots, active); }
  if (slots > MAX_BRUSHES) throw new RangeError(`Sort ${id} : ${slots} brosses pour ${MAX_BRUSHES} places.`);
  return { id, slots, steps: Math.max(...voices.map((voice) => voice.stop)), voices, anchor, flight };
}
