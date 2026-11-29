/**
 * Planar 2D view as a UV placement (crop of the sim domain), not an optical
 * magnifier of a low-res blit. Higher zoom → denser MAC grid on that region.
 */

export interface PlanarRoi {
  /** Domain UV center in [0,1]² (u right, v up). */
  centerU: number;
  centerV: number;
  /** 1 = full domain, 2 = half domain width fills the view. */
  scale: number;
}

export const PLANAR_ROI_MIN_SCALE = 1;
export const PLANAR_ROI_MAX_SCALE = 8;
export const PLANAR_BASE_RESOLUTION = 768;
export const PLANAR_FOCUS_RESOLUTION = 1024;
/** Max densify when focused. Higher (1280/1536) risks GPU OOM on rebuild. */
export const PLANAR_CLOSE_RESOLUTION = 1024;
export const PLANAR_DETAIL_RESOLUTION = 1024;

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function clampPlanarRoiScale(scale: number): number {
  if (!Number.isFinite(scale)) return PLANAR_ROI_MIN_SCALE;
  return Math.min(PLANAR_ROI_MAX_SCALE, Math.max(PLANAR_ROI_MIN_SCALE, scale));
}

/** Keep the ROI window inside the unit domain. */
export function clampPlanarRoi(roi: PlanarRoi): PlanarRoi {
  const scale = clampPlanarRoiScale(roi.scale);
  const half = 0.5 / scale;
  return {
    scale,
    centerU: Math.min(1 - half, Math.max(half, Number.isFinite(roi.centerU) ? roi.centerU : 0.5)),
    centerV: Math.min(1 - half, Math.max(half, Number.isFinite(roi.centerV) ? roi.centerV : 0.5)),
  };
}

/**
 * MAC resolution for the current placement. Target ≈ constant cells across the
 * visible window (base² at scale 1), so zooming in re-solves denser and keeps
 * near-field flame detail instead of magnifying blurry texels.
 */
export function planarResolutionForRoiScale(scale: number): number {
  const s = clampPlanarRoiScale(scale);
  // cells_visible ≈ resolution / scale  →  resolution ≈ base * scale
  // Cap at PLANAR_FOCUS_RESOLUTION: denser grids peak GPU memory during rebuild
  // and have lost devices mid-zoom on several machines.
  const target = PLANAR_BASE_RESOLUTION * s;
  if (target >= 900) return PLANAR_FOCUS_RESOLUTION; // 1024
  return PLANAR_BASE_RESOLUTION;
}

export function planarRoiSpan(scale: number): number {
  return 1 / clampPlanarRoiScale(scale);
}

/** Apply ROI as texture offset/repeat (placement crop of the sim field). */
export function applyPlanarRoiToTexture(
  texture: {
    offset: { set: (x: number, y: number) => void };
    repeat: { set: (x: number, y: number) => void };
    needsUpdate?: boolean;
  },
  roi: PlanarRoi,
): PlanarRoi {
  const r = clampPlanarRoi(roi);
  const span = planarRoiSpan(r.scale);
  texture.repeat.set(span, span);
  texture.offset.set(r.centerU - span * 0.5, r.centerV - span * 0.5);
  // Do NOT set needsUpdate on ExternalTexture under Three r185 WebGPU —
  // that re-enters texture init and throws "Texture already initialized".
  // offset/repeat are matrix uniforms updated without re-upload.
  return r;
}

/**
 * Zoom around a cursor expressed in domain UV (before the zoom). Keeps the
 * domain point under the cursor fixed (placement, not corner-zoom).
 */
export function zoomPlanarRoiAt(
  roi: PlanarRoi,
  factor: number,
  cursorU: number,
  cursorV: number,
): PlanarRoi {
  const previous = clampPlanarRoi(roi);
  const nextScale = clampPlanarRoiScale(previous.scale * factor);
  if (Math.abs(nextScale - previous.scale) < 1e-6) return previous;
  const prevHalf = 0.5 / previous.scale;
  // Cursor as offset from ROI center in domain UV.
  const du = (clamp01(cursorU) - previous.centerU) / Math.max(prevHalf, 1e-6);
  const dv = (clamp01(cursorV) - previous.centerV) / Math.max(prevHalf, 1e-6);
  const nextHalf = 0.5 / nextScale;
  return clampPlanarRoi({
    scale: nextScale,
    centerU: clamp01(cursorU) - du * nextHalf,
    centerV: clamp01(cursorV) - dv * nextHalf,
  });
}

export function panPlanarRoi(roi: PlanarRoi, dU: number, dV: number): PlanarRoi {
  const r = clampPlanarRoi(roi);
  return clampPlanarRoi({
    scale: r.scale,
    centerU: r.centerU + dU,
    centerV: r.centerV + dV,
  });
}

export const DEFAULT_PLANAR_ROI: PlanarRoi = {
  centerU: 0.5,
  centerV: 0.5,
  scale: 1,
};
