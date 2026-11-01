/**
 * Planar C4 display blit — keep one ExternalTexture for the session.
 *
 * Three r185 WebGPU throws "Texture already initialized" when an ExternalTexture
 * is rebound mid-session. The display target is allocated once at the densify
 * cap. Each frame copies the live solver HDR output into the origin of that
 * target (GPU→GPU, no readback). UV placement is scaled by solver/display
 * cover so the unused padding is never sampled.
 *
 * Field policy on MAC rebuild is an honest reset, not a conservative remap.
 */

import {
  applyPlanarRoiToTexture,
  clampPlanarRoi,
  PLANAR_FOCUS_RESOLUTION,
  planarRoiSpan,
  type PlanarRoi,
} from './planarViewRoi.ts';

export const PLANAR_DISPLAY_BLIT_METHOD = 'planar-display-copy-v1' as const;
export const PLANAR_DENSIFY_FIELD_POLICY = 'honest-reset-v1' as const;
export const PLANAR_DISPLAY_RESOLUTION = PLANAR_FOCUS_RESOLUTION;
export const PLANAR_DISPLAY_FORMAT: GPUTextureFormat = 'rgba16float';

/**
 * Enabled after C4 proto (stable display blit) + Playwright densify smoke.
 * `?planarDensify=0` can still force crop-only for rollback.
 */
export const ENABLE_PLANAR_MAC_DENSIFY = true;

export function isPlanarMacDensifyQueryEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const value = new URLSearchParams(window.location.search).get('planarDensify');
    if (value === '0' || value === 'false') return false;
    return value === '1' || value === 'true';
  } catch {
    return false;
  }
}

export function isPlanarMacDensifyEnabled(): boolean {
  if (typeof window !== 'undefined') {
    try {
      const value = new URLSearchParams(window.location.search).get('planarDensify');
      if (value === '0' || value === 'false') return false;
      if (value === '1' || value === 'true') return true;
    } catch {
      // fall through to the compile-time default
    }
  }
  return ENABLE_PLANAR_MAC_DENSIFY;
}

export interface PlanarDisplayTarget {
  method: typeof PLANAR_DISPLAY_BLIT_METHOD;
  texture: GPUTexture;
  width: number;
  height: number;
  format: GPUTextureFormat;
  dispose: () => void;
}

export function createPlanarDisplayTarget(device: GPUDevice): PlanarDisplayTarget {
  const width = PLANAR_DISPLAY_RESOLUTION;
  const height = PLANAR_DISPLAY_RESOLUTION;
  const texture = device.createTexture({
    label: 'flame/planar-display',
    size: { width, height, depthOrArrayLayers: 1 },
    dimension: '2d',
    format: PLANAR_DISPLAY_FORMAT,
    mipLevelCount: 1,
    sampleCount: 1,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  let disposed = false;
  return {
    method: PLANAR_DISPLAY_BLIT_METHOD,
    texture,
    width,
    height,
    format: PLANAR_DISPLAY_FORMAT,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      texture.destroy();
    },
  };
}

/** Fraction of the display texture occupied by the live solver output. */
export function solverToDisplayCover(
  solverResolution: number,
  displayResolution = PLANAR_DISPLAY_RESOLUTION,
): number {
  const solver = Math.max(1, Math.round(solverResolution));
  const display = Math.max(1, Math.round(displayResolution));
  return Math.min(1, solver / display);
}

export function copySizeForDisplayBlit(
  sourceWidth: number,
  sourceHeight: number,
  destWidth: number,
  destHeight: number,
): { width: number; height: number } {
  return {
    width: Math.max(0, Math.min(Math.round(sourceWidth), Math.round(destWidth))),
    height: Math.max(0, Math.min(Math.round(sourceHeight), Math.round(destHeight))),
  };
}

/**
 * GPU→GPU copy of the solver HDR plate into the stable display target.
 * Display path stays on the GPU; no CPU mapping.
 */
export function copySolverOutputToDisplay(
  device: GPUDevice,
  source: GPUTexture,
  dest: GPUTexture,
  sourceWidth: number,
  sourceHeight: number,
): { width: number; height: number } {
  const size = copySizeForDisplayBlit(sourceWidth, sourceHeight, dest.width, dest.height);
  if (size.width < 1 || size.height < 1) return size;
  const encoder = device.createCommandEncoder({ label: 'flame/planar-display-blit' });
  encoder.copyTextureToTexture(
    { texture: source },
    { texture: dest },
    { width: size.width, height: size.height },
  );
  device.queue.submit([encoder.finish()]);
  return size;
}

/** UV crop of the solver domain, mapped into the occupied display corner. */
export function applyPlanarRoiToDisplayTexture(
  texture: {
    offset: { set: (x: number, y: number) => void };
    repeat: { set: (x: number, y: number) => void };
    needsUpdate?: boolean;
  },
  roi: PlanarRoi,
  solverResolution: number,
  displayResolution = PLANAR_DISPLAY_RESOLUTION,
): PlanarRoi {
  const cover = solverToDisplayCover(solverResolution, displayResolution);
  if (cover >= 1 - 1e-9) {
    return applyPlanarRoiToTexture(texture, roi);
  }
  const r = clampPlanarRoi(roi);
  const span = planarRoiSpan(r.scale);
  texture.repeat.set(span * cover, span * cover);
  texture.offset.set((r.centerU - span * 0.5) * cover, (r.centerV - span * 0.5) * cover);
  return r;
}
