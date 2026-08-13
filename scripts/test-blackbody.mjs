/**
 * Blackbody LUT behavior tests: finiteness, bounds, hue monotonicity.
 */
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const {
  generateBlackbodyLut,
  blackbodyChromaticityRec709,
  BLACKBODY_LUT_METHOD,
  BLACKBODY_LUT_SIZE,
  BLACKBODY_TEMPERATURE_MIN_K,
  BLACKBODY_TEMPERATURE_MAX_K,
} = await import(pathToFileURL(join(root, 'src/volume/blackbody.ts')).href);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(BLACKBODY_LUT_METHOD === 'planck-xyz-rec709-v1', 'versioned method id');
assert(BLACKBODY_LUT_SIZE === 256, 'default LUT size');
assert(BLACKBODY_TEMPERATURE_MIN_K < BLACKBODY_TEMPERATURE_MAX_K, 'range order');

const lut = generateBlackbodyLut();
assert(lut.length === BLACKBODY_LUT_SIZE * 4, `lut length ${lut.length}`);
for (let index = 0; index < lut.length; index += 1) {
  assert(Number.isFinite(lut[index]), `finite value at ${index}`);
  assert(lut[index] >= 0, `non-negative value at ${index}`);
}
for (let texel = 0; texel < BLACKBODY_LUT_SIZE; texel += 1) {
  assert(lut[texel * 4 + 3] === 1, `alpha 1 at texel ${texel}`);
  const luminance = 0.2126 * lut[texel * 4]
    + 0.7152 * lut[texel * 4 + 1]
    + 0.0722 * lut[texel * 4 + 2];
  assert(
    Math.abs(luminance - 1) < 1e-6,
    `unit luminance at texel ${texel} got ${luminance}`,
  );
}

// Hue monotonicity: cooler = redder. Compare red dominance across temperatures.
const cold = blackbodyChromaticityRec709(1200);
const warm = blackbodyChromaticityRec709(4000);
const hot = blackbodyChromaticityRec709(6500);
const redDominance = ([r, g, b]) => r / Math.max(1e-6, g + b);
assert(
  redDominance(cold) > redDominance(warm),
  `1200 K redder than 4000 K (${redDominance(cold)} vs ${redDominance(warm)})`,
);
assert(
  redDominance(warm) > redDominance(hot),
  `4000 K redder than 6500 K (${redDominance(warm)} vs ${redDominance(hot)})`,
);
// 1200 K has essentially no blue; 6500 K (near D65) is roughly balanced.
assert(cold[2] < 0.05 * cold[0], `1200 K blue ${cold[2]} ≪ red ${cold[0]}`);
assert(hot[2] > 0.3 * hot[0], `6500 K keeps blue (${hot[2]} vs red ${hot[0]})`);

// Custom sizes and ranges stay well-formed.
const small = generateBlackbodyLut(8, 1000, 2000);
assert(small.length === 32, 'custom size length');
assert(small.every((value) => Number.isFinite(value) && value >= 0), 'custom range finite');

console.log('[blackbody:behavior] method id, finiteness, unit luminance and hue monotonicity verified.');
