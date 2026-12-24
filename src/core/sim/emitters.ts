/**
 * Flame Core v2 brushes: analytic sources and forces evaluated inside the
 * solver kernels. Up to MAX_BRUSHES slots, packed into five vec4 uniforms
 * each, updated once per encoded step (no buffer upload, no readback).
 *
 * Kinds (all visual, none claims physical combustion):
 *   fuel    injects fuel, optional pilot heat and a target velocity
 *   force   adds an acceleration (wind gust, breath, blast)
 *   quench  removes heat and fuel (water)
 *   heat    raises heat to a floor value (spark, match, igniter)
 */

export const MAX_BRUSHES = 8;
export const BRUSH_VEC4_COUNT = 5;

export type BrushKind = 'fuel' | 'force' | 'quench' | 'heat';
export type BrushShape = 'sphere' | 'capsule' | 'box';

export const BRUSH_KIND_CODE: Readonly<Record<BrushKind, number>> = { fuel: 0, force: 1, quench: 2, heat: 3 };
export const BRUSH_SHAPE_CODE: Readonly<Record<BrushShape, number>> = { sphere: 0, capsule: 1, box: 2 };

export type Vec3 = readonly [number, number, number];

export interface FlameBrush {
  readonly id: string;
  readonly kind: BrushKind;
  readonly shape: BrushShape;
  readonly enabled: boolean;
  /** Sphere centre, capsule start or box centre (world). */
  readonly a: Vec3;
  /** Capsule end (world) or box half extents; ignored for spheres. */
  readonly b: Vec3;
  /** Sphere/capsule radius or box rounding (world). */
  readonly radius: number;
  /** Width of the smooth edge (world). */
  readonly softness: number;
  /** Unit direction for target velocity or force. */
  readonly direction: Vec3;
  /** Target speed (m/s) for fuel kinds; 0 leaves the velocity free. */
  readonly speed: number;
  /** Rate at which velocity relaxes toward the target (1/s). */
  readonly velocityResponse: number;
  /** Fuel units per second per unit weight. */
  readonly fuelRate: number;
  /** Pilot heat floor (fuel/heat kinds). */
  readonly heat: number;
  /** Force acceleration (m/s²) or quench rate (1/s). */
  readonly strength: number;
  /** Source flicker amplitude 0…1 driven by the noise volume. */
  readonly flicker: number;
  /** Amplitude du retrait irrégulier du bord, en mètres (0…0,5). */
  readonly fuelEdgeNoise?: number;
  /** Atténuation de l’émission du centre au bord (0…1). */
  readonly fuelFalloff?: number;
  /** Compensation relative du débit par unité de gradient, réservée à la recette. */
  readonly fuelFalloffCompensation?: number;
}

export const DEFAULT_BRUSH: Omit<FlameBrush, 'id'> = {
  kind: 'fuel',
  shape: 'sphere',
  enabled: true,
  a: [0, 0.05, 0],
  b: [0, 0, 0],
  radius: 0.08,
  softness: 0.03,
  direction: [0, 1, 0],
  speed: 0,
  velocityResponse: 0,
  fuelRate: 6,
  heat: 0.8,
  strength: 0,
  flicker: 0.4,
};

export function createBrush(id: string, patch: Partial<Omit<FlameBrush, 'id'>> = {}): FlameBrush {
  return { ...DEFAULT_BRUSH, ...patch, id };
}

const finite = (value: number, fallback = 0) => (Number.isFinite(value) ? value : fallback);

/**
 * Pack brushes for one step of length `dt`. Layout per slot (vec4 ×5):
 *   0: kind, shape, active (0/1), flicker
 *   1: a.xyz, radius
 *   2: b.xyz, softness
 *   3: direction.xyz, speed
 *   4: fuelRate, heat, strength, velocity blend = 1 − e^(−response·dt)
 * Slots past the brush list are inactive (all zero).
 * Pass an owned output buffer to reuse it; the two-argument API stays detached.
 */
