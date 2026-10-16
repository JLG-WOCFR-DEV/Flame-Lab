/** Pixel-space settings for the pinned Three.js bilateral node. */
export const SPATIAL_DENOISE_METHOD = 'unit-texel-bilateral-v1' as const;

export function bilateralDenoiseSettings(strength: number) {
  const bounded = Number.isFinite(strength) ? Math.min(1, Math.max(0, strength)) : 0.28;
  const sigma = 1.5 + bounded * 4.5;
  return {
    sigma,
    sigmaColor: 0.05 + bounded * 0.11,
    // Sigma already sets the kernel width; multiplying the tap spacing by it
    // widens the footprint a second time and aliases high-frequency grain.
    texelSpacing: 1,
    resolutionScale: 0.9,
  };
}
