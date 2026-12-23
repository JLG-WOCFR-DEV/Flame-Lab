/**
 * C207: surfaces of the melting candle, rewritten in place from the state of the wax (candleMelt.ts).
 * CPU only, no three.js: closed rings of `SECTORS` points for the wax, its pool and the wick.
 */
import { CANDLE_MELT, wickPoint, type CandleMelt } from '../candleMelt.ts';

const { sectors: SECTORS } = CANDLE_MELT, TAU = Math.PI * 2;
/** Rings: side, rounded crest, bowl under the pool. */
const SIDE = 88, CREST = 7, BOWL = 15;
export const WAX_RINGS = SIDE + CREST + BOWL;
const POOL_RINGS = 18, WICK_RINGS = 46, WICK_SIDES = 14;
const LIP = 0.0014, BOWL_DEPTH = 0.0032, FOOT_HEIGHT = 0.0036;
/** Directions around the candle the light is read in. */
export const ENTRIES = 16;
const cos = Float32Array.from({ length: SECTORS }, (_, i) => Math.cos(i / SECTORS * TAU)), sin = Float32Array.from({ length: SECTORS }, (_, i) => Math.sin(i / SECTORS * TAU));

/** One closed-ring surface; `wet` is 1 where the wax is liquid. */
export interface RingSurface { readonly rings: number; readonly sides: number; readonly position: Float32Array; readonly normal: Float32Array; readonly wet: Float32Array; readonly index: Uint32Array }

function surface(rings: number, sides: number): RingSurface {
  const index = new Uint32Array((rings - 1) * sides * 6);
  let k = 0;
  for (let ring = 1; ring < rings; ring += 1) for (let s = 0; s < sides; s += 1) {
    const a = (ring - 1) * sides + s, b = (ring - 1) * sides + (s + 1) % sides;
    index[k++] = a; index[k++] = a + sides; index[k++] = b; index[k++] = b; index[k++] = a + sides; index[k++] = b + sides;
  }
  return { rings, sides, position: new Float32Array(rings * sides * 3), normal: new Float32Array(rings * sides * 3), wet: new Float32Array(rings * sides), index };
}

/** Normals from the neighbours of each point; a ring that closes on a point borrows the one before. */
function shade({ rings, sides, position: p, normal: n }: RingSurface): void {
  for (let ring = 0; ring < rings; ring += 1) {
    const up = Math.min(rings - 1, ring + 1) * sides, down = Math.max(0, ring - 1) * sides;
    for (let s = 0; s < sides; s += 1) {
      const a = (ring * sides + (s + 1) % sides) * 3, b = (ring * sides + (s + sides - 1) % sides) * 3, c = (up + s) * 3, d = (down + s) * 3, o = (ring * sides + s) * 3;
      const ux = p[a] - p[b], uy = p[a + 1] - p[b + 1], uz = p[a + 2] - p[b + 2], vx = p[c] - p[d], vy = p[c + 1] - p[d + 1], vz = p[c + 2] - p[d + 2];
      let x = vy * uz - vz * uy, y = vz * ux - vx * uz, z = vx * uy - vy * ux;
      const l = Math.hypot(x, y, z);
      if (l > 1e-14) { x /= l; y /= l; z /= l; } else if (ring > 0) { x = n[o - sides * 3]; y = n[o - sides * 3 + 1]; z = n[o - sides * 3 + 2]; } else { x = 0; y = -1; z = 0; }
      n[o] = x; n[o + 1] = y; n[o + 2] = z;
    }
  }
}

export class CandleShape {
  readonly wax = surface(WAX_RINGS, SECTORS);
  readonly pool = surface(POOL_RINGS, SECTORS);
  /** The wick's `wet` is the share along its exposed part, negative under the wax. */
  readonly wick = surface(WICK_RINGS, WICK_SIDES);
  /** Where the flame's light enters the wax: 16 directions × (bowl, pool, crest), as x, y, z, weight. */
  readonly entries = new Float32Array(ENTRIES * 3 * 4);
  private readonly swell = new Float32Array(SIDE * SECTORS);
  private readonly shine = new Float32Array(SIDE * SECTORS);

