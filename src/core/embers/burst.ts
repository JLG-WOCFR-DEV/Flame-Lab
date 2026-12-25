/**
 * C209: the embers thrown by a fall. Pure CPU formulas, mirrored by FlameEmbers.ts; keep both in lockstep.
 *
 * Their slots follow the ring of the ordinary embers. Each one waits for the fall of its own group, read on
 * the GPU, then leaves the place where a piece knocks (rubble.ts) at the time it does. Heavier than the
 * others: the gas carries the light half away, the rest falls back, bounces, rolls and goes out on the ground.
 * Visual effect only: they light nothing up.
 */
import type { CollapseGroup, GroupState } from '../sim/collapse.ts';
import type { Vec3 } from '../sim/emitters.ts';
import type { Rubble } from '../sim/rubble.ts';
import {
  EMBER_COLD_K, EMBER_MAX_SPEED, EMBER_OUTSIDE_LENGTH, EMBER_ROW, createEmberRandom, deadEmber, outsideDistance, pcg,
  type Ember, type EmberDomain, type EmberFields, type EmberTraits,
} from './emberModel.ts';

export const BURST = {
  /** Embers of all the groups together, whole rows. */
  count: 32 * EMBER_ROW,
  /** Spread of the births after a knock (s) and around it (m). */
  spread: 0.09, around: 0.05,
  /** The light ones keep leaving the coals for a while (s), straighter up. */
  plume: 0.7,
  /** Slowest and fastest launch (m/s), and how much of it goes up. */
  slow: 0.35, fast: 3.1, lift: 0.96,
  lifeMin: 1.6, lifeMax: 8, heatMin: 1450, heatMax: 1850, cooling: 0.2, shelter: 0.7,
  /** Air brake of the heaviest and of the lightest (1/s), their weight (m/s²), noise acceleration (m/s²). */
  heavy: 0.7, light: 5, gravity: 3.2, flutter: 5,
  /** Speed kept by a bounce, along the wall and away from it; slower than `still` (m/s), it stays there. */
  slide: 0.72, bounce: 0.42, still: 0.12,
  /** Size against the ordinary embers, and brightness. */
  size: 1.25, glow: 1.7,
} as const;

/** Two RGBA rows of data per slot: place and delay (s after the fall), then launch and group + lightness (0…0.99). */
export interface BurstPlan { readonly count: number; readonly data: Float32Array }

export function planBurst(rubble: Rubble, groups: readonly CollapseGroup[], count: number = BURST.count): BurstPlan {
  const data = new Float32Array(count * 8), { knocks } = rubble, total = knocks.reduce((sum, knock) => sum + knock.power, 0);
  if (total <= 0 || groups.length === 0) return { count: 0, data: new Float32Array(0) };
  let index = 0, sum = knocks[0].power;
  for (let slot = 0; slot < count; slot += 1) {
    // Slots are shared out by the strength of the knocks, in their order: one group after the other.
    while (index < knocks.length - 1 && (slot + 0.5) / count * total > sum) { index += 1; sum += knocks[index].power; }
    const knock = knocks[index], random = createEmberRandom(pcg(slot + 0x2f6b)), turn = random() * 2 * Math.PI, out = Math.sqrt(random()), up = random(), force = random(), light = random() * 0.99;
    const speed = (BURST.slow + (BURST.fast - BURST.slow) * force ** 3) * Math.min(1.25, 0.6 + knock.power * 0.5), rise = BURST.lift * (0.35 + 0.65 * Math.max(up, light)), flat = Math.sqrt(1 - rise * rise);
    data.set([knock.point[0] + Math.cos(turn) * out * BURST.around, knock.point[1] + 0.02 + 0.03 * up, knock.point[2] + Math.sin(turn) * out * BURST.around, knock.time + random() * (BURST.spread + BURST.plume * light * light)], slot * 4);
    data.set([Math.cos(turn) * flat * speed, rise * speed, Math.sin(turn) * flat * speed, knock.group + light], (count + slot) * 4);
  }
  return { count, data };
}

/** Constant per slot; `slot` counts from the first of the burst. */
export function burstTraits(slot: number, radius: number): EmberTraits {
  const random = createEmberRandom(pcg((slot + 0x71c3a5) >>> 0)), a = random(), c = random(), d = random();
  return { life: BURST.lifeMin + (BURST.lifeMax - BURST.lifeMin) * a * a, fall: 0, size: radius * BURST.size * (0.5 + 1.1 * c * c), phase: d };
}

/** Is this the step on which the slot leaves? `since`: seconds since the fall of its group. */
export const burstLeaves = (since: number, delay: number, dt: number): boolean => since >= delay && since - dt < delay;