export function packBrushes(
  brushes: readonly FlameBrush[], dt: number,
  out = new Float32Array(MAX_BRUSHES * BRUSH_VEC4_COUNT * 4),
): Float32Array {
  if (brushes.length > MAX_BRUSHES) {
    throw new RangeError(`Au plus ${MAX_BRUSHES} brosses actives (reçu ${brushes.length}).`);
  }
  if (out.length !== MAX_BRUSHES * BRUSH_VEC4_COUNT * 4) throw new RangeError('Taille du buffer de brosses invalide.');
  out.fill(0);
  for (let slot = 0; slot < brushes.length; slot += 1) {
    const brush = brushes[slot];
    const base = slot * BRUSH_VEC4_COUNT * 4;
    const length = Math.hypot(brush.direction[0], brush.direction[1], brush.direction[2]);
    const radius = Math.max(0, finite(brush.radius));
    const softness = Math.max(1e-4, finite(brush.softness, 1e-4));
    out[base] = BRUSH_KIND_CODE[brush.kind];
    out[base + 1] = BRUSH_SHAPE_CODE[brush.shape];
    out[base + 2] = brush.enabled ? 1 : 0;
    out[base + 3] = Math.min(1, Math.max(0, finite(brush.flicker)));
    out[base + 4] = finite(brush.a[0]);
    out[base + 5] = finite(brush.a[1]);
    out[base + 6] = finite(brush.a[2]);
    out[base + 7] = radius;
    out[base + 8] = finite(brush.b[0]);
    out[base + 9] = finite(brush.b[1]);
    out[base + 10] = finite(brush.b[2]);
    out[base + 11] = softness;
    out[base + 12] = length > 1e-9 ? brush.direction[0] / length : 0;
    out[base + 13] = length > 1e-9 ? brush.direction[1] / length : 1;
    out[base + 14] = length > 1e-9 ? brush.direction[2] / length : 0;
    out[base + 15] = Math.max(0, finite(brush.speed));
    out[base + 16] = Math.max(0, finite(brush.fuelRate));
    out[base + 17] = Math.max(0, finite(brush.heat));
    out[base + 18] = Math.max(0, finite(brush.strength));
    out[base + 19] = 1 - Math.exp(-Math.max(0, finite(brush.velocityResponse)) * Math.max(0, dt));
  }
  return out;
}

// --- CPU mirror of the kernel shape weight (tests, picking, light estimates) --

export function brushSignedDistance(brush: FlameBrush, p: Vec3): number {
  const [ax, ay, az] = brush.a;
  if (brush.shape === 'sphere') return Math.hypot(p[0] - ax, p[1] - ay, p[2] - az) - brush.radius;
  if (brush.shape === 'capsule') {
    const pa = [p[0] - ax, p[1] - ay, p[2] - az];
    const ba = [brush.b[0] - ax, brush.b[1] - ay, brush.b[2] - az];
    const baba = Math.max(1e-12, ba[0] * ba[0] + ba[1] * ba[1] + ba[2] * ba[2]);
    const h = Math.min(1, Math.max(0, (pa[0] * ba[0] + pa[1] * ba[1] + pa[2] * ba[2]) / baba));
    return Math.hypot(pa[0] - ba[0] * h, pa[1] - ba[1] * h, pa[2] - ba[2] * h) - brush.radius;
  }
  const q = [Math.abs(p[0] - ax) - brush.b[0], Math.abs(p[1] - ay) - brush.b[1], Math.abs(p[2] - az) - brush.b[2]];
  const outside = Math.hypot(Math.max(q[0], 0), Math.max(q[1], 0), Math.max(q[2], 0));
  return outside + Math.min(Math.max(q[0], Math.max(q[1], q[2])), 0) - brush.radius;
}

