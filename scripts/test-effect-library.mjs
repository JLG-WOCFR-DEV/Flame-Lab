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
const { EFFECT_LIBRARY_RECIPES } = await import(pathToFileURL(join(root, 'scripts/effect-library-recipes.mjs')).href);
const { EFFECT_RECIPE_FRAMING } = await import(pathToFileURL(join(root, 'src/workbench/effectRecipeFraming.ts')).href);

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
assert.ok(ids.includes('bougie'));
assert.equal(ids.length,7);

const dummyControls = { fireIntensity: 1, smokeDensity: 2, temperature: 3 } ;
const bases = { default: dummyControls, torche: dummyControls, fumee: dummyControls };

for (const entry of EFFECT_LIBRARY) {
  assert.equal(entry.spawn, 'ground-flame');
  assert.doesNotMatch(entry.label, /Inferno|Ground zero|Pyre/i);
  const controls = resolveEffectLibraryControls(entry, bases);
  assert.equal(controls.embers, entry.id === 'torche' ? .2 : ['foyer', 'brasier'].includes(entry.id) ? .6 : 0);
  assert.equal(Number.isFinite(controls.fireIntensity), true, entry.id);
  assert.equal(Number.isFinite(controls.smokeDensity), true, entry.id);
}

const braise = EFFECT_LIBRARY.find((entry) => entry.id === 'braise');
const embers = resolveEffectLibraryControls(braise, bases);
assert.ok(embers.fireIntensity > 0, 'la braise reste lumineuse');
assert.ok(embers.fireLifespan < EFFECT_LIBRARY.find((entry) => entry.id === 'foyer').patch.fireLifespan, 'la braise conserve une flamme courte');
assert.equal(embers.windStrength, 0, 'la braise reste ancrée');

const fumee = EFFECT_LIBRARY.find((entry) => entry.id === 'fumee-froide');
const panache = EFFECT_LIBRARY.find((entry) => entry.id === 'panache');
assert.ok(fumee?.patch && panache?.patch, 'les deux fumées ont un patch produit');
const cold = resolveEffectLibraryControls(fumee, bases);
const plume = resolveEffectLibraryControls(panache, bases);
assert.equal(cold.fireIntensity, 0);
assert.equal(plume.fireIntensity, 0);
assert.ok(cold.smokeWeight > plume.smokeWeight, 'froid plus lourd que panache');
assert.ok(plume.buoyancy > cold.buoyancy * 2, 'panache beaucoup plus porteur');
assert.ok(plume.smokeDensity < cold.smokeDensity, 'colonne plus transparente que la nappe');
assert.ok(cold.domainWidth > plume.domainWidth + 6, 'nappe plus large');
assert.ok(plume.domainHeight > cold.domainHeight + 6, 'colonne dans un domaine plus haut');
assert.ok(cold.windStrength > plume.windStrength, 'la nappe s’étale, la colonne reste');
assert.ok((fumee.patch.smokeDensity ?? 0) > 18, 'Fumée froide plus opaque');
assert.ok(fumee.patch.smokeWeight >= 0.15, 'froid au moins aussi lourd que le défaut');
assert.match(fumee.hint, /sol/i);
assert.match(panache.hint, /colonne/i);
const coldCam = EFFECT_LIBRARY_RECIPES['fumee-froide'];
const tallCam = EFFECT_LIBRARY_RECIPES.panache;
assert.ok(tallCam.position[1] > coldCam.position[1] + 1, 'caméra Panache plus haute');
assert.ok(tallCam.target[1] > coldCam.target[1] + 0.6, 'Panache vise plus haut que la mare');
assert.ok(tallCam.position[2] > coldCam.position[2], 'Panache un peu plus reculé');
assert.notDeepEqual(coldCam.position, tallCam.position, 'recettes caméra distinctes');
assert.notEqual(coldCam.plate, tallCam.plate, 'plaques distinctes');
for (const entry of EFFECT_LIBRARY) {
  assert.ok(EFFECT_LIBRARY_RECIPES[entry.id], `${entry.id} a un cadrage`);
}
const stage = await readFile(new URL('../src/app-shell/AppViewportStage.tsx', import.meta.url), 'utf8');
assert.match(stage, /onApplyFrame/);
assert.match(stage, /applyCameraPose/);

