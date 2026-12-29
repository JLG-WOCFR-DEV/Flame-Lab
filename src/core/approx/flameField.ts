/**
 * C218: the picture of the fire for the approximate engine. Every puff is laid as a tongue, stretched along its
 * projected velocity and pointed at its tip, in a small grid of numbers; a noise carried by the gas folds that
 * grid and opens dark gaps; one ramp turns it into colours. Nothing here touches a canvas or the simulation.
 * No allocation per frame, and a bounded amount of work whatever the zoom.
 */
import { BLACKBODY_TEMPERATURE_MAX_K, BLACKBODY_TEMPERATURE_MIN_K, blackbodyChromaticityRec709 } from '../../shared/blackbody.ts';
import { blackbodyLutCoordinate, type FlameRenderParams } from '../render/flameShading.ts';

/** Cells of the grid, from a comfortable machine to a struggling one. */
export const FIELD_BUDGETS = [100_000, 56_000, 30_000] as const;
/** Cells written per frame by all the tongues together, before the grid gets coarser. */
export const SPLAT_BUDGET = 420_000;
const RAMP = 512;
const RAMP_MAX = 4;
const TILE = 256;
const MASK = TILE - 1;

/** Tileable value noise on a lattice of `cells`, smooth, in [0, 1]. */
function tile(cells: number, seed: number): Float32Array {
  const lattice = new Float32Array(cells * cells);
  let state = seed >>> 0;
  for (let i = 0; i < lattice.length; i += 1) { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; lattice[i] = state / 4294967296; }
  const out = new Float32Array(TILE * TILE);
  for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) {
    const u = x * cells / TILE, v = y * cells / TILE, iu = Math.floor(u), iv = Math.floor(v);
    const fu = u - iu, fv = v - iv, su = fu * fu * (3 - 2 * fu), sv = fv * fv * (3 - 2 * fv);
    const at = (a: number, b: number) => lattice[(b % cells) * cells + a % cells];
    out[y * TILE + x] = (at(iu, iv) * (1 - su) + at(iu + 1, iv) * su) * (1 - sv) + (at(iu, iv + 1) * (1 - su) + at(iu + 1, iv + 1) * su) * sv;
  }
  return out;
}

/** Displacement (two channels) and tongues: ridges of a smooth noise, 1 on a crest and 0 between two. */
export function flameNoise(): { readonly bend: Float32Array; readonly sway: Float32Array; readonly ridge: Float32Array } {
  const a = tile(16, 11), b = tile(16, 29), wide = tile(16, 47), fine = tile(32, 83);
  const ridge = new Float32Array(TILE * TILE);
  for (let i = 0; i < ridge.length; i += 1) {
    const n = wide[i] * 0.7 + fine[i] * 0.3;
    ridge[i] = Math.max(0, 1 - Math.abs(2 * n - 1) * 2.1);
  }
  for (let i = 0; i < a.length; i += 1) { a[i] = a[i] * 2 - 1; b[i] = b[i] * 2 - 1; }
  return { bend: a, sway: b, ridge };
}

export type RampColour = Pick<FlameRenderParams, 'kelvinBase' | 'kelvinPerHeat'>;

/** Colour of the fire by strength: deep orange rim, yellow body, pale core. Same blackbody as every engine. */
export function flameRamp(colour: RampColour, out = new Uint8ClampedArray((RAMP + 1) * 3)): Uint8ClampedArray {
  for (let i = 0; i <= RAMP; i += 1) {
    const strength = i / RAMP * RAMP_MAX;
    const lut = blackbodyLutCoordinate(0.8 + strength * 0.46, colour);
    const rgb = blackbodyChromaticityRec709(BLACKBODY_TEMPERATURE_MIN_K + lut * (BLACKBODY_TEMPERATURE_MAX_K - BLACKBODY_TEMPERATURE_MIN_K));
    // A soft toe: the rim dies in dark red instead of ending on a step.
    const toe = strength / (strength + 0.14);
    const top = Math.max(1e-6, rgb[0], rgb[1], rgb[2]);
    for (let c = 0; c < 3; c += 1) out[i * 3 + c] = 255 * Math.pow(1 - Math.exp(-Math.max(0, rgb[c]) / top * strength * 0.95 * toe), 1 / 2.2);
  }
  return out;
}