/** Weight in [0, 1]: 1 deep inside, 0.5 on the surface, 0 beyond softness/2. */
export function brushWeight(brush: FlameBrush, p: Vec3): number {
  const d = brushSignedDistance(brush, p);
  const s = Math.max(1e-4, brush.softness);
  const t = Math.min(1, Math.max(0, (d + s / 2) / s));
  return 1 - t * t * (3 - 2 * t);
}

/** Rough emitted fuel power, used to drive the CPU fire light without readback. */
export function estimateBrushPower(brush: FlameBrush): number {
  if (!brush.enabled || brush.kind !== 'fuel') return 0;
  let volume: number;
  if (brush.shape === 'sphere') volume = (4 / 3) * Math.PI * brush.radius ** 3;
  else if (brush.shape === 'capsule') {
    const length = Math.hypot(brush.b[0] - brush.a[0], brush.b[1] - brush.a[1], brush.b[2] - brush.a[2]);
    volume = Math.PI * brush.radius ** 2 * length + (4 / 3) * Math.PI * brush.radius ** 3;
  } else volume = 8 * Math.max(0, brush.b[0]) * Math.max(0, brush.b[1]) * Math.max(0, brush.b[2]);
  return brush.fuelRate * volume;
}

export function fuelEdgeAmplitude(brush: FlameBrush): number {
  return Math.min(0.5, Math.max(0, finite(brush.fuelEdgeNoise ?? 0)));
}

export function fuelFalloffAmount(brush: FlameBrush): number {
  return Math.min(1, Math.max(0, finite(brush.fuelFalloff ?? 0)));
}

/** Retire le profil TSL des données transmises au moteur gelé. */
export function withoutFuelProfile({ fuelEdgeNoise: _edge, fuelFalloff: _falloff, fuelFalloffCompensation: _gain, ...brush }: FlameBrush): FlameBrush {
  return brush;
}

export const FUEL_NOISE_SCALE = 0.3;

/** Miroir du canal alpha RGBA8 filtré, répété, à mip 0. */
export function fuelProfileNoise(data: Uint8Array, size: number, p: Vec3): number {
  const coords = p.map((v) => v * FUEL_NOISE_SCALE * size - 0.5);
  const [x, y, z] = coords.map(Math.floor);
  const [fx, fy, fz] = coords.map((v) => v - Math.floor(v));
  const wrap = (v: number) => ((v % size) + size) % size;
  const at = (i: number, j: number, k: number) =>
    data[4 * (wrap(i) + size * (wrap(j) + size * wrap(k))) + 3] / 255;
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const row = (j: number, k: number) => mix(at(x, j, k), at(x + 1, j, k), fx);
  return mix(mix(row(y, z), row(y + 1, z), fy), mix(row(y, z + 1), row(y + 1, z + 1), fy), fz);
}

/** Poids de l’apport de combustible. Le pilote et la vitesse gardent brushWeight. */
export function fuelBrushWeight(brush: FlameBrush, p: Vec3, noise: number): number {
  const weight = brushWeight(brush, p);
  const edge = fuelEdgeAmplitude(brush), falloff = fuelFalloffAmount(brush);
  if (!brush.enabled || brush.kind !== 'fuel') return 0;
  if (edge === 0 && falloff === 0) return weight;
  let d = brushSignedDistance(brush, p);
  let extent = brush.radius;
  if (brush.shape === 'box') {
    const x = Math.abs(p[0] - brush.a[0]) - brush.b[0];
    const z = Math.abs(p[2] - brush.a[2]) - brush.b[2];
    d = Math.hypot(Math.max(x, 0), Math.max(z, 0)) + Math.min(Math.max(x, z), 0) - brush.radius;
    extent += Math.min(brush.b[0], brush.b[2]);
  }
  const smooth = (x: number) => {
    const t = Math.min(1, Math.max(0, x));
    return t * t * (3 - 2 * t);
  };
  const soft = Math.max(1e-4, brush.softness);
  const retreat = edge * smooth((noise - 0.45) / (0.75 - 0.45));
  const mask = 1 - smooth(0.5 + (d + retreat) / soft);
  return Math.min(weight, mask) * (1 - falloff * smooth(1 + d / Math.max(extent, 1e-4)));
}

