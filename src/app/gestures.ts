/**
 * C68 gestures of the grimoire, recognised on CPU from the pointer trace,
 * without a library. Pure functions of the points (CSS pixels and
 * milliseconds): no DOM, no GPU, no clock of their own. All effects are visual.
 *
 *   appui maintenu puis relâché  → Boule de feu (charge: the hold, 0.35 s at least)
 *   trait droit et long          → Mur de flammes (along the stroke)
 *   boucle fermée                → Cercle de feu (at the loop's centre)
 *   spirale                      → Tourbillon (at the spiral's centre)
 *   balayage court et vif        → Souffle (towards the end of the sweep)
 *   double appui                 → Étouffement (at the taps)
 *
 * Lengths are in units of the viewport's smaller side, so a trace means the
 * same at 375 px and at 1280 px. Between two gestures lies a refused band: an
 * ambiguous trace casts nothing and says why, never a guess.
 */
import type { SpellId } from '../core/spells/grimoire.ts';

export interface StrokePoint {
  /** CSS pixels from the viewport's left and top. */
  readonly x: number;
  readonly y: number;
  /** Milliseconds (any origin, increasing). */
  readonly t: number;
}

export type GestureKind = 'appui' | 'trait' | 'boucle' | 'spirale' | 'balayage' | 'double-appui';

/** Thresholds (viewport units of the smaller side, milliseconds). Visual tuning only. */
export const GESTURE_SETTINGS = {
  /** A press that never leaves this radius is a tap or a hold. */
  still: 0.03,
  /** Wobble band: above `still`, below this, nothing is recognised. */
  minTrace: 0.06,
  /** Hold of the fireball: full charge at `chargeMs`. */
  holdMs: 350,
  chargeMs: 1000,
  /** Tap of a double tap; between tapMs and holdMs the press is ambiguous. */
  tapMs: 220,
  /** Second tap within this delay and distance. */
  doubleGapMs: 320,
  doubleDistance: 0.06,
  /** Straight line: bow (signed mean distance of either half to the chord), RMS and peak distance, over the chord. */
  straightBow: 0.06,
  straight: 0.12,
  straightPeak: 0.25,
  /** …and it runs end to end (chord over extent and over path), not out and back nor in zigzags. */
  straightThrough: 0.8,
  straightPath: 0.65,
  /** Bent band: an RMS distance between `straight` and `bent` is refused. */
  bent: 0.2,
  /** Wall: straight and at least this long (chord). */
  wallLength: 0.25,
  /** Sweep: straight, at most this long, within `sweepMs`. */
  sweepLength: 0.2,
  sweepMs: 350,
  /** Loop: swept angle around the centroid, in turns, and a closed, round shape. */
  loopTurns: [0.8, 1.3] as const,
  loopGap: 0.3,
  loopClosed: 0.95,
  loopRound: 0.35,
  loopSize: 0.08,
  /** Spiral: beyond a loop, at least this many turns, and a radius that grows (or shrinks) by `spiralRatio`. */
  spiralTurns: 1.35,
  spiralRatio: 1.6,
} as const;

export const GESTURE_SPELL: Readonly<Record<GestureKind, SpellId>> = {
  appui: 'boule', trait: 'mur', boucle: 'cercle', spirale: 'tourbillon', balayage: 'souffle', 'double-appui': 'etouffement',
};

/** Keyboard equivalents: keys 1 to 6 in the grimoire's order, while the grimoire is the current tool. */
export const SPELL_KEYS: Readonly<Record<string, SpellId>> = {
  1: 'boule', 2: 'mur', 3: 'cercle', 4: 'tourbillon', 5: 'souffle', 6: 'etouffement',
};

export const GESTURE_LABEL: Readonly<Record<GestureKind, string>> = {
  appui: 'appui maintenu', trait: 'trait', boucle: 'boucle fermée', spirale: 'spirale', balayage: 'balayage court', 'double-appui': 'double appui',
};

