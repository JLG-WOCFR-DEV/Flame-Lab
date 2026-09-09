import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const {
  EFFECT_LIBRARY,
  EFFECT_LIBRARY_FILTERS,
  EFFECT_LIBRARY_PREVIEW_CAPTURE,
  effectLibraryPreviewSrc,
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

assert.equal(EFFECT_LIBRARY_PREVIEW_CAPTURE.method, 'effect-library-preview-v1');
assert.equal(EFFECT_LIBRARY_PREVIEW_CAPTURE.simulatedSeconds, 2);
assert.equal(EFFECT_LIBRARY_PREVIEW_CAPTURE.smokeSimulatedSeconds, 8);
assert.equal(EFFECT_LIBRARY_PREVIEW_CAPTURE.height, 108);
assert.equal(EFFECT_LIBRARY_PREVIEW_CAPTURE.mimeType, 'image/webp');
assert.equal(effectLibraryPreviewSrc('torche'), '/effect-library/torche.webp');
assert.doesNotMatch(effectLibraryPreviewSrc('torche'), /60\s*FPS|garanti/i);

const ui = await readFile(new URL('../src/components/volume-panel/VolumeEffectLibrary.tsx', import.meta.url), 'utf8');
assert.match(ui, /loading="lazy"/);
assert.match(ui, /decoding="async"/);
assert.match(ui, /effectLibraryPreviewSrc/);
assert.match(ui, /effectLibraryPreviewStyle/);
assert.doesNotMatch(ui, /60\s*FPS|garanti/i);
assert.doesNotMatch(ui, /JSZip|fflate/);

const sidecarPath = join(root, 'public/effect-library/sidecar.json');
const sidecarRaw = await readFile(sidecarPath, 'utf8');
const sidecar = JSON.parse(sidecarRaw);
assert.equal(sidecar.method, 'effect-library-preview-v1');
assert.equal(sidecar.entries.length, EFFECT_LIBRARY.length);
let total = 0;
for (const entry of EFFECT_LIBRARY) {
  const recorded = sidecar.entries.find((item) => item.id === entry.id);
  assert.ok(recorded, entry.id);
  const filePath = join(root, 'public/effect-library', `${entry.id}.webp`);
  const bytes = await readFile(filePath);
  assert.ok(bytes.byteLength > 800, `${entry.id} trop petit`);
  assert.equal(bytes.byteLength, recorded.byteLength);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), recorded.sha256, entry.id);
  total += bytes.byteLength;
}
assert.equal(sidecar.totalByteLength, total);
assert.doesNotMatch(sidecarRaw, /60 FPS garanti/);

console.log('[effect-library:behavior] catalogue, filtres Feu/Fumée, previews CSS et contrat de vignettes vérifiés.');