/** The ember of a slot as it leaves. */
export function birthBurst(plan: BurstPlan, slot: number, state: GroupState, time: number, dt: number, radius: number): Ember {
  const at = slot * 4, launch = (plan.count + slot) * 4, d = plan.data;
  if (state.collapsed < 0.5 || !burstLeaves(time - state.time, d[at + 3], dt)) return deadEmber();
  return {
    position: [d[at], d[at + 1], d[at + 2]], age: 0, velocity: [d[launch], d[launch + 1], d[launch + 2]],
    temperature: BURST.heatMin + (BURST.heatMax - BURST.heatMin) * burstTraits(slot, radius).phase,
  };
}

/** Way out of the solids around a point: against the growth of the mask, up when there is none. */
export function wayOut(p: Vec3, h: number, solid: (p: Vec3) => number): [number, number, number] {
  const g = [0, 1, 2].map((axis) => { const q = [...p] as [number, number, number], r = [...p] as [number, number, number]; q[axis] += h; r[axis] -= h; return solid(r) - solid(q); });
  g[1] += 1e-3;
  const length = Math.hypot(...g);
  return [g[0] / length, g[1] / length, g[2] / length];
}

/** One fixed step of a living ember of the burst. `h`: size of a cell. */
export function stepBurst(ember: Ember, plan: BurstPlan, slot: number, domain: EmberDomain, h: number, fields: EmberFields, flutterScale: number, ambient: number, radius: number, dt: number): Ember {
  const code = plan.data[(plan.count + slot) * 4 + 3];
  return stepThrown(ember, burstTraits(slot, radius), code - Math.floor(code), domain, h, fields, flutterScale, ambient, dt);
}

/** The flight of a thrown ember, of a fall or of a pocket of sap (C177); `light` 0…1: carried by the gas rather than thrown. */
export function stepThrown(ember: Ember, traits: EmberTraits, light: number, domain: EmberDomain, h: number, fields: EmberFields, flutterScale: number, ambient: number, dt: number): Ember {
  if (ember.age < 0) return deadEmber();
  const p = ember.position;
  const weight = Math.exp(-outsideDistance(p, domain) / EMBER_OUTSIDE_LENGTH), gas = fields.velocity(p), response = BURST.heavy + (BURST.light - BURST.heavy) * light * light;
  const blend = 1 - Math.exp(-response * dt), noise = fields.noise([0, 1, 2].map((axis) => p[axis] * flutterScale + traits.phase) as [number, number, number]);
  const resting = ember.velocity[0] === 0 && ember.velocity[1] === 0 && ember.velocity[2] === 0 && gas[1] * weight * response < BURST.gravity;
  let velocity = [0, 1, 2].map((axis) => (resting ? 0 : ember.velocity[axis] + (gas[axis] * weight - (axis === 1 ? BURST.gravity / response : 0) - ember.velocity[axis]) * blend + noise[axis] * BURST.flutter * light * dt)) as [number, number, number];
  const limit = Math.min(1, EMBER_MAX_SPEED / Math.max(Math.hypot(...velocity), 1e-6));
  velocity = velocity.map((v) => v * limit) as [number, number, number];
  let position = p.map((v, axis) => v + velocity[axis] * dt) as [number, number, number];
  const bounce = (n: Vec3) => {
    const into = velocity[0] * n[0] + velocity[1] * n[1] + velocity[2] * n[2];
    if (into < 0) velocity = velocity.map((v, axis) => (v - n[axis] * into) * BURST.slide - n[axis] * into * BURST.bounce) as [number, number, number];
    if (Math.hypot(...velocity) < BURST.still) velocity = [0, 0, 0];
  };
  const floor = domain.min[1] + 0.004;
  if (position[1] < floor) { position[1] = floor; bounce([0, 1, 0]); }
  const blocked = (at: Vec3) => outsideDistance(at, domain) <= 0 && fields.solid(at) > 0.5;
  if (blocked(position)) {
    const n = wayOut(position, h, fields.solid);
    // Caught inside (a log lands on it): it comes out little by little instead of vanishing.
    position = (blocked(p) ? p.map((v, axis) => v + n[axis] * h * 0.25) : [...p]) as [number, number, number];
    bounce(n);
  }
  const sheltered = 1 - BURST.shelter * Math.min(1, Math.max(0, (fields.heat(position) * weight - 0.2) / 0.8));
  const temperature = ember.temperature + (ambient - ember.temperature) * (1 - Math.exp(-BURST.cooling * sheltered * dt)), age = ember.age + dt;
  return age >= traits.life || temperature <= EMBER_COLD_K ? deadEmber() : { position, age, velocity, temperature };
}
