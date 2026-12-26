/** CPU mirror of TemporalVolumeNode's RGBA resolve, 3D midpoint reprojection
 * and history admission.
 * Radiance is linear HDR, alpha is opacity; both use the same history weight.
 * Static camera (shift ≤ 0.75 px): exact integer history texel load (bit-identical).
 * Moving camera (with reprojection): projects each ray's volume AABB midpoint
 * into the previous frame and smoothly attenuates weight to eliminate shimmer
 * during orbit or first-person motion without ghosting.
 */
export const TEMPORAL_MAX_BLEND = 0.95;
export const TEMPORAL_CAMERA_PIXEL_LIMIT = 0.75;
/** Maximum per-frame screen shift (volume pixels) still eligible for reprojection. */
export const TEMPORAL_REPROJECT_MAX_PIXELS = 48;
/** Minimum retained blend fraction at fast camera motion before hard reset. */
export const TEMPORAL_REPROJECT_MIN_SCALE = 0.35;
/** C219: slope of a 3×3 neighbourhood, over its mean, below which it is smooth, and above which it is an edge. */
export const WEAVE_EDGE = [0.12, 0.42] as const;
export type VolumeSample = readonly [number, number, number, number];

export interface ReprojectionSample {
  readonly u: number;
  readonly v: number;
  readonly valid: boolean;
}

export interface TemporalUpdateResult {
  readonly weight: number;
  readonly reproject: boolean;
  readonly maxPixelShift: number;
}

export function boundedTemporalBlend(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(TEMPORAL_MAX_BLEND, value)) : 0;
}

/** Smoothly attenuate history weight as camera motion increases (CPU mirror). */
export function reprojectedTemporalWeight(baseBlend: number, maxPixelShift: number): number {
  const weight = boundedTemporalBlend(baseBlend);
  if (weight === 0 || !Number.isFinite(maxPixelShift) || maxPixelShift < 0) return 0;
  if (maxPixelShift <= TEMPORAL_CAMERA_PIXEL_LIMIT) return weight;
  if (maxPixelShift > TEMPORAL_REPROJECT_MAX_PIXELS) return 0;
  const t = Math.min(1, Math.max(0, (maxPixelShift - TEMPORAL_CAMERA_PIXEL_LIMIT) / (TEMPORAL_REPROJECT_MAX_PIXELS - TEMPORAL_CAMERA_PIXEL_LIMIT)));
  const smooth = t * t * (3 - 2 * t);
  return weight * (1 - smooth * (1 - TEMPORAL_REPROJECT_MIN_SCALE));
}

function mulMat4Vec4(m: ArrayLike<number>, x: number, y: number, z: number, w: number): [number, number, number, number] {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12] * w,
    m[1] * x + m[5] * y + m[9] * z + m[13] * w,
    m[2] * x + m[6] * y + m[10] * z + m[14] * w,
    m[3] * x + m[7] * y + m[11] * z + m[15] * w,
  ];
}

/**
 * CPU mirror of TemporalVolumeNode's 3D volume-midpoint camera reprojection.
 * Intersects the ray at UV (u, v) with the volume box [boxMin, boxMin+boxSize],
 * takes the ray midpoint inside the box (or closest point to box centre when
 * grazing), and projects it into the previous frame's UV space.
 */