/** Persistent visual suppression of a recipe source, measured in simulated seconds. */
export const BED_SIZE = 16;

export interface SteamPuff {
  x: number; y: number; z: number; born: number; height: number; phase: number;
}

export const STEAM_LIFETIME = 1.6;

export class WetFuel {
  readonly steam: SteamPuff[] = [];
  private births = 0;
  /** C211: simulated time of the last puff (the hiss follows it). */
  lastSteam = Number.NEGATIVE_INFINITY;
  private nextSteam = new Map<string, number>();

  private emitSteam(id: string, x: number, y: number, z: number, height: number, time: number, every = 0.09) {
    if (time < (this.nextSteam.get(id) ?? 0)) return;
    this.nextSteam.set(id, time + every);
    this.lastSteam = time;
    const index = this.births++ % 24;
    this.steam[index] = { x, y, z, height, born: time, phase: this.births * 2.39996 };
  }

  /** C203, C211: a puff where water lands on something hot that is not a source of the recipe, a little denser (the rhythm of the recipes is mirrored in Rust). */
  steamAt(id: string, p: Vec3, height: number, time: number): void { this.emitSteam(id, p[0], p[1], p[2], height, time, 0.07); }

  readonly bed = new Uint8Array(BED_SIZE ** 2).fill(255);
  private readonly doses = new Float32Array(BED_SIZE ** 2);
  revision = 0;
  private readonly emberHeat = new Float32Array(BED_SIZE ** 2).fill(1);
  private readonly emberTime = new Float64Array(BED_SIZE ** 2);

  /** The bed cools toward local flame activity on the simulation clock. */
  heatAt(i: number, time: number) {
    const burning = this.bed[i] / 255;
    return burning + (this.emberHeat[i] - burning) * Math.exp(-Math.max(0, time - this.emberTime[i]) / 14);
  }


