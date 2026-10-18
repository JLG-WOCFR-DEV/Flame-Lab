import type { AmbientLight, HemisphereLight } from 'three';

export const STUDIO_SURFACE_LIGHTING_METHOD = 'studio-surface-fill-without-ibl-v1';
export function sanitizeStudioAmbient(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(2, Math.max(0, value)) : 1;
}

// Art-directed preview fill, not calibrated physical irradiance. With IBL,
// preserve the existing room look. Without IBL, the same two surface lights
// must reveal cold objects before any flame/emitter light is active.
const WITH_IBL = {
  ambientColor: 0x2a2c38, ambientIntensity: 0.28,
  skyColor: 0x6a7390, groundColor: 0x1a1612, hemisphereIntensity: 0.42,
} as const;
const WITHOUT_IBL = {
  ambientColor: 0xb2b0ac, ambientIntensity: 0.6,
  skyColor: 0xd1d5dc, groundColor: 0x857c73, hemisphereIntensity: 2.8,
} as const;

export function applyStudioSurfaceFill(
  ambient: AmbientLight,
  hemisphere: HemisphereLight,
  environmentAvailable: boolean,
  intensityScale: unknown = 1,
): void {
  const fill = environmentAvailable ? WITH_IBL : WITHOUT_IBL;
  const scale = sanitizeStudioAmbient(intensityScale);
  ambient.color.set(fill.ambientColor);
  ambient.intensity = fill.ambientIntensity * scale;
  hemisphere.color.set(fill.skyColor);
  hemisphere.groundColor.set(fill.groundColor);
  hemisphere.intensity = fill.hemisphereIntensity * scale;
}