assert.equal(filterEffectLibrary(EFFECT_LIBRARY, 'fire').every((entry) => entry.category === 'fire'), true);
assert.equal(filterEffectLibrary(EFFECT_LIBRARY, 'smoke').every((entry) => entry.category === 'smoke'), true);
assert.ok(filterEffectLibrary(EFFECT_LIBRARY, 'all', 'panache').some((entry) => entry.id === 'panache'));
assert.equal(filterEffectLibrary(EFFECT_LIBRARY, 'smoke', 'torche').length, 0);

const paint = effectLibraryPreviewStyle(EFFECT_LIBRARY[0].preview);
assert.match(paint, /radial-gradient/);
assert.doesNotMatch(paint, /readback|captureScreenshot/i);

assert.equal(EFFECT_LIBRARY_PREVIEW_CAPTURE.method, 'effect-library-preview-v2');
assert.equal(EFFECT_LIBRARY_PREVIEW_CAPTURE.height, 640);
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
assert.equal(sidecar.method, 'effect-library-preview-v2');
assert.equal(sidecar.entries.length, EFFECT_LIBRARY.length);
let total = 0;
// Posters retain the configuration that was actually captured. Do not relabel
// their provenance after adding neutral controls; regeneration is plan lot 3.3.
const capturedBaseConfig = await readFile(join(root, 'scripts/fixtures/effect-library-captured-base-config.txt'));
const currentBaseConfig = await readFile(join(root, 'src/components/volumeControlConfig.ts'), 'utf8');
const withoutNeutralColour = currentBaseConfig
  .replace(/^  volumeEmissionGain: 1,\n/m, '')
  .replace(/^    volumeEmissionGain: DEFAULT_VOLUME_CONTROLS.volumeEmissionGain,\n/m, '')
  .replace(/^  studioAmbient: 1,\n/m, '')
  .replace(/^    studioAmbient: DEFAULT_VOLUME_CONTROLS.studioAmbient,\n/m, '')
  .replace(/^  miniatureDomain: false,\n/m, '')
  .replace(/^    miniatureDomain: DEFAULT_VOLUME_CONTROLS.miniatureDomain,\n/m, '')
  .replace(/^  studioScale: 1,\n/m, '')
  .replace(/^  isolateVolumeBackground: false,\n/m, '')
  .replace(/^  embers: 0,\n/m, '')
  .replace(/^    embers: DEFAULT_VOLUME_CONTROLS.embers,\n/m, '')
  .replace(/^  flameDetail: 0,\n/m, '')
  .replace(/^    flameDetail: DEFAULT_VOLUME_CONTROLS.flameDetail,\n/m, '')
  .replace(/^  toneMapper: 'aces',\n/m, '')
  .replace(/^    toneMapper: DEFAULT_VOLUME_CONTROLS.toneMapper,\n/m, '')
  .replace(/^  flickerAmount: 0,\n/m, '')
  .replace(/^    flickerAmount: DEFAULT_VOLUME_CONTROLS.flickerAmount,\n/m, '')
  .replace(/^  emissionGamma: 1,\n/m, '')
  .replace(/^  flameBlueStrength: 0,\n/m, '')
  .replace(/^  sootStrength: 0,\n/m, '')
  .replace(/^    emissionGamma: DEFAULT_VOLUME_CONTROLS.emissionGamma,\n/m, '')
  .replace(/^    flameBlueStrength: DEFAULT_VOLUME_CONTROLS.flameBlueStrength,\n/m, '')
  .replace(/^    sootStrength: DEFAULT_VOLUME_CONTROLS.sootStrength,\n/m, '');
assert.equal(withoutNeutralColour, capturedBaseConfig.toString('utf8'),
  'Any other preset/default change requires real preview regeneration');