  private waterBed(source: FlameBrush, jets: readonly FlameBrush[], height: number, dt: number, time: number) {
    let delta = 0, sumX = 0, sumZ = 0;
    let changed = false;
    for (const jet of jets) {
      if (jet.id === 'outil-souffle' && jet.enabled && jet.strength > 0) {
        for (let i = 0; i < this.bed.length; i++) {
          const x = source.a[0] + ((i % BED_SIZE + 0.5) / BED_SIZE * 2 - 1) * source.b[0];
          const z = source.a[2] + ((Math.floor(i / BED_SIZE) + 0.5) / BED_SIZE * 2 - 1) * source.b[2];
          const heat = this.heatAt(i,time);
          if (heat < 0.10 || (heat >= 1 && this.bed[i] === 255)) continue;
          const flow = brushWeight(jet,[x,source.a[1],z]) * Math.min(1,jet.strength/(height*25));
          if (flow <= 0) continue;
          const boosted = Math.min(1, heat + flow*dt*0.85);
          this.emberHeat[i] = boosted;
          this.emberTime[i] = time;
          if (boosted < 0.48) continue;
          this.doses[i] = Math.max(0,this.doses[i]-flow*dt*0.78);
          const dry = Math.round(255*(1-this.doses[i]));
          if (dry !== this.bed[i]) { this.bed[i] = dry; changed = true; }
        }
        continue;
      }
      if (jet.kind !== 'quench' || !jet.enabled || !jet.strength) continue;
      const [ax, ay, az] = jet.a;
      const dx = jet.b[0] - ax, dz = jet.b[2] - az;
      const length2 = Math.max(1e-9, dx * dx + dz * dz);
      const radius = jet.radius + jet.softness;
      for (let i = 0; i < this.bed.length; i++) {
        const x = source.a[0] + ((i % BED_SIZE + 0.5) / BED_SIZE * 2 - 1) * source.b[0] - ax;
        const z = source.a[2] + ((Math.floor(i / BED_SIZE) + 0.5) / BED_SIZE * 2 - 1) * source.b[2] - az;
        const t = Math.min(1, Math.max(0, (x * dx + z * dz) / length2));
        const dy = ay + t * (jet.b[1] - ay) - source.a[1];
        if (dy > height * 0.22 + radius || dy < -radius) continue;
        const coverage = Math.max(0, 1 - ((x - dx*t)**2 + (z - dz*t)**2) / (radius*radius));
        const dose = coverage * jet.strength * dt / 10;
        if (dose <= 0) continue;
        this.emberHeat[i] = this.heatAt(i,time)*Math.exp(-dose*0.42);
        this.emberTime[i] = time;
        this.doses[i] = Math.min(1, this.doses[i] + dose);
        const dry = Math.round(255 * (1 - this.doses[i]));
        if (this.bed[i] !== dry) {
          const loss = this.bed[i] - dry;
          sumX += (ax + x) * loss;
          sumZ += (az + z) * loss;
          delta += loss;
          this.bed[i] = dry;
          changed = true;
        }
      }
    }
    if (changed) {
      if (delta > 0) this.emitSteam(source.id, sumX / delta, source.a[1] + source.b[1], sumZ / delta, height, time);
      this.revision++;
      const dry = this.bed.reduce((sum, n) => sum + n, 0) / (255 * this.bed.length);
      this.sources.set(source.id, { dose: 1 - dry, brush: { ...source, enabled: dry > 0, fuelRate: source.fuelRate * dry, heat: source.heat * dry } });
    }
    return this.effective(source).enabled ? source : this.effective(source);
  }

  private readonly sources = new Map<string, { dose: number; brush: FlameBrush }>();

  /** C202: a source that burns by itself dries (the wick of a candle). The steam already in the air stays. */
  dry(): void {
    if (this.sources.size === 0) return;
    this.sources.clear(); this.doses.fill(0); this.bed.fill(255);
    this.revision++;
  }

  effective(source: FlameBrush): FlameBrush {
    return this.sources.get(source.id)?.brush ?? source;
  }

  apply(source: FlameBrush, jets: readonly FlameBrush[], height: number, dt: number, time = 0): FlameBrush {
    if (source.id === 'nappe' && source.shape === 'box') return this.waterBed(source, jets, height, dt, time);
    const previous = this.sources.get(source.id);
    if (!source.enabled || source.kind !== 'fuel' || previous?.dose === 1) return this.effective(source);
    let flow = 0;
    let impact = source.a;
    for (const jet of jets) {
      if (jet.kind !== 'quench' || !jet.enabled) continue;
      // The cone segments are short. Also allow runoff immediately above the fuel bed.
      for (const end of [jet.a, jet.b]) {
        const drop = Math.min(height * 0.22, Math.max(0, end[1] - source.a[1]));
        const distance = brushSignedDistance(source, [end[0], end[1] - drop, end[2]]);
        const reach = jet.radius + jet.softness;
        const coverage = Math.max(0, Math.min(1, 1 - distance / Math.max(1e-5, reach)));
        const localFlow = coverage * jet.strength / 7;
        if (localFlow > flow) { flow = localFlow; impact = end; }
      }
    }
    if (!flow) return this.effective(source);
    const dose = Math.min(1, (previous?.dose ?? 0) + flow * dt / 1.8);
    this.emitSteam(source.id, impact[0], source.a[1], impact[2], height, time);
    const brush = { ...source, enabled: dose < 1, fuelRate: source.fuelRate * (1 - dose), heat: source.heat * (1 - dose) };
    this.sources.set(source.id, { dose, brush });
    return brush;
  }
}