export function reprojectVolumeUv(
  u: number,
  v: number,
  invViewProjection: ArrayLike<number>,
  prevViewProjection: ArrayLike<number>,
  boxMin: readonly [number, number, number],
  boxSize: readonly [number, number, number],
): ReprojectionSample {
  // WebGPU texture space: (0, 0) is top-left (ndcY = +1), (1, 1) is bottom-right (ndcY = -1).
  const ndcX = u * 2 - 1;
  const ndcY = 1 - v * 2;
  const nearClip = mulMat4Vec4(invViewProjection, ndcX, ndcY, 0, 1);
  const farClip = mulMat4Vec4(invViewProjection, ndcX, ndcY, 1, 1);
  if (Math.abs(nearClip[3]) < 1e-8 || Math.abs(farClip[3]) < 1e-8) return { u, v, valid: false };
  const ox = nearClip[0] / nearClip[3], oy = nearClip[1] / nearClip[3], oz = nearClip[2] / nearClip[3];
  const fx = farClip[0] / farClip[3], fy = farClip[1] / farClip[3], fz = farClip[2] / farClip[3];
  const dx = fx - ox, dy = fy - oy, dz = fz - oz;
  const len = Math.hypot(dx, dy, dz);
  if (!(len > 1e-8)) return { u, v, valid: false };
  const rx = dx / len, ry = dy / len, rz = dz / len;
  const invX = Math.abs(rx) < 1e-6 ? 1e6 : 1 / rx;
  const invY = Math.abs(ry) < 1e-6 ? 1e6 : 1 / ry;
  const invZ = Math.abs(rz) < 1e-6 ? 1e6 : 1 / rz;
  const t0x = (boxMin[0] - ox) * invX, t1x = (boxMin[0] + boxSize[0] - ox) * invX;
  const t0y = (boxMin[1] - oy) * invY, t1y = (boxMin[1] + boxSize[1] - oy) * invY;
  const t0z = (boxMin[2] - oz) * invZ, t1z = (boxMin[2] + boxSize[2] - oz) * invZ;
  const tNear = Math.max(0, Math.min(t0x, t1x), Math.min(t0y, t1y), Math.min(t0z, t1z));
  const tFar = Math.min(Math.max(t0x, t1x), Math.max(t0y, t1y), Math.max(t0z, t1z));
  let tMid: number;
  if (tFar > tNear) {
    tMid = 0.5 * (tNear + tFar);
  } else {
    // Fallback for pixels outside the projected box: closest point on ray to box centre.
    const cx = boxMin[0] + boxSize[0] * 0.5 - ox;
    const cy = boxMin[1] + boxSize[1] * 0.5 - oy;
    const cz = boxMin[2] + boxSize[2] * 0.5 - oz;
    tMid = Math.max(1e-3, cx * rx + cy * ry + cz * rz);
  }
  const px = ox + rx * tMid, py = oy + ry * tMid, pz = oz + rz * tMid;
  const prev = mulMat4Vec4(prevViewProjection, px, py, pz, 1);
  if (!(prev[3] > 1e-6) || !Number.isFinite(prev[0] + prev[1] + prev[3])) return { u, v, valid: false };
  const pu = (prev[0] / prev[3]) * 0.5 + 0.5;
  const pv = 0.5 - (prev[1] / prev[3]) * 0.5;
  const valid = pu >= 0 && pu <= 1 && pv >= 0 && pv <= 1;
  return { u: pu, v: pv, valid };
}

/** C219: the 3×3 mean where the picture is smooth, the pixel itself on an edge. Taps go row by row, the pixel fifth. */
export function calmTemporalSample(current: VolumeSample, neighbourhood: readonly VolumeSample[], weave = 1): VolumeSample {
  const mean = [...current], across = [0, 0, 0, 0], down = [0, 0, 0, 0];
  for (let i = 0; i < 9; i += 1) {
    if (i === 4) continue;
    const x = (i % 3) - 1, y = Math.floor(i / 3) - 1;
    for (let channel = 0; channel < 4; channel += 1) {
      const tap = neighbourhood[i][channel];
      mean[channel] += tap;
      across[channel] += tap * x;
      down[channel] += tap * y;
    }
  }
  for (let channel = 0; channel < 4; channel += 1) mean[channel] /= 9;
  const slope = Math.max(Math.hypot(...across), Math.hypot(...down)) / (Math.hypot(...mean) * 3 + 0.02);
  const t = Math.max(0, Math.min(1, (slope - WEAVE_EDGE[0]) / (WEAVE_EDGE[1] - WEAVE_EDGE[0])));
  const amount = (1 - t * t * (3 - 2 * t)) * weave;
  return current.map((value, channel) => value + (mean[channel] - value) * amount) as unknown as VolumeSample;
}

/** Nine current-frame taps, clamp-to-edge at image borders. No HDR clipping. */
export function resolveTemporalSample(current: VolumeSample, history: VolumeSample, neighbourhood: readonly VolumeSample[], blend: number, weave = 1): VolumeSample {
  const weight = boundedTemporalBlend(blend);
  if (weight === 0) return [...current];
  if (neighbourhood.length !== 9) throw new RangeError('Voisinage temporel 3×3 requis.');
  const calm = calmTemporalSample(current, neighbourhood, weave);
  return current.map((value, channel) => {
    let lo = value, hi = value;
    for (const tap of neighbourhood) {
      lo = Math.min(lo, tap[channel]);
      hi = Math.max(hi, tap[channel]);
    }
    const clamped = Math.max(lo, Math.min(hi, history[channel]));
    return calm[channel] + (clamped - calm[channel]) * weight;
  }) as unknown as VolumeSample;
}

/** Per-renderer state: a new recipe/tier constructs a new empty history. */
export class TemporalHistory {
  private valid = false;
  private width = 0;
  private height = 0;
  private time = 0;
  private readonly anchor = new Float64Array(16);
  private readonly previous = new Float64Array(16);
  private readonly boxMin: readonly number[];
  private readonly boxSize: readonly number[];

