import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readVolumeEngineSourcesAsync } from './volume-engine-sources.mjs';
import {
  DEFAULT_VIEWPORT_APPEARANCE,
  sanitizeViewportAppearance,
  sanitizeViewportColor,
  viewportColorToLinearRgb,
} from '../src/viewport/viewportAppearance.ts';

assert.deepEqual(sanitizeViewportAppearance(null), DEFAULT_VIEWPORT_APPEARANCE);
assert.deepEqual(
  sanitizeViewportAppearance({ color: '#AABBCC', pattern: 'dots' }),
  { color: '#aabbcc', pattern: 'dots' },
);
assert.deepEqual(
  sanitizeViewportAppearance({ color: 'red', pattern: 'noise' }),
  DEFAULT_VIEWPORT_APPEARANCE,
);
assert.equal(sanitizeViewportColor('#ffffff'), '#ffffff');
assert.deepEqual(viewportColorToLinearRgb('#000000'), [0, 0, 0]);
assert.deepEqual(viewportColorToLinearRgb('#ffffff'), [1, 1, 1]);
assert.notEqual(DEFAULT_VIEWPORT_APPEARANCE.color, '#050508', 'la fumée sombre ne doit plus partir sur le fond presque noir historique');

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const [stage, planarViewport, planarSolver, volumeViewport, volumeEngine, controls, look, view, planarPanel, categories] = await Promise.all([
  read('src/app-shell/AppViewportStage.tsx'),
  read('src/components/FlameViewport.tsx'),
  read('src/simulation/FlameMacSolver.ts'),
  read('src/components/VolumeFireViewport.tsx'),
  readVolumeEngineSourcesAsync(read),
  read('src/components/ViewportAppearanceControls.tsx'),
  read('src/components/volume-panel/VolumeLookCategory.tsx'),
  read('src/components/volume-panel/VolumeViewCategory.tsx'),
  read('src/components/PlanarControlPanel.tsx'),
  read('src/components/panelCategories.ts'),
]);

assert.match(stage, /data-background-pattern=\{appearance\.pattern\}/);
assert.equal((stage.match(/backgroundColor=\{appearance\.color\}/g) ?? []).length, 2);
assert.match(planarViewport, /viewportColorToLinearRgb\(backgroundColor\)/);
assert.match(planarSolver, /PARAMETER_FLOAT_COUNT\s*=\s*44/);
assert.match(planarSolver, /backgroundColor\[0\][\s\S]*backgroundColor\[1\][\s\S]*backgroundColor\[2\]/);
assert.match(volumeViewport, /setViewportBackgroundColor\(backgroundColor\)/);
assert.match(volumeEngine, /setViewportBackgroundColor\(color\)/);
assert.match(controls, /type="color"/);
assert.match(controls, /aria-pressed=\{appearance\.color === preset\.color\}/);
assert.match(controls, /aria-pressed=\{appearance\.pattern === pattern\.id\}/);
assert.doesNotMatch(look, /<ViewportAppearanceControls/);
assert.match(view, /<ViewportAppearanceControls/);
assert.match(view, /Aides de scène/);
assert.match(planarPanel, /visibleCategory === 'view'/);
assert.match(planarPanel, /<ViewportAppearanceControls/);
assert.match(categories, /id: 'view'/);
assert.match(categories, /label: 'Vue'/);
assert.match(categories, /label: 'Qualité'/);

for (const source of [stage, planarViewport, planarSolver, volumeViewport, controls]) {
  assert.doesNotMatch(source, /mapAsync\(|copyTextureToBuffer\(/, 'aucun readback GPU ne doit être ajouté au fond du viewport');
}

console.log('Viewport appearance behavior and wiring check passed.');
