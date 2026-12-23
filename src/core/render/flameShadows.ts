/**
 * C208: what hides the flame of the candle from the things around it.
 *
 * The light field of C125 lives in the simulated box, eight centimetres wide for the candle. The
 * things on the table stand outside it: they read the flame itself (DecorLightField.flame, the
 * brightest clusters of that very image, summed up as one ball of light: centre, power, size) and each
 * of their pixels asks how much of that ball is hidden. No shadow map, nothing read back: when the
 * flame leans, every shadow leans; when it is squashed, their edges get sharper.
 *
 * A thing that hides light is a few plain shapes standing on the table: a round one (radius from r0 at
 * the bottom to r1 at the top), a box turned around the vertical, a ball. The candle is a round one
 * whose top is the melting rim, sector by sector: the light goes through the notch the wax opens, and
 * the last millimetres of wax let red light through.
 *
 * For a shape, the margin by which the segment enters its side,
 * then its height, is compared with the radius of the ball seen from there: this is the penumbra,
 * sharp near the thing, wide far from it. CPU mirror: hiddenByRound, hiddenByBox, hiddenByBall.
 */
import * as THREE from 'three/webgpu';
import { Loop, atan, float, int, mix, smoothstep, step, uniform, uniformArray, vec2, vec3 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Node = any;
type Vec3 = readonly [number, number, number];

/** `on`: it stands on the shape listed just before: no light leaks between the two. */
export interface RoundOccluder { readonly kind: 'round'; readonly at: Vec3; readonly height: number; readonly r0: number; readonly r1: number; readonly on?: true }
export interface BoxOccluder { readonly kind: 'box'; readonly at: Vec3; readonly height: number; readonly half: readonly [number, number]; readonly yaw: number; readonly on?: true }
/** `at` is the centre; `tall` its vertical half extent. */
export interface BallOccluder { readonly kind: 'ball'; readonly at: Vec3; readonly radius: number; readonly tall: number }
export type FireOccluder = RoundOccluder | BoxOccluder | BallOccluder;

export const FLAME_SHADOW = {
  rounds: 8, boxes: 6, balls: 2,
  /** Sectors of the candle's rim kept for its shadow. */
  rim: 64,
  /** Radius of the ball of light for one deviation of the flame, sideways and upward. */
  wide: 1.5,
  /** Narrowest penumbra (m); a surface asks this far in front of itself (m). */
  sharp: 0.0004, bias: 0.0008,
  /** Depth of wax red, green and blue light still cross under the rim (m), and their share. */
  wax: [0.004, 0.0024, 0.0012], through: 0.42,
  /** Dish of the candle: radius at the table, at its lip, and height (m). */
  dish: [0.034, 0.0447, 0.0078],
  /** Clusters summed, brightest first. */
  lights: 8,
} as const;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const soft = (margin: number, width: number) => { const t = clamp01((margin + width) / (2 * width)); return t * t * (3 - 2 * t); };

/** Common end of a standing shape: `margin` sideways, segment inside its side between `ta` and `tb`. */
function standing(from: Vec3, d: Vec3, margin: number, ta: number, tb: number, y0: number, y1: number, side: number, up: number): number {
  if (tb <= 0 || ta >= 1) return 0;
  const { sharp } = FLAME_SHADOW, a = clamp01(ta), b = clamp01(tb), flat = Math.hypot(d[0], d[2]) / Math.hypot(...d);
  const ya = from[1] + d[1] * a, yb = from[1] + d[1] * b, low = ya < yb ? a : b, high = ya < yb ? b : a;
  return soft(margin, Math.max(side * (a + b) / 2, sharp)) * soft((y1 - Math.min(ya, yb)) * flat, Math.max(up * low, sharp)) * soft((Math.max(ya, yb) - y0) * flat, Math.max(up * high, sharp));
}

/** Share of a ball of light centred at `from + d` hidden from `from`; `side` and `up` are its radii. */
export function hiddenByRound(shape: Omit<RoundOccluder, 'kind'>, from: Vec3, d: Vec3, side: number, up: number): number {
  const ox = from[0] - shape.at[0], oz = from[2] - shape.at[2], dd = Math.max(d[0] ** 2 + d[2] ** 2, 1e-12), t = -(ox * d[0] + oz * d[2]) / dd, near = clamp01(t);
  const share = clamp01((from[1] + d[1] * near - shape.at[1]) / shape.height), r = shape.r0 + (shape.r1 - shape.r0) * share;
  const gap2 = (ox + d[0] * t) ** 2 + (oz + d[2] * t) ** 2, reach = r + Math.max(side * near, FLAME_SHADOW.sharp), half = Math.sqrt(Math.max(reach * reach - gap2, 0) / dd);
  return standing(from, d, r - Math.sqrt(gap2), t - half, t + half, shape.at[1], shape.at[1] + shape.height, side, up);
}

export function hiddenByBox(shape: Omit<BoxOccluder, 'kind'>, from: Vec3, d: Vec3, side: number, up: number): number {
  const c = Math.cos(shape.yaw), s = Math.sin(shape.yaw), [hx, hz] = shape.half, ox = from[0] - shape.at[0], oz = from[2] - shape.at[2];
  const px = c * ox - s * oz, pz = s * ox + c * oz, safe = (v: number) => (Math.abs(v) < 1e-7 ? 1e-7 : v), dx = safe(c * d[0] - s * d[2]), dz = safe(s * d[0] + c * d[2]), l = Math.hypot(dx, dz);
  const margin = (hx * Math.abs(dz) + hz * Math.abs(dx) - Math.abs(pz * dx - px * dz)) / l;
  const near = clamp01(-(px * dx + pz * dz) / (l * l)), w = Math.max(side * near, FLAME_SHADOW.sharp);
  const x1 = (-hx - w - px) / dx, x2 = (hx + w - px) / dx, z1 = (-hz - w - pz) / dz, z2 = (hz + w - pz) / dz;
  let ta = Math.max(Math.min(x1, x2), Math.min(z1, z2)), tb = Math.min(Math.max(x1, x2), Math.max(z1, z2));
  if (ta > tb) ta = tb = (ta + tb) / 2;
  return standing(from, d, margin, ta, tb, shape.at[1], shape.at[1] + shape.height, side, up);
}

export function hiddenByBall(shape: Omit<BallOccluder, 'kind'>, from: Vec3, d: Vec3, side: number): number {
  const k = shape.radius / shape.tall, o = [from[0] - shape.at[0], (from[1] - shape.at[1]) * k, from[2] - shape.at[2]], e = [d[0], d[1] * k, d[2]];
  const t = clamp01(-(o[0] * e[0] + o[1] * e[1] + o[2] * e[2]) / (e[0] ** 2 + e[1] ** 2 + e[2] ** 2));
  return soft(shape.radius - Math.hypot(o[0] + e[0] * t, o[1] + e[1] * t, o[2] + e[2] * t), Math.max(side * t, FLAME_SHADOW.sharp));
}

const alive: Node = float(1);

/** Marks a material of the decor: it is lit by the flame itself, with these shadows (FireFieldLight). */
export function litByFlame<T extends THREE.Material>(material: T): T {
  material.userData.litByFlame = true;
  // A plain material that does not move is not sent its uniforms again, unless it holds a node: the
  // shadows would keep the shape of the first image.
  (material as Node).flameNode = alive;
  // The renderer's cache ignores userData: without a key of its own, a plain material would share this program.
  material.customProgramCacheKey = () => 'c208-lit-by-flame';
  return material;
}

const vectors = (count: number) => Array.from({ length: count }, () => new THREE.Vector4());

/** The shapes in force, as uniforms: a new decor or a melted rim compiles nothing. */
export class FlameShadows {
  private readonly values = { rounds: vectors(FLAME_SHADOW.rounds * 2), boxes: vectors(FLAME_SHADOW.boxes * 2), balls: vectors(FLAME_SHADOW.balls * 2), rim: vectors(FLAME_SHADOW.rim / 4) };
  private readonly nodes: Record<'rounds' | 'boxes' | 'balls' | 'rim', Node> = {
    rounds: uniformArray(this.values.rounds, 'vec4'), boxes: uniformArray(this.values.boxes, 'vec4'), balls: uniformArray(this.values.balls, 'vec4'), rim: uniformArray(this.values.rim, 'vec4'),
  };
  private readonly piledValues = vectors(Math.ceil(FLAME_SHADOW.boxes / 4));
  private readonly piled: Node = uniformArray(this.piledValues, 'vec4');
  private readonly counts = { rounds: uniform(0, 'int'), boxes: uniform(0, 'int'), balls: uniform(0, 'int') };
  /** Foot of the candle and its radius; radius 0: no candle. */
  readonly candle = uniform(new THREE.Vector4(0, 0, 0, 0));
  /** Height of the glow of the wax above the foot. */
  readonly glow = uniform(0);

  /** A decor has given its shapes. */
  get dressed(): boolean { return Object.values(this.counts).some((count) => count.value > 0); }

  setOccluders(shapes: readonly FireOccluder[], origin: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }): void {
    const n = { rounds: 0, boxes: 0, balls: 0 };
    for (const shape of shapes) {
      const list = `${shape.kind}${shape.kind === 'box' ? 'es' : 's'}` as keyof typeof n, i = n[list]++;
      if (i >= FLAME_SHADOW[list]) throw new RangeError(`Trop d’objets qui font de l’ombre : ${FLAME_SHADOW[list]} au plus (${shape.kind}).`);
      const x = shape.at[0] + origin.x, y = shape.at[1] + origin.y, z = shape.at[2] + origin.z, a = this.values[list][i * 2], b = this.values[list][i * 2 + 1];
      if (shape.kind === 'ball') { a.set(x, y, z, shape.radius); b.set(shape.radius / shape.tall, 0, 0, 0); } else {
        a.set(x, z, y, y + shape.height);
        if (shape.kind === 'round') b.set(shape.r0, shape.r1, shape.on ? 1 : 0, 0); else { b.set(shape.half[0], shape.half[1], Math.cos(shape.yaw), Math.sin(shape.yaw)); this.piledValues[i >> 2].setComponent(i & 3, shape.on ? 1 : 0); }
      }
    }
    for (const list of ['rounds', 'boxes', 'balls'] as const) this.counts[list].value = n[list];
  }

  /** The candle as its wax stands now; undefined: none. */
  setCandle(foot?: Vec3, radius = 0, rim?: ArrayLike<number>, level = 0): void {
    if (!foot || !rim) { this.candle.value.set(0, 0, 0, 0); return; }
    this.candle.value.set(foot[0], foot[1], foot[2], radius);
    this.glow.value = level;
    const { rim: count } = FLAME_SHADOW, wide = rim.length / count;
    for (let i = 0; i < count; i += 1) {
      let sum = 0;
      for (let k = 0; k < wide; k += 1) sum += rim[i * wide + k];
      this.values.rim[i >> 2].setComponent(i & 3, sum / wide);
    }
  }

  /** Height of the rim at an angle, between two sectors. */
  private rimAt(angle: Node): Node {
    const at: Node = angle.div(Math.PI * 2).add(1).fract().mul(FLAME_SHADOW.rim).sub(0.5).add(FLAME_SHADOW.rim).toVar(), low: Node = int(at.floor()).toVar();
    const read = (i: Node): Node => { const k: Node = i.mod(FLAME_SHADOW.rim); return this.nodes.rim.element(k.div(4)).element(k.mod(4)); };
    return mix(read(low), read(low.add(1)), at.fract());
  }

  private static soft(margin: Node, width: Node): Node { return smoothstep(width.negate(), width, margin); }

  private standing(from: Node, d: Node, margin: Node, ta: Node, tb: Node, y0: Node, y1: Node | ((a: Node) => Node), side: Node, up: Node): { hidden: Node; under: Node } {
    const { sharp } = FLAME_SHADOW, a: Node = ta.clamp(0, 1).toVar(), b: Node = tb.clamp(0, 1).toVar();
    const top = typeof y1 === 'function' ? y1(a) : y1, flat: Node = d.xz.length().div(d.length());
    // Going to the light the segment climbs or goes down: its lowest point is at one end.
    const down: Node = step(d.y, 0), low: Node = mix(a, b, down).toVar(), high: Node = mix(b, a, down).toVar();
    const under: Node = top.sub(from.y.add(d.y.mul(low))).mul(flat).toVar(), over: Node = from.y.add(d.y.mul(high)).sub(y0).mul(flat);
    const hidden = FlameShadows.soft(margin, side.mul(a.add(b).mul(0.5)).max(sharp)).mul(FlameShadows.soft(under, up.mul(low).max(sharp))).mul(FlameShadows.soft(over, up.mul(high).max(sharp)))
      .mul(step(1e-7, tb)).mul(step(ta, 1 - 1e-7));
    return { hidden, under };
  }

  private round(from: Node, d: Node, centre: Node, y0: Node, y1: Node, r0: Node, r1: Node, side: Node, up: Node, rim?: (a: Node) => Node): { hidden: Node; under: Node } {
    const o: Node = from.xz.sub(centre).toVar(), dd: Node = d.xz.dot(d.xz).max(1e-12).toVar(), t: Node = o.dot(d.xz).negate().div(dd).toVar(), near: Node = t.clamp(0, 1).toVar();
    const r: Node = mix(r0, r1, from.y.add(d.y.mul(near)).sub(y0).div(y1.sub(y0)).clamp(0, 1)).toVar(), gap: Node = o.add(d.xz.mul(t)).length().toVar();
    const reach: Node = r.add(side.mul(near).max(FLAME_SHADOW.sharp)), half: Node = reach.mul(reach).sub(gap.mul(gap)).max(0).div(dd).sqrt().toVar();
    return this.standing(from, d, r.sub(gap), t.sub(half), t.add(half), y0, rim ?? y1, side, up);
  }

  /** Share of the ball of light at `from + d` that reaches `from`, per colour. Inside an open stack. */
  open(from: Node, d: Node, side: Node, up: Node): Node {
    const { rounds, boxes, balls } = this.nodes;
    const open: Node = float(1).toVar(), pile: Node = float(0).toVar();
    // Shapes standing on one another hide different parts of the light: their shares add up.
    const hide = (hidden: Node, on: Node) => {
      open.mulAssign(mix(pile.min(1).oneMinus(), float(1), on));
      pile.assign(pile.mul(on).add(hidden));
    };
    Loop({ start: int(0), end: this.counts.rounds, type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
      const a: Node = rounds.element(i.mul(2)).toVar(), b: Node = rounds.element(i.mul(2).add(1)).toVar();
      hide(this.round(from, d, a.xy, a.z, a.w, b.x, b.y, side, up).hidden.toVar(), b.z);
    });
    Loop({ start: int(0), end: this.counts.boxes, type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
      const a: Node = boxes.element(i.mul(2)).toVar(), b: Node = boxes.element(i.mul(2).add(1)).toVar(), o: Node = from.xz.sub(a.xy).toVar();
      const turn = (v: Node): Node => vec2(b.z.mul(v.x).sub(b.w.mul(v.y)), b.w.mul(v.x).add(b.z.mul(v.y)));
      const p: Node = turn(o).toVar(), raw: Node = turn(d.xz).toVar(), e: Node = mix(raw, vec2(1e-7), step(raw.abs(), vec2(1e-7))).toVar(), l: Node = e.length().toVar();
      const margin: Node = b.x.mul(e.y.abs()).add(b.y.mul(e.x.abs())).sub(p.y.mul(e.x).sub(p.x.mul(e.y)).abs()).div(l);
      const grown: Node = b.xy.add(side.mul(p.dot(e).negate().div(l.mul(l)).clamp(0, 1)).max(FLAME_SHADOW.sharp)).toVar();
      const one: Node = grown.negate().sub(p).div(e).toVar(), two: Node = grown.sub(p).div(e).toVar(), first: Node = one.min(two).toVar(), last: Node = one.max(two).toVar();
      const ta: Node = first.x.max(first.y).toVar(), tb: Node = last.x.min(last.y).toVar(), middle: Node = ta.add(tb).mul(0.5).toVar();
      hide(this.standing(from, d, margin, ta.min(middle), tb.max(middle), a.z, a.w, side, up).hidden.toVar(), this.piled.element(i.div(4)).element(i.mod(4)));
    });
    open.mulAssign(pile.min(1).oneMinus());
    Loop({ start: int(0), end: this.counts.balls, type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
      const a: Node = balls.element(i.mul(2)).toVar(), k: Node = vec3(1, balls.element(i.mul(2).add(1)).x, 1).toVar();
      const o: Node = from.sub(a.xyz).mul(k).toVar(), e: Node = d.mul(k).toVar(), t: Node = o.dot(e).negate().div(e.dot(e)).clamp(0, 1).toVar();
      open.mulAssign(FlameShadows.soft(a.w.sub(o.add(e.mul(t)).length()), side.mul(t).max(FLAME_SHADOW.sharp)).oneMinus());
    });
    return open;
  }

  /** The same for the candle, whose wax lets a little red through. */
  openCandle(from: Node, d: Node, side: Node, up: Node): Node {
    const c: Node = this.candle;
    const { hidden, under } = this.round(from, d, c.xz, c.y, c.y.add(1), c.w, c.w, side, up, (a) => {
      const at: Node = from.xz.add(d.xz.mul(a)).sub(c.xz).toVar();
      return c.y.add(this.rimAt(atan(at.y, at.x)));
    });
    const through: Node = under.max(0).negate().div(vec3(...FLAME_SHADOW.wax)).exp().mul(FLAME_SHADOW.through);
    const [low, lip, tall] = FLAME_SHADOW.dish, dish = this.round(from, d, c.xz, c.y, c.y.add(tall), float(low), float(lip), side, up).hidden;
    return vec3(1).sub(through.oneMinus().mul(hidden).mul(step(1e-6, c.w))).mul(dish.mul(step(1e-6, c.w)).oneMinus());
  }

  /** Share of the room's faint light a surface receives beside the things: darker where they touch. */
  ambientOpen(from: Node, normal: Node): Node {
    const open: Node = float(1).toVar(), at: Node = from.add(normal.mul(0.009)).toVar(), { rounds, boxes, balls } = this.nodes;
    const near = (distance: Node) => open.mulAssign(smoothstep(-0.006, 0.02, distance).mul(0.75).add(0.25));
    const level = (y0: Node, y1: Node): Node => y0.sub(at.y).max(at.y.sub(y1));
    Loop({ start: int(0), end: this.counts.rounds, type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
      const a: Node = rounds.element(i.mul(2)).toVar(), b: Node = rounds.element(i.mul(2).add(1)).toVar();
      near(vec2(at.xz.sub(a.xy).length().sub(mix(b.x, b.y, at.y.sub(a.z).div(a.w.sub(a.z)).clamp(0, 1))), level(a.z, a.w)).max(0).length());
    });
    Loop({ start: int(0), end: this.counts.boxes, type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
      const a: Node = boxes.element(i.mul(2)).toVar(), b: Node = boxes.element(i.mul(2).add(1)).toVar(), o: Node = at.xz.sub(a.xy).toVar();
      near(vec3(b.z.mul(o.x).sub(b.w.mul(o.y)).abs().sub(b.x), b.w.mul(o.x).add(b.z.mul(o.y)).abs().sub(b.y), level(a.z, a.w)).max(0).length());
    });
    Loop({ start: int(0), end: this.counts.balls, type: 'int', condition: '<' }, ({ i }: { i: Node }) => {
      const a: Node = balls.element(i.mul(2)).toVar();
      near(at.sub(a.xyz).length().sub(a.w).max(0));
    });
    return open;
  }
}
