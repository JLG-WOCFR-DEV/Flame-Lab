/**
 * Planckian blackbody → Rec.709 colour LUT for fire emission.
 *
 * Pure CPU module (no GPU dependency) so behaviour is testable in Node.
 * Pipeline: Planck spectral radiance → CIE 1931 XYZ (multi-lobe Gaussian
 * fits of the colour-matching functions, Wyman/Sloan/Shirley 2013) → linear
 * Rec.709. Each LUT entry is normalised to unit luminance (chromaticity
 * only). The shader applies a separate artistic cooling window so a cool
 * deep red does not retain unit-luminance emission. This is VFX shading;
 * model temperature is not a calibrated physical temperature.
 */

export const BLACKBODY_LUT_METHOD = 'planck-xyz-rec709-v1' as const;
export const BLACKBODY_COOLING_METHOD = 'artistic-blackbody-cooling-window-v1' as const;
export const BLACKBODY_COOLING_START = 0.08;
export const BLACKBODY_COOLING_END = 0.38;
export const BLACKBODY_LUT_SIZE = 256;
export const BLACKBODY_TEMPERATURE_MIN_K = 800;
export const BLACKBODY_TEMPERATURE_MAX_K = 6500;

/** CPU mirror of the shader's look-only emission window. Warm cores stay at 1. */
export function blackbodyCoolingEmissionGain(temperatureLook: number): number {
  if (!Number.isFinite(temperatureLook)) return 0;
  const t = Math.min(1, Math.max(0, (temperatureLook - BLACKBODY_COOLING_START)
    / (BLACKBODY_COOLING_END - BLACKBODY_COOLING_START)));
  return t * t * (3 - 2 * t);
}

/** Piecewise Gaussian used by the CMF analytic fits. */
function gaussian(x: number, mu: number, sigmaLow: number, sigmaHigh: number): number {
  const sigma = x < mu ? sigmaLow : sigmaHigh;
  const t = (x - mu) / sigma;
  return Math.exp(-0.5 * t * t);
}

/** CIE 1931 2° colour-matching functions, analytic multi-lobe fits. */
function cieColorMatch(wavelengthNm: number): readonly [number, number, number] {
  const x = 1.056 * gaussian(wavelengthNm, 599.8, 37.9, 31.0)
    + 0.362 * gaussian(wavelengthNm, 442.0, 16.0, 26.7)
    - 0.065 * gaussian(wavelengthNm, 501.1, 20.4, 26.2);
  const y = 0.821 * gaussian(wavelengthNm, 568.8, 46.9, 40.5)
    + 0.286 * gaussian(wavelengthNm, 530.9, 16.3, 31.1);
  const z = 1.217 * gaussian(wavelengthNm, 437.0, 11.8, 36.0)
    + 0.681 * gaussian(wavelengthNm, 459.0, 26.0, 13.8);
  return [x, y, z];
}

/** Planck spectral radiance (arbitrary scale; normalised later). */
function planckRadiance(wavelengthNm: number, temperatureK: number): number {
  // c2 = h*c/k in nm·K; the leading 1/λ^5 term keeps relative shape.
  const c2 = 1.438776877e7;
  const lambda = wavelengthNm;
  return 1 / (lambda ** 5 * (Math.exp(c2 / (lambda * temperatureK)) - 1));
}

/** Blackbody chromaticity at T as linear Rec.709 (luminance-normalised). */
export function blackbodyChromaticityRec709(
  temperatureK: number,
): readonly [number, number, number] {
  let X = 0;
  let Y = 0;
  let Z = 0;
  for (let wavelength = 380; wavelength <= 780; wavelength += 5) {
    const radiance = planckRadiance(wavelength, temperatureK);
    const [cx, cy, cz] = cieColorMatch(wavelength);
    X += radiance * cx;
    Y += radiance * cy;
    Z += radiance * cz;
  }
  // XYZ → linear sRGB / Rec.709 primaries (D65).
  let r = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z;
  let g = -0.9692660 * X + 1.8760108 * Y + 0.0415560 * Z;
  let b = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;
  // Deep reds fall outside the Rec.709 gamut: clip negatives.
  r = Math.max(0, r);
  g = Math.max(0, g);
  b = Math.max(0, b);
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (!(luminance > 0)) return [1, 0, 0];
  return [r / luminance, g / luminance, b / luminance];
}

/**
 * RGBA float LUT of `size` texels spanning [temperatureMinK, temperatureMaxK].
 * Alpha is 1. Max Rec.709 luminance across the LUT is exactly 1 per entry.
 */
export function generateBlackbodyLut(
  size = BLACKBODY_LUT_SIZE,
  temperatureMinK = BLACKBODY_TEMPERATURE_MIN_K,
  temperatureMaxK = BLACKBODY_TEMPERATURE_MAX_K,
): Float32Array {
  const texelCount = Math.max(2, Math.floor(size));
  const lut = new Float32Array(texelCount * 4);
  for (let index = 0; index < texelCount; index += 1) {
    const t = index / (texelCount - 1);
    const temperatureK = temperatureMinK + (temperatureMaxK - temperatureMinK) * t;
    const [r, g, b] = blackbodyChromaticityRec709(temperatureK);
    lut[index * 4 + 0] = r;
    lut[index * 4 + 1] = g;
    lut[index * 4 + 2] = b;
    lut[index * 4 + 3] = 1;
  }
  return lut;
}