  private readonly melt: CandleMelt;

  constructor(melt: CandleMelt) { this.melt = melt; this.update(); this.updateWick(); }

  update(): void {
    this.writeWax(); shade(this.wax);
    this.writePool(); shade(this.pool);
    this.writeEntries();
  }

  /** Radius of the plain side at a share of the height. */
  private side(i: number, share: number): number {
    return this.melt.spec.radius * (1.004 - 0.01 * share + 0.005 * Math.sin(i / SECTORS * TAU * 2 + 1) + 0.003 * Math.sin(i / SECTORS * TAU * 5));
  }

  private writeWax(): void {
    const { melt, swell, shine, wax: { position: p, wet } } = this, { rim, coat, fresh } = melt, rowHeight = melt.height / CANDLE_MELT.rows, rows = CANDLE_MELT.rows;
    swell.fill(0); shine.fill(0);
    const rowOf = (i: number, ring: number) => { const t = ring / (SIDE - 1); return (rim[i] - LIP) * t * (0.45 + 0.55 * t); };
    // The heads of the runs still going down.
    for (const run of melt.runs) {
      const centre = run.angle / TAU * SECTORS, size = 0.0017 * Math.cbrt(Math.max(0.1, run.volume / CANDLE_MELT.run)), arc = TAU / SECTORS * melt.spec.radius;
      for (let k = -8; k <= 8; k += 1) {
        const i = ((Math.round(centre) + k) % SECTORS + SECTORS) % SECTORS, across = ((Math.round(centre) + k - centre) * arc / (size * 1.05)) ** 2;
        if (across > 5) continue;
        for (let ring = 0; ring < SIDE; ring += 1) {
          const dy = rowOf(i, ring) - run.y - size * 0.4, g = Math.exp(-across - (dy / (dy > 0 ? size * 2.1 : size)) ** 2);
          if (g < 0.01) continue;
          swell[ring * SECTORS + i] = Math.max(swell[ring * SECTORS + i], size * 0.8 * g); shine[ring * SECTORS + i] = Math.max(shine[ring * SECTORS + i], Math.min(1, g * 2.5));
        }
      }
    }
    for (let i = 0; i < SECTORS; i += 1) {
      const h = rim[i], spread = melt.spread(i);
      let own = 0, away = Math.abs(i - melt.spilling); away = melt.spilling < 0 ? 99 : Math.min(away, SECTORS - away);
      const pour = Math.exp(-((away / 3) ** 2));
      for (let ring = 0; ring < SIDE; ring += 1) {
        const y = rowOf(i, ring), cell = ring * SECTORS + i, r = Math.max(0, Math.min(rows - 1.001, y / rowHeight - 0.5)), j = Math.floor(r), v = r - j;
        const over = coat[j * SECTORS + i] * (1 - v) + coat[(j + 1) * SECTORS + i] * v;
        own = this.side(i, y / melt.spec.rim) + over + swell[cell];
        if (spread > 0 && y < FOOT_HEIGHT) own += spread * Math.sqrt(1 - (y / FOOT_HEIGHT) ** 2);
        p[cell * 3] = cos[i] * own; p[cell * 3 + 1] = y; p[cell * 3 + 2] = sin[i] * own;
        wet[cell] = Math.min(1, Math.max(shine[cell], fresh[j * SECTORS + i] * (1 - v) + fresh[(j + 1) * SECTORS + i] * v, pour * Math.max(0, 1 - (h - y) / 0.004)));
      }
      for (let ring = 0; ring < CREST; ring += 1) {
        const cell = (SIDE + ring) * SECTORS + i, turn = (ring + 1) / CREST * Math.PI / 2, r = own - LIP * (1 - Math.cos(turn));
        p[cell * 3] = cos[i] * r; p[cell * 3 + 1] = h - LIP + LIP * Math.sin(turn); p[cell * 3 + 2] = sin[i] * r;
        wet[cell] = Math.min(1, Math.max(pour, melt.liquid * 0.55 * (ring + 1) / CREST));
      }
      const floor = Math.max(0.0016, melt.level - BOWL_DEPTH), inner = own - LIP;
      for (let ring = 0; ring < BOWL; ring += 1) {
        const cell = (SIDE + CREST + ring) * SECTORS + i, share = 1 - ((ring + 1) / BOWL) ** 1.6, y = floor + (h - floor) * share ** 7;
        p[cell * 3] = cos[i] * inner * share; p[cell * 3 + 1] = y; p[cell * 3 + 2] = sin[i] * inner * share;
        wet[cell] = melt.liquid;
      }
    }
  }

