import assert from 'node:assert/strict';
import { Texture } from 'three/webgpu';
import { float, texture } from 'three/tsl';
import { bilateralBlur } from 'three/addons/tsl/display/BilateralBlurNode.js';
import { bilateralDenoiseSettings } from '../src/volume/spatialDenoise.ts';

// Low-contrast narrow tongue, with alternating sampling grain. Exercise the
// pinned node's actual spatial coefficients without a renderer or GPU.
function filterFixture(settings) {
  const node = bilateralBlur(texture(new Texture()), float(settings.texelSpacing), settings.sigma, settings.sigmaColor);
  const radius = settings.sigma * 2 + 3;
  const coefficients = node._getSpatialCoefficients(radius);
  const sample = (x) => 0.02 + 0.025 * Math.exp(-(x * x) / 8) + 0.005 * Math.cos(Math.PI * x);
  const filtered = (x) => {
    const center = sample(x);
    let weight = coefficients[0];
    let value = center * weight;
    for (let i = 1; i < coefficients.length; i += 1) {
      for (const sign of [-1, 1]) {
        const neighbor = sample(x + sign * i * settings.texelSpacing);
        const rangeWeight = Math.exp(-0.5 * ((neighbor - center) / settings.sigmaColor) ** 2);
        const w = coefficients[i] * rangeWeight;
        weight += w;
        value += neighbor * w;
      }
    }
    return value / weight;
  };
  const contrast = filtered(0) - 0.02;
  const ripple = Math.abs(filtered(20) - filtered(21));
  node.dispose();
  return { contrast, ripple };
}

const settings = bilateralDenoiseSettings(0.1);
const fixture = filterFixture(settings);
assert.ok(fixture.contrast >= 0.016, `narrow tongue loses too much contrast: ${fixture.contrast}`);
assert.ok(fixture.ripple <= 0.002, `alternating grain is not suppressed: ${fixture.ripple}`);

// The formerly spaced kernel is deliberately red on the same fixture.
const legacy = filterFixture({ ...settings, texelSpacing: settings.sigma });
assert.ok(legacy.contrast < 0.016, 'fixture must detect the historical widened blur');
for (const strength of [-1, 0, 0.1, 0.28, 1, 2, NaN, Infinity]) {
  const config = bilateralDenoiseSettings(strength);
  assert.ok(config.sigma >= 1.5 && config.sigma <= 6);
  assert.ok(config.sigmaColor >= 0.05 && config.sigmaColor <= 0.16);
  assert.ok(config.texelSpacing === 1, 'one blur-target texel per tap, independent of kernel width');
  assert.ok(Math.ceil(config.sigma * 2 + 3) <= 15, 'at most 29 texture samples per separable pass');
}
console.log('[spatial-denoise:behavior] thin contrast, grain suppression and bounded tap footprint verified (CPU only).');
