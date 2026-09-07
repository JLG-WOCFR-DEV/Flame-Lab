import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const {
  EFFECT_LIBRARY,
  EFFECT_LIBRARY_FILTERS,
  effectLibraryPreviewStyle,
  filterEffectLibrary,
  isEffectLibraryFilter,
  resolveEffectLibraryControls,
} = await import(pathToFileURL(join(root, 'src/workbench/effectLibrary.ts')).href);

assert.equal(EFFECT_LIBRARY_FILTERS.some((item) => item.id === 'all'), true);
assert.equal(EFFECT_LIBRARY_FILTERS.some((item) => item.id === 'fire'), true);
assert.equal(EFFECT_LIBRARY_FILTERS.some((item) => item.id === 'smoke'), true);
assert.equal(EFFECT_LIBRARY_FILTERS.some((item) => item.id === 'blast'), false, 'pas de Blast');
assert.equal(isEffectLibraryFilter('blast'), false);

const ids = EFFECT_LIBRARY.map((entry) => entry.id);
assert.equal(new Set(ids).size, ids.length, 'ids uniques');
assert.ok(ids.includes('torche'));
assert.ok(ids.includes('fumee-froide'));
assert.ok(ids.includes('panache'));

const dummyControls = { fireIntensity: 1, smokeDensity: 2, temperature: 3 } ;
const bases = { default: dummyControls, torche: dummyControls, fumee: dummyControls };

for (const entry of EFFECT_LIBRARY) {
  assert.equal(entry.spawn, 'ground-flame');
  assert.doesNotMatch(entry.label, /Inferno|Ground zero|Pyre/i);
  const controls = resolveEffectLibraryControls(entry, bases);
  assert.equal(Number.isFinite(controls.fireIntensity), true, entry.id);
  assert.equal(Number.isFinite(controls.smokeDensity), true, entry.id);
}

const braise = EFFECT_LIBRARY.find((entry) => entry.id === 'braise');
assert.equal(resolveEffectLibraryControls(braise, bases).fireIntensity, 9);

assert.equal(filterEffectLibrary(EFFECT_LIBRARY, 'fire').every((entry) => entry.category === 'fire'), true);
assert.equal(filterEffectLibrary(EFFECT_LIBRARY, 'smoke').every((entry) => entry.category === 'smoke'), true);
assert.ok(filterEffectLibrary(EFFECT_LIBRARY, 'all', 'panache').some((entry) => entry.id === 'panache'));
assert.equal(filterEffectLibrary(EFFECT_LIBRARY, 'smoke', 'torche').length, 0);

const paint = effectLibraryPreviewStyle(EFFECT_LIBRARY[0].preview);
assert.match(paint, /radial-gradient/);
assert.doesNotMatch(paint, /readback|captureScreenshot/i);

console.log('[effect-library:behavior] catalogue, filtres Feu/Fumée et previews CSS vérifiés.');
