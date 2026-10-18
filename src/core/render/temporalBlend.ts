/** CPU mirror of TemporalVolumeNode's RGBA resolve and history admission.
 * Radiance is linear HDR, alpha is opacity; both use the same history weight.
 * No motion vectors: history is discarded once the camera drifts by 0.75
 * volume pixels from its last reset, including accumulated subpixel motion.
 */
export const TEMPORAL_MAX_BLEND = 0.95;
export const TEMPORAL_CAMERA_PIXEL_LIMIT = 0.75;
export type VolumeSample = readonly [number, number, number, number];

export function boundedTemporalBlend(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(TEMPORAL_MAX_BLEND, value)) : 0;
}

/** Nine current-frame taps, clamp-to-edge at image borders. No HDR clipping. */
export function resolveTemporalSample(current: VolumeSample, history: VolumeSample, neighbourhood: readonly VolumeSample[], blend: number): VolumeSample {
  const weight = boundedTemporalBlend(blend);
  if (weight === 0) return [...current];
  if (neighbourhood.length !== 9) throw new RangeError('Voisinage temporel 3×3 requis.');
  return current.map((value, channel) => {
    let lo = value, hi = value;
    for (const tap of neighbourhood) {
      lo = Math.min(lo, tap[channel]);
      hi = Math.max(hi, tap[channel]);
    }
    const clamped = Math.max(lo, Math.min(hi, history[channel]));
    return value + (clamped - value) * weight;
  }) as unknown as VolumeSample;
}

/** Per-renderer state: a new recipe/tier constructs a new empty history. */
export class TemporalHistory {
  private valid = false;
  private width = 0;
  private height = 0;
  private time = 0;
  private readonly anchor = new Float64Array(16);
  private readonly boxMin: readonly number[];
  private readonly boxSize: readonly number[];

  constructor(boxMin: readonly number[], boxSize: readonly number[]) {
    this.boxMin = [...boxMin];
    this.boxSize = [...boxSize];
  }

  reset(): void { this.valid = false; }

  /** viewProjection is the unjittered camera projection × inverse world matrix. */
  update(viewProjection: ArrayLike<number>, width: number, height: number, time: number, blend: number, reducedMotion: boolean): number {
    const weight = reducedMotion ? 0 : boundedTemporalBlend(blend);
    const reset = !this.valid || weight === 0 || width !== this.width || height !== this.height
      || time < this.time || this.cameraMoved(viewProjection, width, height);
    if (reset) this.anchor.set(viewProjection);
    this.width = width;
    this.height = height;
    this.time = time;
    this.valid = weight > 0;
    return reset ? 0 : weight;
  }

  private cameraMoved(matrix: ArrayLike<number>, width: number, height: number): boolean {
    // Project the domain corners, rather than comparing world distances:
    // the same threshold works for the candle and the metre-scale scenes.
    for (let corner = 0; corner < 8; corner += 1) {
      const x = this.boxMin[0] + (corner & 1 ? this.boxSize[0] : 0);
      const y = this.boxMin[1] + (corner & 2 ? this.boxSize[1] : 0);
      const z = this.boxMin[2] + (corner & 4 ? this.boxSize[2] : 0);
      const a = this.anchor;
      const oldW = a[3] * x + a[7] * y + a[11] * z + a[15];
      const newW = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
      if (oldW * newW <= 0 || !Number.isFinite(oldW + newW)) return true;
      const dx = ((matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) / newW
        - (a[0] * x + a[4] * y + a[8] * z + a[12]) / oldW) * width / 2;
      const dy = ((matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) / newW
        - (a[1] * x + a[5] * y + a[9] * z + a[13]) / oldW) * height / 2;
      if (!Number.isFinite(dx + dy) || Math.hypot(dx, dy) > TEMPORAL_CAMERA_PIXEL_LIMIT) return true;
    }
    return false;
  }
}
