/**
 * C79: image sheet assembly. Pure CPU module, no DOM, no GPU, no Three.js.
 *
 * Input frames are the export target of the core: linear HDR Rec.709, RGBA
 * float, top row first. RGB is the premultiplied radiance of the fire over
 * black (volume + halo); A is the soot coverage (1 − transmittance).
 *
 * Order, once per pixel:
 *   1. loop crossfade, in linear premultiplied HDR (RGB and coverage alike);
 *   2. output transform: ACES, in display-linear light (D);
 *   3. visual alpha  a = max(coverage, max(D.r, D.g, D.b));
 *   4. straight colour D / a, then the sRGB encoding, 8 bits.
 * See docs/refonte/journal/C79.md for what that alpha means.
 */

export interface SheetLayout {
  readonly count: number;
  readonly size: number;
  readonly columns: number;
  readonly rows: number;
  readonly width: number;
  readonly height: number;
}

export interface SheetPlan {
  readonly layout: SheetLayout;
  /** Simulated steps between two images, and the resulting playback. */
  readonly stepsPerImage: number;
  readonly imagesPerSecond: number;
  readonly seconds: number;
  readonly loop: boolean;
  /** Images blended at the join, and images to capture in all. */
  readonly overlap: number;
  readonly captures: number;
  /** Simulated seconds the visible fire advances during the export. */
  readonly advancedSeconds: number;
}

export const MAX_SHEET_COUNT = 64;
export const MAX_SHEET_SIZE = 512;
export const MAX_SHEET_STEPS = 60;
/** Simulated steps per second of the core's fixed clock (1 / SIMULATION_DT). */
export const SHEET_STEPS_PER_SECOND = 60;

function integer(value: number, min: number, max: number, label: string): void {
  if (!Number.isInteger(value) || value < min || value > max) throw new RangeError(`Planche : ${label} hors bornes [${min}, ${max}].`);
}

/** Smallest near-square grid holding `count` square images of `size` pixels, filled row by row. */
export function sheetLayout(count: number, size: number): SheetLayout {
  integer(count, 1, MAX_SHEET_COUNT, 'nombre d’images');
  integer(size, 1, MAX_SHEET_SIZE, 'taille d’image');
  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  return { count, size, columns, rows, width: columns * size, height: rows * size };
}

/** Images blended at the loop join: a quarter of the sheet, none for a single image. */
export function loopOverlap(count: number, loop: boolean): number {
  return loop && count > 1 ? Math.max(1, Math.round(count / 4)) : 0;
}

export function planSheet(count: number, size: number, seconds: number, loop: boolean): SheetPlan {
  const stepsPerSecond = SHEET_STEPS_PER_SECOND;
  const layout = sheetLayout(count, size);
  if (!Number.isFinite(seconds) || seconds <= 0) throw new RangeError('Planche : durée invalide.');
  const stepsPerImage = Math.min(MAX_SHEET_STEPS, Math.max(1, Math.round(seconds * stepsPerSecond / count)));
  const overlap = loopOverlap(count, loop);
  const captures = count + overlap;
  return {
    layout, stepsPerImage, loop, overlap, captures,
    imagesPerSecond: stepsPerSecond / stepsPerImage,
    seconds: count * stepsPerImage / stepsPerSecond,
    advancedSeconds: captures * stepsPerImage / stepsPerSecond,
  };
}

/** Weight of the beginning in image `index` of the join; the end keeps the rest. Strictly inside (0, 1). */
export function loopWeight(index: number, overlap: number): number {
  return (index + 1) / (overlap + 1);
}

/** Three.js r185 ACESFilmicToneMapping (CPU mirror), display-linear output in [0, 1]. */
export function acesFilmic(r: number, g: number, b: number, exposure: number, out: Float64Array): Float64Array {
  const k = exposure / 0.6;
  const x = (0.59719 * r + 0.35458 * g + 0.04823 * b) * k;
  const y = (0.076 * r + 0.90834 * g + 0.01566 * b) * k;
  const z = (0.0284 * r + 0.13383 * g + 0.83777 * b) * k;
  const fx = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.432951) + 0.238081);
  const fy = (y * (y + 0.0245786) - 0.000090537) / (y * (0.983729 * y + 0.432951) + 0.238081);
  const fz = (z * (z + 0.0245786) - 0.000090537) / (z * (0.983729 * z + 0.432951) + 0.238081);
  out[0] = clamp01(1.60475 * fx - 0.53108 * fy - 0.07367 * fz);
  out[1] = clamp01(-0.10208 * fx + 1.10813 * fy - 0.00605 * fz);
  out[2] = clamp01(-0.00327 * fx - 0.07276 * fy + 1.07602 * fz);
  return out;
}

export function srgbEncode(linear: number): number {
  return linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
}

export function srgbDecode(encoded: number): number {
  return encoded <= 0.04045 ? encoded / 12.92 : ((encoded + 0.055) / 1.055) ** 2.4;
}