  private writePool(): void {
    const { melt, pool: { position: p, wet } } = this, { level, rim } = melt;
    for (let i = 0; i < SECTORS; i += 1) {
      const edge = melt.spec.radius - LIP * 0.8, brim = Math.min(level, rim[i] + 0.0003);
      for (let ring = 0; ring < POOL_RINGS; ring += 1) {
        const cell = ring * SECTORS + i, share = (1 - ring / (POOL_RINGS - 1)) ** 1.5, r = edge * share;
        // The liquid climbs a little on the wick, and bends over the notch it spills through.
        p[cell * 3] = cos[i] * r; p[cell * 3 + 1] = level - (level - brim) * share ** 12 + 0.0008 * Math.exp(-r / 0.0011); p[cell * 3 + 2] = sin[i] * r;
        wet[cell] = melt.liquid;
      }
    }
  }

  private writeEntries(): void {
    const { melt, entries: e } = this, r = melt.spec.radius - LIP;
    for (let k = 0; k < ENTRIES; k += 1) {
      let h = 0; for (let i = -8; i <= 8; i += 1) h += melt.rim[(k * SECTORS / ENTRIES + i + SECTORS) % SECTORS] / 17;
      const x = Math.cos(k / ENTRIES * TAU), z = Math.sin(k / ENTRIES * TAU);
      e.set([x * r * 0.93, (melt.level + h) / 2, z * r * 0.93, 1], k * 12);
      e.set([x * r * 0.5, melt.level - 0.0015, z * r * 0.5, 0.8], k * 12 + 4);
      e.set([x * r, h, z * r, 0.5], k * 12 + 8);
    }
  }

  /** Charred braid, from inside the wax to its curled tip; origin at the surface of the pool. */
  updateWick(): void {
    const { length, curl } = this.melt.wick, { position: p, wet } = this.wick;
    for (let ring = 0; ring < WICK_RINGS; ring += 1) {
      const share = ring / (WICK_RINGS - 1) * 1.36 - 0.36, held = Math.min(0.999, Math.max(0, share));
      const at = [...wickPoint(length, curl, held)], next = wickPoint(length, curl, held + 0.001);
      if (share < 0) at[1] += share * length;
      let ty = next[1] - (share < 0 ? 0 : at[1]), tx = next[0] - at[0]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      // Fine at the root, frayed near the tip, closed at its end.
      const bulge = 1 + 0.3 * Math.exp(-(((share - 0.88) / 0.1) ** 2)) - 0.12 * Math.exp(-(((share - 0.45) / 0.2) ** 2));
      const close = share > 0.95 ? Math.sqrt(Math.max(0, 1 - ((share - 0.95) / 0.05) ** 2)) : 1;
      for (let s = 0; s < WICK_SIDES; s += 1) {
        const a = s / WICK_SIDES * TAU, braid = 1 + 0.07 * Math.sin(a * 3 + ring * 1.7) + 0.06 * Math.sin(a * 2 - ring * 1.3) + 0.04 * Math.sin(ring * 5.3 + a);
        const r = 0.00078 * bulge * close * braid, u = Math.cos(a) * r, v = Math.sin(a) * r, cell = ring * WICK_SIDES + s;
        // Across the plane of the curl, and along its own normal.
        p[cell * 3] = at[0] + u * ty * 0.951 - v * 0.309; p[cell * 3 + 1] = at[1] - u * tx; p[cell * 3 + 2] = at[2] + u * ty * 0.309 + v * 0.951;
        wet[cell] = share;
      }
    }
    shade(this.wick);
  }
}