for (const entry of EFFECT_LIBRARY) {
  const recorded = sidecar.entries.find((item) => item.id === entry.id);
  const candle=entry.id==='bougie';
  const gainById={bougie:32,torche:32,brasier:16,foyer:4};
  assert.equal(entry.patch?.volumeEmissionGain ?? 1,gainById[entry.id]??1,'Each recipe keeps its reviewed visual brightness');
  assert.equal(entry.patch?.studioAmbient ?? 1,candle ? .05 : 1,'Each card keeps its captured studio');
  assert.equal(entry.patch?.miniatureDomain ?? false,candle,'Only the candle uses miniature bounds');
  assert.ok(recorded, entry.id);
  const filePath = join(root, 'public/effect-library', `${entry.id}.webp`);
  const bytes = await readFile(filePath);
  assert.ok(bytes.byteLength > 800, `${entry.id} trop petit`);
  assert.equal(bytes.byteLength, recorded.byteLength);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), recorded.sha256, entry.id);
  assert.ok(bytes.byteLength <= 100 * 1024, 'poster budget');
  assert.deepEqual(recorded.dimensions, [640, 640]);
  assert.equal(recorded.resetVerified, true);
  assert.deepEqual(recorded.recipe,EFFECT_LIBRARY_RECIPES[entry.id],'The public shot uses the current capture time and camera');
  assert.equal(recorded.frames.length, 48);
  assert.equal(recorded.quality.policy, 'fixed');
  assert.equal(recorded.quality.raySteps, 128);
  assert.match(recorded.presetFingerprint, /^[a-f0-9]{64}$/);
  const expectedBase=createHash('sha256').update(currentBaseConfig).digest('hex');
  assert.equal(recorded.baseConfigSha256,expectedBase,'All public recipes now have a capture of the current base configuration');
  const presetFingerprint = createHash('sha256').update(JSON.stringify({ entry, baseConfigSha256: expectedBase })).digest('hex');
  assert.equal(recorded.presetFingerprint, presetFingerprint, entry.id);
  const resolved=resolveEffectLibraryControls(entry,bases);
  for(const key of new Set(['fireIntensity','fireColorMode','blackbodyTemperatureK','fireStartColor','fireMidColor','fireEndColor','fireHue','saturation','emissionGamma','flameBlueStrength','sootStrength','glowSpread','volumeEmissionGain','toneMapper','toneLut','exposure','bloom','bloomStrength','bloomThreshold','denoise','denoiseMode','denoiseStrength','domainWidth','domainHeight','domainDepth',...Object.keys(EFFECT_RECIPE_FRAMING[entry.id]?.controls??{})])){
    // The minimal bases above omit untouched defaults; explicit recipe and
    // framing values must still agree with the real capture.
    if(resolved[key]!==undefined&&(Object.hasOwn(entry.patch??{},key)||Object.hasOwn(EFFECT_RECIPE_FRAMING[entry.id]?.controls??{},key)))assert.equal(recorded.controls[key],resolved[key],`${entry.id}: captured ${key}`);
  }
  if(candle){for(const key of['volumeEmissionGain','studioAmbient','miniatureDomain','domainWidth','domainHeight','domainDepth'])assert.equal(recorded.controls[key],entry.patch[key],key);assert.ok(recorded.captureBuild?.identity?.buildId,'New media has its own compiled capture receipt');}
  const atlas = await readFile(join(root, 'public/effect-library', `${entry.id}-atlas.webp`));
  assert.ok(atlas.byteLength <= 1024 * 1024, 'atlas budget');
  assert.equal(atlas.byteLength, recorded.atlas.byteLength);
  assert.equal(createHash('sha256').update(atlas).digest('hex'), recorded.atlas.sha256);
  assert.deepEqual(recorded.atlas.dimensions, [2048, 1536]);
  total += bytes.byteLength + atlas.byteLength;
}
assert.equal(sidecar.totalByteLength, total);
assert.doesNotMatch(sidecarRaw, /60 FPS garanti/);

console.log('[effect-library:behavior] catalogue, filtres Feu/Fumée, previews CSS et contrat de vignettes vérifiés.');