/** Visual alpha: soot hides, light shows. The smallest alpha that keeps the straight colour in [0, 1]. */
export function visualAlpha(coverage: number, r: number, g: number, b: number): number {
  return Math.max(clamp01(coverage), r, g, b);
}

/** Below this alpha the pixel is empty: less than half an sRGB step on black. */
const EMPTY_ALPHA = 1 / 8192;
const display = new Float64Array(3);

/** One pixel: output transform, visual alpha, straight sRGB 8 bits. */
export function encodePixel(r: number, g: number, b: number, coverage: number, exposure: number, out: Uint8Array | Uint8ClampedArray, at: number): void {
  acesFilmic(r, g, b, exposure, display);
  const a = visualAlpha(coverage, display[0], display[1], display[2]);
  if (a < EMPTY_ALPHA) { out[at] = out[at + 1] = out[at + 2] = out[at + 3] = 0; return; }
  // The 8-bit alpha rounds up and the colour is divided by the stored alpha:
  // a faint halo over black keeps its exact level instead of banding.
  const alpha = Math.min(255, Math.ceil(a * 255 - 1e-9));
  const scale = 255 / alpha;
  out[at] = Math.round(srgbEncode(clamp01(display[0] * scale)) * 255);
  out[at + 1] = Math.round(srgbEncode(clamp01(display[1] * scale)) * 255);
  out[at + 2] = Math.round(srgbEncode(clamp01(display[2] * scale)) * 255);
  out[at + 3] = alpha;
}

export interface SheetAssembler {
  /** Captures must come in order, 0 … plan.captures − 1. The frame is not retained. */
  add(index: number, frame: ArrayLike<number>): void;
  /** Straight sRGB RGBA8, top row first. Throws while captures are missing. */
  finish(): Uint8Array<ArrayBuffer>;
}

/**
 * Streams the captures into the sheet. Only the first `overlap` captures wait:
 * image i of the join blends the end (capture count + i) into the beginning
 * (capture i), so the last image is followed by its own continuation.
 */
export function createSheetAssembler(plan: SheetPlan, exposure = 1): SheetAssembler {
  const { layout: { count, size, columns, width, height }, overlap, captures } = plan;
  if (!Number.isFinite(exposure) || exposure < 0) throw new RangeError('Planche : exposition invalide.');
  const samples = size * size * 4;
  const pixels = new Uint8Array(width * height * 4);
  const beginning: Float32Array[] = [];
  let next = 0;

  const write = (image: number, frame: ArrayLike<number>, other: Float32Array | null, weight: number) => {
    const left = (image % columns) * size, top = Math.floor(image / columns) * size;
    for (let y = 0, at = 0; y < size; y += 1) {
      let to = ((top + y) * width + left) * 4;
      for (let x = 0; x < size; x += 1, at += 4, to += 4) {
        if (other) {
          encodePixel(
            frame[at] + (other[at] - frame[at]) * weight, frame[at + 1] + (other[at + 1] - frame[at + 1]) * weight,
            frame[at + 2] + (other[at + 2] - frame[at + 2]) * weight, frame[at + 3] + (other[at + 3] - frame[at + 3]) * weight,
            exposure, pixels, to,
          );
        } else encodePixel(frame[at], frame[at + 1], frame[at + 2], frame[at + 3], exposure, pixels, to);
      }
    }
  };

  return {
    add(index, frame) {
      if (index !== next || index >= captures) throw new RangeError(`Planche : image ${index} reçue, ${next} attendue.`);
      if (frame.length !== samples) throw new RangeError(`Planche : ${frame.length} valeurs pour ${samples}.`);
      for (let i = 0; i < samples; i += 1) if (!Number.isFinite(frame[i])) throw new RangeError(`Planche : valeur non finie dans l’image ${index}.`);
      next += 1;
      if (index < overlap) beginning.push(Float32Array.from(frame));
      else if (index < count) write(index, frame, null, 0);
      else write(index - count, frame, beginning[index - count], loopWeight(index - count, overlap));
    },
    finish() {
      if (next !== captures) throw new Error(`Planche incomplète : ${next} images sur ${captures}.`);
      return pixels;
    },
  };
}

/**
 * GPU readbacks pad every row but the last to 256 bytes. Returns the rows
 * packed (`width × height × channels` floats), or the same array when no row
 * is padded. Throws when the length matches neither layout.
 */
export function unpadRows(data: Float32Array, width: number, height: number, channels = 4): Float32Array {
  const row = width * channels;
  const stride = Math.ceil(row * 4 / 256) * 256 / 4;
  if (data.length === row * height && (stride === row || height === 1)) return data;
  if (data.length !== (height - 1) * stride + row && data.length !== height * stride) {
    throw new RangeError(`Lecture GPU : ${data.length} valeurs pour ${width} × ${height}.`);
  }
  const packed = new Float32Array(row * height);
  for (let y = 0; y < height; y += 1) packed.set(data.subarray(y * stride, y * stride + row), y * row);
  return packed;
}

function clamp01(value: number): number { return value > 0 ? (value < 1 ? value : 1) : 0; }
