#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = async (path) => readFile(new URL(path, root), 'utf8');
const primitives = await read('src/components/ControlPrimitives.tsx');
const appStyles = await read('src/styles.css');
const dialkitHost = await read('src/styles/dialkit-host.css');
const styles = `${appStyles}\n${dialkitHost}`;
const mainEntry = await read('src/main.tsx');
const planarPanel = await read('src/components/PlanarControlPanel.tsx');
const volumePanel = await read('src/components/VolumeControlPanel.tsx');
const planarBridge = await read('src/components/PlanarDialBridge.tsx');
const volumeBridge = [
  await read('src/components/volumeDialConfig.ts'),
  await read('src/components/VolumeDialBridge.tsx'),
].join('\n');
const volumeLookCategory = await read('src/components/volume-panel/VolumeLookCategory.tsx');

function assertNativeSliderCoverage(source, constantName, bridgeLabel) {
  const dialRangeKeys = [...source.matchAll(/descriptorDialRange\(d\.([A-Za-z][A-Za-z0-9]*)/g)]
    .map((match) => match[1]);
  const nativeMap = source.match(
    new RegExp(`const ${constantName} = \\{([\\s\\S]*?)\\n\\} as const satisfies`),
  );
  assert(nativeMap, `${bridgeLabel}: registre de sliders natifs absent`);
  const nativeKeys = [...nativeMap[1].matchAll(/'([A-Za-z][A-Za-z0-9]*)'/g)]
    .map((match) => match[1]);
  assert.equal(
    new Set(nativeKeys).size,
    nativeKeys.length,
    `${bridgeLabel}: un paramètre ne doit produire qu'un range natif`,
  );
  assert.deepEqual(
    nativeKeys.toSorted(),
    [...new Set(dialRangeKeys)].toSorted(),
    `${bridgeLabel}: chaque slider DialKit doit avoir exactement un range natif`,
  );
}

assert.match(primitives, /export function SliderPrimitive\s*\(/);
assert.match(primitives, /export const Slider = SliderPrimitive/);
assert.match(primitives, /aria-valuetext=\{accessibleValue\}/);
assert.match(primitives, /aria-valuemin=\{min\}/);
assert.match(primitives, /aria-valuemax=\{max\}/);
assert.match(primitives, /aria-valuenow=\{value\}/);
assert.match(primitives, /formatParameterAriaValue/);
assert.match(primitives, /export function DialKitAccessibleSliderLayer/);
assert.match(primitives, /querySelectorAll<HTMLElement>\('\.dialkit-slider'\)/);
assert.match(primitives, /slider\.setAttribute\('aria-hidden', 'true'\)/);
assert.match(primitives, /new MutationObserver\(sync\)/);
assert.match(primitives, /directInput\.setAttribute\('aria-label', `Saisie directe : \$\{label\}`\)/);
assert.doesNotMatch(primitives, /role=["']slider["']/);
assert.match(styles, /\.dialkit-inline-host \.dialkit-slider-label\s*\{[^}]*inset-inline-end:\s*88px/);
assert.match(styles, /\.dialkit-inline-host \.dialkit-slider-value\s*\{[\s\S]*?width:\s*6\.5ch/);
assert.match(styles, /\.dialkit-accessible-sliders\s*\{[\s\S]*?pointer-events:\s*none/);
assert.match(styles, /\.dialkit-accessible-slider:focus-within\s*\{[\s\S]*?clip-path:\s*none[\s\S]*?pointer-events:\s*auto/);
assert.match(styles, /@media \(forced-colors: active\)[\s\S]*?outline:\s*2px solid Highlight/);
assert.match(styles, /@media \(max-width: 380px\)/);
assert.doesNotMatch(styles, /max-width:\s*calc\(100%\s*-\s*112px\)/);
assert.match(planarBridge, /descriptorDialRange/);
assert.match(planarBridge, /descriptorDialKey/);
assert.match(planarBridge, /descriptorEpsilon/);
assert.match(planarBridge, /PLANAR_DIAL_SLIDER_KEYS/);
assert.match(planarBridge, /<DialKitAccessibleSliderLayer/);
assert.match(planarBridge, /<SliderPrimitive/);
assert.doesNotMatch(planarBridge, /role=["']slider["']/);
assertNativeSliderCoverage(planarBridge, 'PLANAR_DIAL_SLIDER_KEYS', 'Planar2D');
assert.match(volumeBridge, /descriptorDialRange/);
assert.match(volumeBridge, /descriptorDialKey/);
assert.match(volumeBridge, /descriptorEpsilon/);
assert.match(volumeBridge, /VOLUME_DIAL_SLIDER_KEYS/);
assert.match(volumeBridge, /<DialKitAccessibleSliderLayer/);
assert.match(volumeBridge, /<SliderPrimitive/);
assert.doesNotMatch(volumeBridge, /role=["']slider["']/);
assertNativeSliderCoverage(volumeBridge, 'VOLUME_DIAL_SLIDER_KEYS', 'Volume3D');
assert.match(volumeLookCategory, /RAYMARCH_OPT_IN_PRESETS\s*=\s*\[[\s\S]*?steps:\s*64[\s\S]*?steps:\s*128[\s\S]*?steps:\s*192[\s\S]*?steps:\s*256/);
assert.match(volumeLookCategory, /label:\s*'256 · Extrême'/);
assert.match(volumeLookCategory, /aria-label="Paliers raymarch manuels"/);
assert.match(volumeLookCategory, /aria-pressed=\{controls\.raySteps === preset\.steps\}/);
assert.match(volumeLookCategory, /onClick=\{\(\) => onChange\('raySteps', preset\.steps\)\}/);
assert.match(mainEntry, /import 'dialkit\/styles\.css'/);
assert.match(mainEntry, /import '\.\/styles\/dialkit-host\.css'/);
assert.match(
  mainEntry,
  /import 'dialkit\/styles\.css';\s*import '\.\/styles\.css';\s*import '\.\/styles\/dialkit-host\.css'/,
  'vendor DialKit → app chrome → host overrides',
);
assert.doesNotMatch(planarPanel, /import 'dialkit\/styles\.css'/);
assert.doesNotMatch(volumePanel, /import 'dialkit\/styles\.css'/);
assert.match(dialkitHost, /Flame Lab — DialKit host layer/);
assert.doesNotMatch(appStyles, /\.dialkit-inline-host \.dialkit-slider-label/);

console.log('[control-contracts:check] un range natif sémantique par slider DialKit, clavier/focus visibles, ARIA explicite, layout label/valeur et paliers raymarch opt-in vérifiés.');