export interface FieldLook {
  /** Pixels between two crests of the flame. */
  readonly grain: number;
  /** Fold of the edges, in pixels, and depth of the dark gaps (0..1). */
  readonly fold: number;
  readonly gaps: number;
  /** Direction of the flow on the screen, unit, and distance the gas has covered, in pixels. */
  readonly dirX: number; readonly dirY: number; readonly drift: number;
  /** Anchor of the noise on the screen. */
  readonly originX: number; readonly originY: number;
  /** Grey of the smoke, 0..255, and what the fire lends it. */
  readonly smoke: number; readonly warmth: number;
  /** C222: optional RCAS 5-taps sharpening strength (0..1, default 0 = untouched C218 output). */
  readonly sharpen?: number;
  /** C222: optional soft depth occlusion feather band in world units (default 0.04). */
  readonly depthFeather?: number;
}

export class FlameField {
  /** Pixels per cell of the frame under way. */
  cell = 1;
  width = 0; height = 0;
  /** Cells to show, [x0, x1[ × [y0, y1[; empty when x1 <= x0. */
  x0 = 0; y0 = 0; x1 = 0; y1 = 0;
  readonly maxWidth: number; readonly maxHeight: number;
  readonly pixels: Uint8ClampedArray<ArrayBuffer>;
  private readonly fire: Float32Array;
  private readonly smoke: Float32Array;
  private readonly blue: Float32Array;
  private readonly solidDepth: Float32Array;
  private readonly fireDepth: Float32Array;
  private readonly scratch: Uint8ClampedArray<ArrayBuffer>;
  private readonly ramp = new Uint8ClampedArray((RAMP + 1) * 3);
  private rampBase = NaN; private rampSlope = NaN;
  private readonly noise = flameNoise();

  readonly screenWidth: number; readonly screenHeight: number;

  constructor(screenWidth: number, screenHeight: number, budget: number = FIELD_BUDGETS[0]) {
    this.screenWidth = screenWidth; this.screenHeight = screenHeight;
    const cell = Math.max(2, Math.sqrt(screenWidth * screenHeight / budget));
    this.maxWidth = Math.ceil(screenWidth / cell) + 1;
    this.maxHeight = Math.ceil(screenHeight / cell) + 1;
    const n = this.maxWidth * this.maxHeight;
    this.fire = new Float32Array(n); this.smoke = new Float32Array(n); this.blue = new Float32Array(n);
    this.solidDepth = new Float32Array(n); this.fireDepth = new Float32Array(n);
    this.pixels = new Uint8ClampedArray(n * 4);
    this.scratch = new Uint8ClampedArray(n * 4);
    this.begin(0);
  }

  /** Opens a frame. `area` is what the tongues will cover, in square pixels: a close view gets a coarser grid, never a slower one. */
  begin(area: number): void {
    const finest = Math.max(2, this.screenWidth / (this.maxWidth - 1), this.screenHeight / (this.maxHeight - 1));
    // By eighths of a pixel, so that the grid keeps its size from one frame to the next.
    this.cell = Math.max(finest, Math.ceil(Math.sqrt(area / SPLAT_BUDGET) * 8) / 8);
    this.width = Math.min(this.maxWidth, Math.ceil(this.screenWidth / this.cell) + 1);
    this.height = Math.min(this.maxHeight, Math.ceil(this.screenHeight / this.cell) + 1);
    const n = this.width * this.height;
    this.fire.fill(0, 0, n); this.smoke.fill(0, 0, n); this.blue.fill(0, 0, n);
    this.solidDepth.fill(Infinity, 0, n); this.fireDepth.fill(Infinity, 0, n);
    this.x0 = this.width; this.y0 = this.height; this.x1 = 0; this.y1 = 0;
  }

