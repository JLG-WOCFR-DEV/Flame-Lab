/** Artistic lifetime optics. No radiometric or combustion calibration. */
export const FLAME_OPTICS_METHOD = 'lifetime-emission-absorption-v1' as const;
export interface FlameRenderOptions {
  enabled: boolean;
  opacity: number;
  brightness: number;
  reconstruction: 'linear' | 'quadratic';
  depthMode: 'historical' | 'camera-forward';
}
export const FLAME_RENDER_DEFAULTS: Readonly<FlameRenderOptions> = Object.freeze({
  enabled: false, opacity: 0.9, brightness: 4, reconstruction: 'linear', depthMode: 'historical',
});
export function sanitizeFlameRenderOptions(input: Partial<FlameRenderOptions>): FlameRenderOptions {
  const bounded = (value: number | undefined, fallback: number, maximum: number) =>
    value === undefined ? fallback : Number.isFinite(value) ? Math.min(maximum, Math.max(0, value)) : 0;
  return { enabled: input.enabled === true,
    opacity: bounded(input.opacity, FLAME_RENDER_DEFAULTS.opacity, 4),
    brightness: bounded(input.brightness, FLAME_RENDER_DEFAULTS.brightness, 32),
    reconstruction: input.reconstruction === 'quadratic' ? 'quadratic' : 'linear',
    depthMode: input.depthMode === 'camera-forward' ? 'camera-forward' : 'historical' };
}
export function flameLifeGlow(life: number): number {
  return Number.isFinite(life) ? Math.min(1, Math.max(0, life) * 5) : 0;
}
/** Exact homogeneous segment; useful as an independent oracle for shader quadrature. */
export function integrateHomogeneousMedium(extinction: number, emission: number, distance: number) {
  for (const value of [extinction, emission, distance]) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError('Finite nonnegative optical inputs required');
  }
  const tau = extinction * distance;
  const transmittance = Math.exp(-tau);
  const weight = extinction === 0 ? distance : -Math.expm1(-tau) / extinction;
  return { transmittance, radiance: emission * weight };
}