/** Where the spell is aimed, in CSS pixels; `along` gives the wall's direction (from → to). */
export type GestureRecognised = {
  readonly ok: true;
  readonly gesture: GestureKind;
  readonly spell: SpellId;
  readonly at: { readonly x: number; readonly y: number };
  readonly along?: { readonly from: { x: number; y: number }; readonly to: { x: number; y: number } };
  /** Fireball only: 0 at the shortest hold, 1 at `chargeMs`. Shown, not sent to the core (journal C68). */
  readonly charge?: number;
};
export type GestureRefused = { readonly ok: false; readonly reason: 'ambigu' | 'inconnu'; readonly message: string };
export type GestureResult = GestureRecognised | GestureRefused;

/** A single stroke: a recognised gesture, a refusal, or a tap that may become a double tap. */
export type StrokeClass = GestureResult | { readonly ok: 'tap'; readonly at: { x: number; y: number }; readonly t: number };

const refuse = (reason: GestureRefused['reason'], message: string): GestureRefused => ({ ok: false, reason, message });
const NOT_RECOGNISED = 'Geste non reconnu : aucun sort lancé.';

/** Arc-length resampling to `count` points (duplicates dropped). */
export function resample(points: readonly { x: number; y: number }[], count: number): { x: number; y: number }[] {
  const clean: { x: number; y: number }[] = [];
  for (const p of points) if (!clean.length || Math.hypot(p.x - clean.at(-1)!.x, p.y - clean.at(-1)!.y) > 1e-9) clean.push(p);
  if (clean.length < 2) return Array.from({ length: count }, () => ({ x: clean[0]?.x ?? 0, y: clean[0]?.y ?? 0 }));
  const lengths = [0];
  for (let i = 1; i < clean.length; i += 1) lengths.push(lengths[i - 1] + Math.hypot(clean[i].x - clean[i - 1].x, clean[i].y - clean[i - 1].y));
  const total = lengths.at(-1)!;
  const out: { x: number; y: number }[] = [];
  let j = 1;
  for (let k = 0; k < count; k += 1) {
    const s = (total * k) / (count - 1);
    while (j < clean.length - 1 && lengths[j] < s) j += 1;
    const span = lengths[j] - lengths[j - 1];
    const f = span > 0 ? Math.min(1, Math.max(0, (s - lengths[j - 1]) / span)) : 0;
    out.push({ x: clean[j - 1].x + (clean[j].x - clean[j - 1].x) * f, y: clean[j - 1].y + (clean[j].y - clean[j - 1].y) * f });
  }
  return out;
}

/** Moving average over 2·radius + 1 points, endpoints kept. */
function smooth(points: readonly { x: number; y: number }[], radius: number): { x: number; y: number }[] {
  return points.map((p, i) => {
    if (i === 0 || i === points.length - 1) return p;
    let x = 0, y = 0, n = 0;
    for (let k = Math.max(0, i - radius); k <= Math.min(points.length - 1, i + radius); k += 1) { x += points[k].x; y += points[k].y; n += 1; }
    return { x: x / n, y: y / n };
  });
}