  /**
   * C222: rasterise a projected capsule (log, pole, candle body) into the coarse solid depth buffer.
   * Coordinates and radii are in screen pixels; depths and `worldRadius` are in camera world units.
   */
  occludeCapsule(
    x1: number, y1: number, d1: number, r1: number,
    x2: number, y2: number, d2: number, r2: number,
    worldRadius: number,
  ): void {
    if (d1 <= 0 && d2 <= 0) return;
    const s = 1 / this.cell;
    const ax = x1 * s, ay = y1 * s, bx = x2 * s, by = y2 * s;
    const ra = Math.max(0.5, r1 * s), rb = Math.max(0.5, r2 * s);
    const rMax = Math.max(ra, rb);
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - rMax));
    const x1i = Math.min(this.width, Math.ceil(Math.max(ax, bx) + rMax));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - rMax));
    const y1i = Math.min(this.height, Math.ceil(Math.max(ay, by) + rMax));
    if (x1i <= x0 || y1i <= y0) return;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    const invLen2 = len2 > 1e-6 ? 1 / len2 : 0;
    const frontBulge = Math.max(0, worldRadius) * 0.45;
    const { solidDepth, width } = this;
    for (let j = y0; j < y1i; j += 1) {
      const py = j + 0.5;
      let i = j * width + x0;
      for (let k = x0; k < x1i; k += 1, i += 1) {
        const px = k + 0.5;
        let t = invLen2 > 0 ? ((px - ax) * dx + (py - ay) * dy) * invLen2 : 0;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const r = ra + (rb - ra) * t;
        const ex = px - (ax + dx * t), ey = py - (ay + dy * t);
        const dist2 = ex * ex + ey * ey;
        const r2lim = r * r;
        if (dist2 > r2lim) continue;
        const dNorm2 = dist2 / r2lim;
        let surf = d1 + (d2 - d1) * t - frontBulge * Math.sqrt(Math.max(0, 1 - dNorm2));
        if (surf < 0.001) surf = 0.001;
        if (surf < solidDepth[i]) solidDepth[i] = surf;
      }
    }
  }

  /**
   * C222: rasterise a convex screen-space polygon into the coarse solid depth buffer.
   * `verts` holds `count` triples `(sx, sy, depth)` in screen pixels and world depth.
   */
  occludePolygon(verts: ArrayLike<number>, count: number): void {
    if (count < 3) return;
    const s = 1 / this.cell;
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < count; i += 1) {
      const y = verts[i * 3 + 1] * s;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(this.height, Math.ceil(maxY));
    if (y1 <= y0) return;
    const { solidDepth, width } = this;
    for (let j = y0; j < y1; j += 1) {
      const py = j + 0.5;
      let lx = Infinity, rx = -Infinity, ld = Infinity, rd = Infinity;
      for (let i = 0; i < count; i += 1) {
        const iNext = (i + 1 === count ? 0 : i + 1);
        const ay = verts[i * 3 + 1] * s, by = verts[iNext * 3 + 1] * s;
        if ((ay <= py && by > py) || (by <= py && ay > py)) {
          const t = (py - ay) / (by - ay);
          const x = (verts[i * 3] + (verts[iNext * 3] - verts[i * 3]) * t) * s;
          const d = verts[i * 3 + 2] + (verts[iNext * 3 + 2] - verts[i * 3 + 2]) * t;
          if (x < lx) { lx = x; ld = d; }
          if (x > rx) { rx = x; rd = d; }
        }
      }
      if (rx < lx) continue;
      const x0 = Math.max(0, Math.floor(lx));
      const x1 = Math.min(this.width, Math.ceil(rx));
      const span = rx - lx;
      const row = j * width;
      for (let k = x0; k < x1; k += 1) {
        const t = span > 1e-6 ? Math.max(0, Math.min(1, (k + 0.5 - lx) / span)) : 0.5;
        const d = Math.max(0.001, ld + (rd - ld) * t);
        if (d < solidDepth[row + k]) solidDepth[row + k] = d;
      }
    }
  }

  /** C222: O(1) depth test for embers and other small foreground markers. */
  isOccluded(x: number, y: number, depth: number, margin = 0): boolean {
    if (depth <= 0) return false;
    const gx = Math.floor(x / this.cell), gy = Math.floor(y / this.cell);
    if (gx < 0 || gy < 0 || gx >= this.width || gy >= this.height) return false;
    const sd = this.solidDepth[gy * this.width + gx];
    return sd < 1e8 && sd + margin < depth;
  }

  /**
   * One tongue. Pixels; (dx, dy) is its unit direction, `long` and `wide` its half sizes, `bend` curls the tip to
   * one side: two neighbours that curl apart are two licks, not one disc. Optional `depth` and `feather` enable occlusion.
   */
  tongue(x: number, y: number, dx: number, dy: number, long: number, wide: number, bend: number, fire: number, blue: number, depth = -Infinity, feather = 0): void {
    const s = 1 / this.cell, cx = x * s, cy = y * s, a = Math.max(1.2, long * s), b = Math.max(1, wide * s);
    // The box hugs the side the tip curls to: a third less cells to visit.
    const left = b * (Math.min(0, bend) - 1), right = b * (Math.max(0, bend) + 1);
    const longX = Math.abs(dx) * a + 1, longY = Math.abs(dy) * a + 1;
    const x0 = Math.max(0, Math.floor(cx - longX + Math.min(-dy * left, -dy * right))), x1 = Math.min(this.width, Math.ceil(cx + longX + Math.max(-dy * left, -dy * right)));
    const y0 = Math.max(0, Math.floor(cy - longY + Math.min(dx * left, dx * right))), y1 = Math.min(this.height, Math.ceil(cy + longY + Math.max(dx * left, dx * right)));
    if (x1 <= x0 || y1 <= y0) return;
    this.cover(x0, y0, x1, y1);
    const ux = dx / a, uy = dy / a, vx = -dy / b, vy = dx / b;
    const { fire: heat, blue: cold, solidDepth, fireDepth } = this;
    const testDepth = depth > 0;
    const invSpan = feather > 0 ? 0.5 / feather : 0;
    for (let j = y0; j < y1; j += 1) {
      const py = j + 0.5 - cy;
      let i = j * this.width + x0;
      for (let k = x0; k < x1; k += 1, i += 1) {
        const px = k + 0.5 - cx, u = px * ux + py * uy;
        if (u <= -1 || u >= 1) continue;
        // Round at the foot, pointed at the tip.
        const taper = u > -0.25 ? 1 + 1.15 * (u + 0.25) : 1;
        const v = (px * vx + py * vy - bend * (u + 1) * (u + 1) * 0.25) * taper;
        const d = u * u + v * v;
        if (d >= 1) continue;
        let vis = 1;
        if (testDepth) {
          const sd = solidDepth[i];
          if (sd < 1e8) {
            if (sd <= depth - feather) continue;
            if (feather > 0 && sd < depth + feather) vis = (sd - (depth - feather)) * invSpan;
          }
          if (depth < fireDepth[i]) fireDepth[i] = depth;
        }
        const f = (1 - d) * (1 - d) * vis;
        if (f <= 0) continue;
        heat[i] += fire * f;
        if (blue > 0) cold[i] += blue * f;
      }
    }
  }

  /** One round of smoke. Optional `depth` and `feather` enable occlusion. */
  puff(x: number, y: number, radius: number, amount: number, depth = -Infinity, feather = 0): void {
    const s = 1 / this.cell, cx = x * s, cy = y * s, r = Math.max(1.5, radius * s), k = 1 / (r * r);
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(this.width, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(this.height, Math.ceil(cy + r));
    if (x1 <= x0 || y1 <= y0) return;
    this.cover(x0, y0, x1, y1);
    const { smoke, solidDepth, fireDepth } = this;
    const testDepth = depth > 0;
    const invSpan = feather > 0 ? 0.5 / feather : 0;
    for (let j = y0; j < y1; j += 1) {
      const py = j + 0.5 - cy;
      let i = j * this.width + x0;
      for (let c = x0; c < x1; c += 1, i += 1) {
        const px = c + 0.5 - cx, d = 1 - (px * px + py * py) * k;
        if (d <= 0) continue;
        let vis = 1;
        if (testDepth) {
          const sd = solidDepth[i];
          if (sd < 1e8) {
            if (sd <= depth - feather) continue;
            if (feather > 0 && sd < depth + feather) vis = (sd - (depth - feather)) * invSpan;
          }
          if (depth < fireDepth[i]) fireDepth[i] = depth;
        }
        smoke[i] += amount * d * d * vis;
      }
    }
  }

  private cover(x0: number, y0: number, x1: number, y1: number): void {
    if (x0 < this.x0) this.x0 = x0;
    if (y0 < this.y0) this.y0 = y0;
    if (x1 > this.x1) this.x1 = x1;
    if (y1 > this.y1) this.y1 = y1;
  }

  /** Folds the grid, opens the gaps and writes the colours of the covered cells, straight alpha. */
  shade(colour: RampColour, blueColour: readonly [number, number, number], look: FieldLook): void {
    if (this.x1 <= this.x0) return;
    if (this.rampBase !== colour.kelvinBase || this.rampSlope !== colour.kelvinPerHeat) {
      flameRamp(colour, this.ramp);
      this.rampBase = colour.kelvinBase; this.rampSlope = colour.kelvinPerHeat;
    }
    const { width, height, cell, fire, smoke, blue, solidDepth, fireDepth, ramp } = this;
    const sharpen = Math.max(0, Math.min(1, look.sharpen ?? 0));
    const out = sharpen > 0 ? this.scratch : this.pixels;
    const depthFeather = Math.max(0.001, look.depthFeather ?? 0.04);
    const invDepthSpan = 0.5 / depthFeather;
    const { bend, sway, ridge } = this.noise;
    // 16 crests a tile across the flow; along it the pattern is three times longer.
    const across = 16 * cell / look.grain, along = across / 3, fold = look.fold / cell;
    const { dirX, dirY, gaps } = look;
    const slip = look.drift * 16 / look.grain / 3;
    const bias = TILE * 4096;
    const br = 255 * Math.sqrt(blueColour[0]), bg = 255 * Math.sqrt(blueColour[1]), bb = 255 * Math.sqrt(blueColour[2]);
    const lastX = width - 1.001, lastY = height - 1.001;
    for (let j = this.y0; j < this.y1; j += 1) {
      const ry = j + 0.5 - look.originY / cell;
      let i = j * width + this.x0, p = i * 4;
      for (let k = this.x0; k < this.x1; k += 1, i += 1, p += 4) {
        const rx = k + 0.5 - look.originX / cell;
        const a = (rx * dirX + ry * dirY) * along - slip, c = (rx * -dirY + ry * dirX) * across;
        const na = a * 0.75 + bias, n0 = na | 0, nf = na - n0, nc = (c * 0.6 + bias) & MASK;
        const n = (n0 & MASK) * TILE + nc, m = (n0 + 1 & MASK) * TILE + nc;
        let sx = k + (bend[n] + (bend[m] - bend[n]) * nf) * fold, sy = j + (sway[n] + (sway[m] - sway[n]) * nf) * fold;
        sx = sx < 0 ? 0 : sx > lastX ? lastX : sx; sy = sy < 0 ? 0 : sy > lastY ? lastY : sy;
        const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, q = iy * width + ix;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        let heat = fire[q] * w00 + fire[q + 1] * w10 + fire[q + width] * w01 + fire[q + width + 1] * w11;
        let soot = smoke[q] * w00 + smoke[q + 1] * w10 + smoke[q + width] * w01 + smoke[q + width + 1] * w11;
        let cold = blue[q] * w00 + blue[q + 1] * w10 + blue[q + width] * w01 + blue[q + width + 1] * w11;
        if (heat < 0.004 && soot < 0.004 && cold < 0.004) { out[p + 3] = 0; continue; }
        // C222: prevent folded noise from bleeding back in front of an occluding solid.
        const sd = solidDepth[i];
        if (sd < 1e8) {
          let minD = fireDepth[q];
          const d10 = fireDepth[q + 1], d01 = fireDepth[q + width], d11 = fireDepth[q + width + 1];
          if (d10 < minD) minD = d10;
          if (d01 < minD) minD = d01;
          if (d11 < minD) minD = d11;
          if (minD < 1e8) {
            if (sd <= minD - depthFeather) { out[p + 3] = 0; continue; }
            if (sd < minD + depthFeather) {
              const vis = (sd - (minD - depthFeather)) * invDepthSpan;
              heat *= vis; soot *= vis; cold *= vis;
              if (heat < 0.004 && soot < 0.004 && cold < 0.004) { out[p + 3] = 0; continue; }
            }
          }
        }
        // A crest keeps the heat, a gap loses it; where the fire is thick only the gaps survive as folds.
        const ra = a + bias, r0 = ra | 0, rc = (c + bias) & MASK, low = ridge[(r0 & MASK) * TILE + rc];
        const crest = low + (ridge[(r0 + 1 & MASK) * TILE + rc] - low) * (ra - r0);
        // Thin skins on top, three times finer and a little faster than the folds.
        const ta = ra * 2.3 + bias - slip, t0 = ta | 0, tc = (c * 2.9 + bias) & MASK, skin = ridge[(t0 & MASK) * TILE + tc];
        const fine = skin + (ridge[(t0 + 1 & MASK) * TILE + tc] - skin) * (ta - t0);
        const lit = (heat * (1 - gaps + gaps * 1.5 * crest) * (1 - gaps * 0.4 + gaps * 0.8 * fine) - 0.15 * gaps) * (1 + 0.25 * gaps);
        let r = 0, g = 0, b = 0;
        if (lit > 0) {
          const step = (lit >= RAMP_MAX ? RAMP : (lit / RAMP_MAX * RAMP) | 0) * 3;
          r = ramp[step]; g = ramp[step + 1]; b = ramp[step + 2];
        }
        if (cold > 0) { const share = cold > 1 ? 1 : cold; r += br * share; g += bg * share; b += bb * share; }
        const veil = soot > 0 ? 1 - 1 / (1 + soot + soot * soot * 0.5) : 0;
        const top = Math.min(1, Math.max(r, g, b) / 255), alpha = 1 - (1 - veil) * (1 - top);
        if (alpha <= 0.002) { out[p + 3] = 0; continue; }
        const warm = look.warmth * (heat > 1 ? 1 : heat) * veil, grey = look.smoke * veil * (1 - top);
        out[p] = (r + grey + warm) / alpha;
        out[p + 1] = (g + grey + warm * 0.42) / alpha;
        out[p + 2] = (b + grey + warm * 0.12) / alpha;
        out[p + 3] = alpha * 255;
      }
    }
    if (sharpen <= 0) return;

    // C222: MIT RCAS 5-taps edge-adaptive sharpening (adapted from vercel-labs/vgpu edge-adaptive-upscale).
    // Operates strictly inside [x0..x1, y0..y1]; transparent cells stay strictly alpha = 0.
    const dst = this.pixels;
    const stride = width * 4;
    const yEnd = this.y1 - 1, xEnd = this.x1 - 1;
    const inv255 = 1 / 255;
    for (let j = this.y0; j < this.y1; j += 1) {
      let i = j * width + this.x0, p = i * 4;
      const innerY = j > this.y0 && j < yEnd;
      for (let k = this.x0; k < this.x1; k += 1, i += 1, p += 4) {
        const ca = out[p + 3];
        if (ca === 0) { dst[p + 3] = 0; continue; }
        const cr = out[p], cg = out[p + 1], cb = out[p + 2];
        if (!innerY || k <= this.x0 || k >= xEnd) {
          dst[p] = cr; dst[p + 1] = cg; dst[p + 2] = cb; dst[p + 3] = ca;
          continue;
        }
        const nP = p - stride, sP = p + stride, wP = p - 4, eP = p + 4;
        if (out[nP + 3] === 0 || out[sP + 3] === 0 || out[wP + 3] === 0 || out[eP + 3] === 0) {
          dst[p] = cr; dst[p + 1] = cg; dst[p + 2] = cb; dst[p + 3] = ca;
          continue;
        }
        const eL = cr * 0.299 + cg * 0.587 + cb * 0.114;
        const nL = out[nP] * 0.299 + out[nP + 1] * 0.587 + out[nP + 2] * 0.114;
        const sL = out[sP] * 0.299 + out[sP + 1] * 0.587 + out[sP + 2] * 0.114;
        const wL = out[wP] * 0.299 + out[wP + 1] * 0.587 + out[wP + 2] * 0.114;
        const eEastL = out[eP] * 0.299 + out[eP + 1] * 0.587 + out[eP + 2] * 0.114;
        let mn = eL, mx = eL;
        if (nL < mn) mn = nL; else if (nL > mx) mx = nL;
        if (sL < mn) mn = sL; else if (sL > mx) mx = sL;
        if (wL < mn) mn = wL; else if (wL > mx) mx = wL;
        if (eEastL < mn) mn = eEastL; else if (eEastL > mx) mx = eEastL;
        const mnN = mn * inv255, mxN = mx * inv255;
        const hitMin = mnN / Math.max(1e-4, 4 * mxN);
        const hitMax = (1 - mxN) / Math.max(1e-4, 4 * (1 - mnN));
        const lobe = Math.min(0.1875, Math.min(hitMin, hitMax)) * sharpen;
        if (lobe <= 1e-4) {
          dst[p] = cr; dst[p + 1] = cg; dst[p + 2] = cb; dst[p + 3] = ca;
          continue;
        }
        const wt = -lobe;
        const inv = 1 / (1 + 4 * wt);
        // Clamp against neighbour min/max per channel to stay strictly halo-free (no white blocks).
        const r = (cr + (out[nP] + out[sP] + out[wP] + out[eP]) * wt) * inv;
        const g = (cg + (out[nP + 1] + out[sP + 1] + out[wP + 1] + out[eP + 1]) * wt) * inv;
        const b = (cb + (out[nP + 2] + out[sP + 2] + out[wP + 2] + out[eP + 2]) * wt) * inv;
        const rMin = Math.min(cr, out[nP], out[sP], out[wP], out[eP]);
        const rMax = Math.max(cr, out[nP], out[sP], out[wP], out[eP]);
        const gMin = Math.min(cg, out[nP + 1], out[sP + 1], out[wP + 1], out[eP + 1]);
        const gMax = Math.max(cg, out[nP + 1], out[sP + 1], out[wP + 1], out[eP + 1]);
        const bMin = Math.min(cb, out[nP + 2], out[sP + 2], out[wP + 2], out[eP + 2]);
        const bMax = Math.max(cb, out[nP + 2], out[sP + 2], out[wP + 2], out[eP + 2]);
        dst[p] = r < rMin ? rMin : r > rMax ? rMax : r;
        dst[p + 1] = g < gMin ? gMin : g > gMax ? gMax : g;
        dst[p + 2] = b < bMin ? bMin : b > bMax ? bMax : b;
        dst[p + 3] = ca;
      }
    }
  }
}
