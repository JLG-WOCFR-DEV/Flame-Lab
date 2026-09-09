import {
  DEFAULT_HIGH_QUALITY_CAPTURE_RAY_STEPS,
  MAX_VOLUME_RAY_STEPS,
  MIN_VOLUME_RAY_STEPS,
} from './renderQualityLimits.ts';
import {
  sanitizeStillImageExport,
  type SanitizedStillImageExport,
  type StillImageExportRequest,
} from './stillImageExport.ts';

export const HIGH_QUALITY_CAPTURE_METHOD = 'fixed-seed-full-volume-capture-v1' as const;

export interface HighQualityCaptureOptions {
  raySteps?: number;
  renderScale?: number;
  denoise?: boolean;
  denoiseStrength?: number;
  seed?: number;
  still?: StillImageExportRequest;
}

export interface HighQualityCaptureDefaults {
  raySteps: number;
  renderScale: number;
  denoise: boolean;
  denoiseStrength: number;
}

export interface SanitizedHighQualityCaptureOptions {
  method: typeof HIGH_QUALITY_CAPTURE_METHOD;
  raySteps: number;
  renderScale: number;
  denoise: boolean;
  denoiseStrength: number;
  seed: number;
  still: SanitizedStillImageExport;
}

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function sanitizeHighQualityCaptureOptions(
  requested: HighQualityCaptureOptions = {},
  defaults: HighQualityCaptureDefaults,
): SanitizedHighQualityCaptureOptions {
  const authoredRaySteps = Math.max(
    MIN_VOLUME_RAY_STEPS,
    Math.min(MAX_VOLUME_RAY_STEPS, Math.round(finite(defaults.raySteps, 22))),
  );
  return {
    method: HIGH_QUALITY_CAPTURE_METHOD,
    raySteps: Math.max(
      MIN_VOLUME_RAY_STEPS,
      Math.min(MAX_VOLUME_RAY_STEPS, Math.round(finite(
        requested.raySteps,
        Math.max(DEFAULT_HIGH_QUALITY_CAPTURE_RAY_STEPS, authoredRaySteps),
      ))),
    ),
    renderScale: Math.max(0.25, Math.min(1, finite(requested.renderScale, 1))),
    denoise: requested.denoise ?? true,
    denoiseStrength: Math.max(0, Math.min(1, finite(
      requested.denoiseStrength,
      Math.max(0.4, defaults.denoise ? defaults.denoiseStrength : 0),
    ))),
    seed: Math.max(0, Math.min(65_535, Math.round(finite(requested.seed, 0x464c)))),
    still: sanitizeStillImageExport(requested.still),
  };
}