/** Measures of a trace, in viewport units (for the tests and the journal). */
export function measureStroke(points: readonly StrokePoint[], unit: number) {
  if (!(unit > 0) || !Number.isFinite(unit)) throw new RangeError('Taille de vue finie et positive requise.');
  const first = points[0], last = points[points.length - 1];
  let reach = 0;
  for (const p of points) reach = Math.max(reach, Math.hypot(p.x - first.x, p.y - first.y));
  // The shape: raw points thinned (a hand lingering at the ends draws a knot of tremor that
  // arc-length resampling would weigh), smoothed, resampled by arc length, smoothed again.
  const thinned: StrokePoint[] = [];
  for (const p of points) if (!thinned.length || Math.hypot(p.x - thinned.at(-1)!.x, p.y - thinned.at(-1)!.y) >= 0.01 * unit) thinned.push(p);
  if (thinned.length > 1 && thinned.at(-1) !== last) thinned[thinned.length - 1] = last;
  else if (thinned.length === 1 && last !== first) thinned.push(last);
  const shape = smooth(resample(smooth(thinned, 1), 96), 2);
  let path = 0;
  for (let i = 1; i < shape.length; i += 1) path += Math.hypot(shape[i].x - shape[i - 1].x, shape[i].y - shape[i - 1].y);
  const chord = Math.hypot(shape.at(-1)!.x - shape[0].x, shape.at(-1)!.y - shape[0].y);
  let cx = 0, cy = 0;
  for (const p of shape) { cx += p.x; cy += p.y; }
  cx /= shape.length; cy /= shape.length;
  // Angle swept around the centroid: robust to the jitter of a hand, unlike tangent turning.
  let swept = 0;
  for (let i = 1; i < shape.length; i += 1) {
    let d = Math.atan2(shape[i].y - cy, shape[i].x - cx) - Math.atan2(shape[i - 1].y - cy, shape[i - 1].x - cx);
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    swept += d;
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of shape) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const radii = shape.map((p) => Math.hypot(p.x - cx, p.y - cy));
  const fifth = Math.max(1, Math.floor(shape.length / 5));
  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
  const rStart = mean(radii.slice(0, fifth)), rEnd = mean(radii.slice(-fifth));
  const extent = Math.max(maxX - minX, maxY - minY), thin = Math.min(maxX - minX, maxY - minY);
  // Principal axis of the shape (least squares line through the centroid) and the signed
  // distances to it. A tremor spreads them on both sides; a bow puts the middle third on
  // the other side of the ends: |mean(middle) − mean(ends)| tells them apart.
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of shape) { sxx += (p.x - cx) ** 2; syy += (p.y - cy) ** 2; sxy += (p.x - cx) * (p.y - cy); }
  const axis = 0.5 * Math.atan2(2 * sxy, sxx - syy), ux = Math.cos(axis), uy = Math.sin(axis);
  let square = 0, peak = 0, low = Infinity, high = -Infinity, middle = 0, ends = 0, nMiddle = 0, nEnds = 0;
  shape.forEach((p, i) => {
    const along = (p.x - cx) * ux + (p.y - cy) * uy, d = (p.y - cy) * ux - (p.x - cx) * uy;
    low = Math.min(low, along); high = Math.max(high, along);
    square += d * d; peak = Math.max(peak, Math.abs(d));
    if (i >= shape.length / 3 && i < (2 * shape.length) / 3) { middle += d; nMiddle += 1; } else { ends += d; nEnds += 1; }
  });
  const span = high - low;
  return {
    duration: last.t - first.t,
    path: path / unit,
    reach: reach / unit,
    straightness: path > 0 ? chord / path : 1,
    /** Extent along the principal axis (viewport units): the length of a straight stroke. */
    length: span / unit,
    /** Chord over that extent: near 1 when the stroke runs end to end, near 0 when it comes back. */
    through: span > 0 ? chord / span : 0,
    deviation: span > 0 ? Math.sqrt(square / shape.length) / span : Infinity,
    peak: span > 0 ? peak / span : Infinity,
    bow: span > 0 ? Math.abs(middle / Math.max(1, nMiddle) - ends / Math.max(1, nEnds)) / span : Infinity,
    turns: Math.abs(swept) / (2 * Math.PI),
    gap: extent > 0 ? chord / extent : 0,
    roundness: extent > 0 ? thin / extent : 0,
    size: extent / unit,
    radialRatio: Math.max(rStart, rEnd) / Math.max(1e-9, Math.min(rStart, rEnd)),
    centroid: { x: cx, y: cy },
  };
}

