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
    this.pixels = new Uint8ClampedArray(n * 4);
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
    this.x0 = this.width; this.y0 = this.height; this.x1 = 0; this.y1 = 0;
  }

  /**
   * One tongue. Pixels; (dx, dy) is its unit direction, `long` and `wide` its half sizes, `bend` curls the tip to
   * one side: two neighbours that curl apart are two licks, not one disc.
   */
  tongue(x: number, y: number, dx: number, dy: number, long: number, wide: number, bend: number, fire: number, blue: number): void {
    const s = 1 / this.cell, cx = x * s, cy = y * s, a = Math.max(1.2, long * s), b = Math.max(1, wide * s);
    // The box hugs the side the tip curls to: a third less cells to visit.
    const left = b * (Math.min(0, bend) - 1), right = b * (Math.max(0, bend) + 1);
    const longX = Math.abs(dx) * a + 1, longY = Math.abs(dy) * a + 1;
    const x0 = Math.max(0, Math.floor(cx - longX + Math.min(-dy * left, -dy * right))), x1 = Math.min(this.width, Math.ceil(cx + longX + Math.max(-dy * left, -dy * right)));
    const y0 = Math.max(0, Math.floor(cy - longY + Math.min(dx * left, dx * right))), y1 = Math.min(this.height, Math.ceil(cy + longY + Math.max(dx * left, dx * right)));
    if (x1 <= x0 || y1 <= y0) return;
    this.cover(x0, y0, x1, y1);
    const ux = dx / a, uy = dy / a, vx = -dy / b, vy = dx / b;
    const { fire: heat, blue: cold } = this;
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
        const f = (1 - d) * (1 - d);
        heat[i] += fire * f;
        if (blue > 0) cold[i] += blue * f;
      }
    }
  }

  /** One round of smoke. */
  puff(x: number, y: number, radius: number, amount: number): void {
    const s = 1 / this.cell, cx = x * s, cy = y * s, r = Math.max(1.5, radius * s), k = 1 / (r * r);
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(this.width, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(this.height, Math.ceil(cy + r));
    if (x1 <= x0 || y1 <= y0) return;
    this.cover(x0, y0, x1, y1);
    for (let j = y0; j < y1; j += 1) {
      const py = j + 0.5 - cy;
      let i = j * this.width + x0;
      for (let c = x0; c < x1; c += 1, i += 1) {
        const px = c + 0.5 - cx, d = 1 - (px * px + py * py) * k;
        if (d > 0) this.smoke[i] += amount * d * d;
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
    const { width, height, cell, fire, smoke, blue, pixels, ramp } = this;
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
        const heat = fire[q] * w00 + fire[q + 1] * w10 + fire[q + width] * w01 + fire[q + width + 1] * w11;
        const soot = smoke[q] * w00 + smoke[q + 1] * w10 + smoke[q + width] * w01 + smoke[q + width + 1] * w11;
        const cold = blue[q] * w00 + blue[q + 1] * w10 + blue[q + width] * w01 + blue[q + width + 1] * w11;
        if (heat < 0.004 && soot < 0.004 && cold < 0.004) { pixels[p + 3] = 0; continue; }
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
        if (alpha <= 0.002) { pixels[p + 3] = 0; continue; }
        const warm = look.warmth * (heat > 1 ? 1 : heat) * veil, grey = look.smoke * veil * (1 - top);
        pixels[p] = (r + grey + warm) / alpha;
        pixels[p + 1] = (g + grey + warm * 0.42) / alpha;
        pixels[p + 2] = (b + grey + warm * 0.12) / alpha;
        pixels[p + 3] = alpha * 255;
      }
    }
  }
}