  constructor(boxMin: readonly number[], boxSize: readonly number[]) {
    this.boxMin = [...boxMin];
    this.boxSize = [...boxSize];
  }

  reset(): void { this.valid = false; }

  /** Last frame's viewProjection matrix (for GPU reprojection uniform upload). */
  get previousViewProjection(): Float64Array { return this.previous; }

  /** viewProjection is the unjittered camera projection × inverse world matrix. */
  update(viewProjection: ArrayLike<number>, width: number, height: number, time: number, blend: number, reducedMotion: boolean): number {
    const weight = reducedMotion ? 0 : boundedTemporalBlend(blend);
    const shift = this.valid ? this.maxCornerShift(this.anchor, viewProjection, width, height) : Infinity;
    const reset = !this.valid || weight === 0 || width !== this.width || height !== this.height
      || time < this.time || shift > TEMPORAL_CAMERA_PIXEL_LIMIT;
    if (reset) this.anchor.set(viewProjection);
    this.previous.set(viewProjection);
    this.width = width;
    this.height = height;
    this.time = time;
    this.valid = weight > 0;
    return reset ? 0 : weight;
  }

  /**
   * Reprojection-aware update: keeps exact static behaviour when shift ≤ 0.75 px
   * (`reproject: false`), enables 3D volume-midpoint reprojection during smooth
   * camera motion (`reproject: true`, attenuated weight), and resets on jumps.
   */
  updateWithReprojection(
    viewProjection: ArrayLike<number>,
    width: number,
    height: number,
    time: number,
    blend: number,
    reducedMotion: boolean,
  ): TemporalUpdateResult {
    const baseWeight = reducedMotion ? 0 : boundedTemporalBlend(blend);
    const hardReset = !this.valid || baseWeight === 0 || width !== this.width || height !== this.height || time < this.time;
    const frameShift = hardReset ? Infinity : this.maxCornerShift(this.previous, viewProjection, width, height);
    const anchorShift = hardReset ? Infinity : this.maxCornerShift(this.anchor, viewProjection, width, height);

    if (hardReset || !Number.isFinite(frameShift) || frameShift > TEMPORAL_REPROJECT_MAX_PIXELS) {
      this.anchor.set(viewProjection);
      this.previous.set(viewProjection);
      this.width = width;
      this.height = height;
      this.time = time;
      this.valid = baseWeight > 0;
      return { weight: 0, reproject: false, maxPixelShift: Number.isFinite(frameShift) ? frameShift : Infinity };
    }

    const staticCamera = anchorShift <= TEMPORAL_CAMERA_PIXEL_LIMIT;
    const weight = staticCamera ? baseWeight : reprojectedTemporalWeight(baseWeight, frameShift);
    if (!staticCamera) this.anchor.set(viewProjection);
    // Keep `this.previous` pointing to the PREVIOUS frame until the caller reads it,
    // or return it before committing? Commit after caller uses `previousViewProjection` via commitMatrix().
    this.width = width;
    this.height = height;
    this.time = time;
    this.valid = baseWeight > 0;
    return { weight, reproject: !staticCamera && weight > 0, maxPixelShift: staticCamera ? anchorShift : frameShift };
  }

  /** Store current viewProjection as previous after uploading previous to the GPU. */
  commitViewProjection(viewProjection: ArrayLike<number>): void {
    this.previous.set(viewProjection);
  }

  private maxCornerShift(reference: ArrayLike<number>, matrix: ArrayLike<number>, width: number, height: number): number {
    // Project the domain corners, rather than comparing world distances:
    // the same threshold works for the candle and the metre-scale scenes.
    let maxShift = 0;
    for (let corner = 0; corner < 8; corner += 1) {
      const x = this.boxMin[0] + (corner & 1 ? this.boxSize[0] : 0);
      const y = this.boxMin[1] + (corner & 2 ? this.boxSize[1] : 0);
      const z = this.boxMin[2] + (corner & 4 ? this.boxSize[2] : 0);
      const oldW = reference[3] * x + reference[7] * y + reference[11] * z + reference[15];
      const newW = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
      if (oldW * newW <= 0 || !Number.isFinite(oldW + newW)) return Infinity;
      const dx = ((matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) / newW
        - (reference[0] * x + reference[4] * y + reference[8] * z + reference[12]) / oldW) * width / 2;
      const dy = ((matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) / newW
        - (reference[1] * x + reference[5] * y + reference[9] * z + reference[13]) / oldW) * height / 2;
      const shift = Math.hypot(dx, dy);
      if (!Number.isFinite(shift)) return Infinity;
      if (shift > maxShift) maxShift = shift;
    }
    return maxShift;
  }
}