/** One stroke, from press to release. `unit`: the viewport's smaller side, in CSS pixels. */
export function classifyStroke(points: readonly StrokePoint[], unit: number): StrokeClass {
  const s = GESTURE_SETTINGS;
  if (!points.length || !points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.t))) {
    return refuse('inconnu', NOT_RECOGNISED);
  }
  const m = measureStroke(points, unit);
  const first = points[0], last = points[points.length - 1];
  if (m.reach <= s.still) {
    if (m.duration >= s.holdMs) {
      return { ok: true, gesture: 'appui', spell: 'boule', at: { x: first.x, y: first.y }, charge: Math.min(1, (m.duration - s.holdMs) / (s.chargeMs - s.holdMs)) };
    }
    if (m.duration <= s.tapMs) return { ok: 'tap', at: { x: first.x, y: first.y }, t: last.t };
    return refuse('ambigu', 'Appui ambigu : maintenez plus longtemps pour une boule de feu, ou touchez deux fois vite pour l’étouffement.');
  }
  if (m.reach < s.minTrace) return refuse('inconnu', 'Tracé trop petit : aucun sort lancé.');
  if (m.bow <= s.straightBow && m.deviation <= s.straight && m.peak <= s.straightPeak && m.through >= s.straightThrough && m.straightness >= s.straightPath) {
    const along = { from: { x: first.x, y: first.y }, to: { x: last.x, y: last.y } };
    const middle = { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 };
    const length = m.length;
    if (length >= s.wallLength) return { ok: true, gesture: 'trait', spell: 'mur', at: middle, along };
    if (length <= s.sweepLength && m.duration <= s.sweepMs) return { ok: true, gesture: 'balayage', spell: 'souffle', at: { x: last.x, y: last.y }, along };
    return refuse('ambigu', 'Trait ambigu : un souffle est un balayage court et vif, un mur un trait plus long.');
  }
  if (m.turns > s.loopTurns[1]) {
    // Beyond one loop: a spiral if the radius grows or shrinks enough, else refused.
    if (m.turns >= s.spiralTurns && m.radialRatio >= s.spiralRatio) return { ok: true, gesture: 'spirale', spell: 'tourbillon', at: m.centroid };
    if (m.radialRatio >= s.spiralRatio) return refuse('ambigu', 'Spirale trop courte : tracez au moins un tour et demi pour le tourbillon.');
    return refuse('ambigu', 'Tracé ambigu : boucle répétée sans spirale. Un seul tour pour le cercle, une spirale pour le tourbillon.');
  }
  if (m.turns >= s.loopTurns[0] && m.turns <= s.loopTurns[1]) {
    // Closed: a full turn (an overshoot crosses the start), or nearly one whose ends meet.
    const closed = m.turns >= s.loopClosed || m.gap <= s.loopGap;
    if (closed && m.roundness >= s.loopRound && m.size >= s.loopSize) return { ok: true, gesture: 'boucle', spell: 'cercle', at: m.centroid };
    return refuse('ambigu', 'Boucle ouverte ou aplatie : fermez un tour rond pour le cercle de feu.');
  }
  if (m.deviation <= s.bent && m.turns < s.loopTurns[0]) return refuse('ambigu', 'Trait trop courbé : tracez droit pour un mur ou un souffle.');
  return refuse('inconnu', NOT_RECOGNISED);
}

export interface GestureRecognizer {
  /** A finished stroke: a result, or null while a tap waits for its second tap. */
  stroke(points: readonly StrokePoint[], unit: number): GestureResult | null;
  /** Time passes (ms, same origin as the points): a lone tap older than the delay is refused. */
  expire(now: number): GestureResult | null;
  /** A tap waits for its second tap. */
  readonly pending: boolean;
  /** Forget a waiting tap (tool change, recipe change, reset). */
  clear(): void;
}

