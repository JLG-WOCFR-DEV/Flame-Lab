/**
 * C188 — luminous sheets (on by default on the recipes that say so: `flameSheets` in presets.ts). CPU mirror of
 * the thin layer the raymarch adds to the fire. Look-only (VFX).
 *
 * The emission of before fills the whole hot volume: tongues that cross in front of one another
 * add up to a haze. A fire seen in the dark shows skins instead: hot soot shines where the gas,
 * already burnt, meets the air. That place is an isosurface of the simulated heat, so nothing
 * is invented and nothing moves by itself. On:
 *   layer    exp(−((h − heat)/width)²), averaged EXACTLY over the step from the heats at its
 *            two ends: a skin thinner than the step is neither missed nor doubled
 *   soot     no soot, no shine: s/(s + soot). The blue foot of a flame keeps its colour
 *   fuel     exp(−fuel·f): the unburnt gas that hugs the wood stays dark, no halo around logs
 *   body     share of the volume emission of before that is kept under the skins
 * The skins carry the detail, so the noise that displaced the fire is not read any more (the
 * sculpted smoke still reads it, to tear the smoke): on, the march is lighter than before.
 * Off, the march reads one uniform and the image is the one of before, to the byte.
 */
import type { FlamePreset } from '../presets.ts';

export interface FlameSheetParams {
  /** Emission of the layer at its peak (1/m, before the exposure); 0 = off. */
  strength: number;
  heat: number;
  width: number;
  soot: number;
  fuel: number;
  body: number;
  /**
   * C210: what a camera makes of a wood fire (filmFire). `contrast` 0: the image of before. `pivot`: radiance
   * that keeps its brightness; `blue`: share of the blue kept in the flame.
   */
  contrast: number;
  pivot: number;
  blue: number;
  /** C243: size of what the film keeps of the skins (m), whatever the cells: filmSoftness. 0: every cell, as before. */
  soften: number;
  /** C243: share of the strength given back to the thinner skins of finer grids, 0…1: filmStrength. */
  even: number;
}

export const FLAME_SHEETS: Readonly<FlameSheetParams> = Object.freeze({ strength: 10, heat: 0.8, width: 0.12, soot: 0.3, fuel: 5, body: 0.4, contrast: 0, pivot: 1, blue: 1, soften: 0, even: 0 });

/** Settings of a recipe: those above, but the ones it gives itself (the Torch keeps its clear core). */
export const recipeSheets = (preset: Pick<FlamePreset, 'flameSheets'>): FlameSheetParams =>
  ({ ...FLAME_SHEETS, ...(typeof preset.flameSheets === 'object' ? preset.flameSheets : {}) });

/** Flames whose look is their blue cone and clear core: the switch is not offered there. */
const BLUE_FLAMES: readonly string[] = ['bougie', 'chalumeau'];
export const sheetsSuit = (preset: Pick<FlamePreset, 'id'>): boolean => !BLUE_FLAMES.includes(preset.id);

/** Coefficients of erf, |error| < 5e-4 (Abramowitz & Stegun 7.1.27). */
export const ERF = [0.278393, 0.230389, 0.000972, 0.078108] as const;
export function erfApprox(x: number): number {
  const m = Math.abs(x), d = 1 + m * (ERF[0] + m * (ERF[1] + m * (ERF[2] + m * ERF[3])));
  return Math.sign(x) * (1 - 1 / d ** 4);
}

/** Below this change of heat (in widths) over a step, the layer is read at the middle: the error of erf is divided by that change. */
export const SHEET_FLAT = 0.25;

/** Mean of the layer over a step along which the heat goes from h0 to h1 in a straight line. */
export function sheetMean(h0: number, h1: number, heat: number, width: number): number {
  const a = (h0 - heat) / width, b = (h1 - heat) / width;
  if (Math.abs(b - a) < SHEET_FLAT) return Math.exp(-(((a + b) / 2) ** 2));
  return (Math.sqrt(Math.PI) / 2) * (erfApprox(b) - erfApprox(a)) / (b - a);
}

/** Emission of the layer over one step (1/m), before exposure and colour. */
export function sheetEmission(h0: number, h1: number, soot: number, fuel: number, p: Readonly<FlameSheetParams> = FLAME_SHEETS): number {
  const s = Math.max(soot, 0);
  return p.strength * sheetMean(h0, h1, p.heat, p.width) * (s / Math.max(s + p.soot, 1e-4)) * Math.exp(-Math.max(fuel, 0) * p.fuel);
}

/** Bounds of the gain of filmFire. */
export const FILM_GAIN = [0.15, 3] as const;

/**
 * C210: the resolved fire as filmed. In nine films of real wood fires, the bright skins are near white-yellow
 * and the gaps between them fall to the dark of the night: a short scale, with hardly any blue. The colour is
 * split in two: a grey as strong as its blue (smoke, haze), left as it is, and the rest, which is the flame
 * and alone takes the contrast. No threshold, so no line where the flame meets its smoke.
 */
export function filmFire(rgb: readonly [number, number, number], p: Pick<FlameSheetParams, 'contrast' | 'pivot' | 'blue'>): [number, number, number] {
  if (!(p.contrast > 0)) return [...rgb];
  const peak = Math.max(...rgb, 1e-6), grey = Math.min(...rgb), flame = 1 - grey / peak;
  const gain = Math.min(FILM_GAIN[1], Math.max(FILM_GAIN[0], (peak * flame / p.pivot) ** p.contrast));
  return [0, 1, 2].map((k) => grey * (1 + (p.blue - 1) * flame * flame) + (rgb[k] - grey) * gain) as [number, number, number];
}

/**
 * C243 — what a film keeps of a skin. A grid twice as fine wrinkles the skins twice as fine: real hot gas is thick
 * enough to iron those wrinkles out, and the shutter smears what is left. So the march reads the heat and the soot
 * averaged over eight reads: a small cube, stretched along the path of the gas while the shutter is open.
 * Written by the light pass (half the resolution), in the channels of the sharpening the film leaves out.
 * The simulation is untouched: the wood burns as it did.
 */
/** Seconds the shutter stays open: half of an image at 24 images a second. */
export const FILM_SHUTTER = 1 / 48;
/** Farthest read (cells): inside the halo of the empty-space skip. */
export const SOFT_REACH = 3;
export const SOFT_TAPS: readonly { along: number; corner: readonly [number, number, number] }[] = [
  [-1, -1, -1], [1, 1, -1], [1, -1, 1], [-1, 1, 1], [1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1],
].map((corner, i) => ({ along: (i - 3.5) / 7, corner: corner as [number, number, number] }));

/** Share of the averaged heat in the skins, and radius of the average (cells): whole on fine grids, slight on coarse ones. */
export const filmSoftness = (soften: number, cellSize: number): number => (soften > 0 ? Math.min(1, soften / cellSize) : 0);

/**
 * Strength of the skins on a grid: finer cells draw thinner skins, which shone less. Softness 0.57, that of Équilibré
 * on the wood fires, is where the recipes are set; a coarser grid keeps their strength. The fires fed by brushes are
 * bright enough on every grid (`even` 0); the vented logs are not.
 */
export const filmStrength = (strength: number, softness: number, even: number): number => strength * (1 + Math.max(0, softness / 0.57 - 1) * even);

/** Places read around a cell (cells) for a gas at `velocity` (m/s): mirror of the light pass. */
export function softReads(velocity: readonly [number, number, number], radius: number, cellSize: number): [number, number, number][] {
  const streak = velocity.map((v) => v * FILM_SHUTTER / cellSize), length = Math.max(Math.hypot(...streak), 1e-6);
  const kept = Math.min(1, Math.max(SOFT_REACH - radius, 0) / (length / 2));
  return SOFT_TAPS.map((tap) => [0, 1, 2].map((k) => streak[k] * kept * tap.along + tap.corner[k] * radius) as [number, number, number]);
}