/** Strokes in, gestures out; holds one tap for the double tap. No timer of its own. */
export function createGestureRecognizer(): GestureRecognizer {
  let tap: { at: { x: number; y: number }; t: number; unit: number } | null = null;
  const lone = (): GestureRefused => refuse('inconnu', 'Appui simple : maintenez pour une boule de feu, ou touchez deux fois pour l’étouffement.');
  return {
    get pending() { return tap !== null; },
    stroke(points, unit) {
      const result = classifyStroke(points, unit);
      if (result.ok !== 'tap') { tap = null; return result; }
      const previous = tap;
      if (previous && result.t - previous.t <= GESTURE_SETTINGS.doubleGapMs + GESTURE_SETTINGS.tapMs
        && points[0].t - previous.t <= GESTURE_SETTINGS.doubleGapMs
        && Math.hypot(result.at.x - previous.at.x, result.at.y - previous.at.y) / unit <= GESTURE_SETTINGS.doubleDistance) {
        tap = null;
        return { ok: true, gesture: 'double-appui', spell: 'etouffement', at: { x: (previous.at.x + result.at.x) / 2, y: (previous.at.y + result.at.y) / 2 } };
      }
      // A second tap too late or too far starts a new wait.
      tap = { at: result.at, t: result.t, unit };
      return previous ? lone() : null;
    },
    expire(now) {
      if (!tap || now - tap.t <= GESTURE_SETTINGS.doubleGapMs) return null;
      tap = null;
      return lone();
    },
    clear() { tap = null; },
  };
}

/** Normalised device coordinates of a CSS-pixel point in a viewport rectangle. */
export function toNdc(point: { x: number; y: number }, rect: { left: number; top: number; width: number; height: number }) {
  return { x: Math.max(-1, Math.min(1, (point.x - rect.left) / rect.width * 2 - 1)), y: Math.max(-1, Math.min(1, 1 - (point.y - rect.top) / rect.height * 2)) };
}

type Vec3 = readonly [number, number, number];

/** What the aim needs from the view: the caster, a point in the air, a point on the floor. */
export interface AimView {
  readonly origin: Vec3;
  /** Point under the pointer on the tools' vertical plane (core.pickWorld). */
  air(ndc: { x: number; y: number }): Vec3 | null;
  /** Point under the pointer on the floor of the domain, null when the ray misses it. */
  ground(ndc: { x: number; y: number }): Vec3 | null;
}

/** Spells placed on the floor; the others are aimed in the air like the tools. */
export const GROUND_SPELLS: ReadonlySet<SpellId> = new Set(['mur', 'cercle', 'tourbillon']);

/**
 * Aim of a spell at a viewport position: the caster is the camera; ground
 * spells aim at the floor under the pointer (else the air point), the others
 * at the air point. A wall drawn by a stroke lies along it: the aim's origin
 * is then set beside the wall's centre, so that the wall (laid across the
 * horizontal aim, C67) follows the stroke. Null when nothing can be aimed.
 */
export function spellAim(id: SpellId, ndc: { x: number; y: number }, view: AimView,
  along?: { from: { x: number; y: number }; to: { x: number; y: number } }): { origin: Vec3; point: Vec3 } | null {
  const point = (GROUND_SPELLS.has(id) ? view.ground(ndc) : null) ?? view.air(ndc);
  if (!point) return null;
  if (id === 'mur' && along) {
    const a = view.ground(along.from), b = view.ground(along.to);
    const dx = b && a ? b[0] - a[0] : 0, dz = b && a ? b[2] - a[2] : 0;
    const length = Math.hypot(dx, dz);
    if (a && b && length > 1e-6) {
      // Wall along (dx, dz): the aim runs across it, from one metre before the centre.
      const centre: Vec3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      const nx = dz / length, nz = -dx / length;
      return { origin: [centre[0] - nx, centre[1], centre[2] - nz], point: centre };
    }
  }
  return { origin: [view.origin[0], view.origin[1], view.origin[2]], point };
}

/** Floor point of a ray (camera position, direction) at height `floor`, inside the box; null when it misses. */
export function floorHit(from: Vec3, direction: Vec3, floor: number, min: Vec3, max: Vec3): Vec3 | null {
  if (!(direction[1] < -1e-6)) return null;
  const s = (floor - from[1]) / direction[1];
  if (!(s > 0) || !Number.isFinite(s)) return null;
  const x = from[0] + direction[0] * s, z = from[2] + direction[2] * s;
  if (x < min[0] || x > max[0] || z < min[2] || z > max[2]) return null;
  return [x, floor, z];
}
