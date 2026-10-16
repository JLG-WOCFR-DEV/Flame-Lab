import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// TypeScript is executed via experimental strip-types on Node 22+.
const {
  loadWorkbenchPreferences,
  saveWorkbenchPreferences,
} = await import(
  `../src/workbench/workbenchPreferences.ts?${Date.now()}`
);
const {
  loadLastVolumeQuality,
  saveLastVolumeQuality,
} = await import(
  `../src/workbench/volumeQualityPreference.ts?${Date.now()}`
);

const store = new Map();
const memoryStorage = {
  getItem(key) {
    return store.has(key) ? store.get(key) : null;
  },
  setItem(key, value) {
    store.set(key, String(value));
  },
  removeItem(key) {
    store.delete(key);
  },
};

globalThis.window = { localStorage: memoryStorage };

const defaults = loadWorkbenchPreferences();
assert.equal(defaults.audienceMode, 'creation');
assert.equal(defaults.expertMode, false);
assert.equal(defaults.profilerDrawerOpen, false);
assert.equal(defaults.onboardingDismissed, false);
assert.equal(defaults.density, 'compact');
assert.equal(defaults.debugLegendVisible, true);
assert.equal('presentationActive' in defaults, false);

saveWorkbenchPreferences({
  expertMode: true,
  audienceMode: 'lab',
  profilerDrawerOpen: true,
  onboardingDismissed: true,
  density: 'comfortable',
  debugLegendVisible: false,
});
const reloaded = loadWorkbenchPreferences();
assert.equal(reloaded.audienceMode, 'lab');
assert.equal(reloaded.expertMode, true);
assert.equal(reloaded.profilerDrawerOpen, true);
assert.equal(reloaded.onboardingDismissed, true);
assert.equal(reloaded.density, 'comfortable');
assert.equal(reloaded.debugLegendVisible, false);

store.set('flame-lab-workbench-preferences-v1', '{not-json');
const corrupted = loadWorkbenchPreferences();
assert.equal(corrupted.audienceMode, 'creation');
assert.equal(corrupted.expertMode, false);
assert.equal(corrupted.profilerDrawerOpen, false);
assert.equal(corrupted.onboardingDismissed, false);
assert.equal(corrupted.density, 'compact');
assert.equal(corrupted.debugLegendVisible, true);

store.set('flame-lab-workbench-preferences-v1', JSON.stringify({ audienceMode: 'lab' }));
assert.equal(loadWorkbenchPreferences().expertMode, true, 'legacy explicit Labo choice survives');
store.set('flame-lab-workbench-preferences-v1', JSON.stringify({ audienceMode: 'lab', expertMode: false }));
assert.equal(loadWorkbenchPreferences().expertMode, false);
assert.equal(loadWorkbenchPreferences().audienceMode, 'creation', 'new choice wins over old audience');
store.set('flame-lab-workbench-preferences-v1', JSON.stringify({ audienceMode: 'lab', expertMode: 'true' }));
assert.equal(loadWorkbenchPreferences().expertMode, false, 'corrupt nonboolean is Simple');

assert.equal(loadLastVolumeQuality(), null);
saveLastVolumeQuality('low');
assert.equal(loadLastVolumeQuality(), 'low');
saveLastVolumeQuality('safe');
assert.equal(loadLastVolumeQuality(), 'safe');
store.set('flame-lab-volume-quality-v1', 'not-a-profile');
assert.equal(loadLastVolumeQuality(), null);

const app = await readFile(resolve(root, 'src/App.tsx'), 'utf8');
const shell = await readFile(resolve(root, 'src/app-shell/AppShell.tsx'), 'utf8');
const chrome = await readFile(resolve(root, 'src/hooks/useWorkbenchChrome.ts'), 'utf8');
const solids = await readFile(resolve(root, 'src/components/volume-panel/VolumeSolidsCategory.tsx'), 'utf8');
const panel = await readFile(resolve(root, 'src/components/VolumeControlPanel.tsx'), 'utf8');

assert.match(app, /useWorkbenchChrome/);
assert.match(shell, /WorkbenchAppBar/);
assert.match(shell, /CommandPalette/);
assert.match(shell, /WorkbenchProfilerDrawer/);
assert.match(chrome, /togglePresentation/);
assert.match(chrome, /presentationActive/);
assert.match(chrome, /id: 'quality-low'/);
assert.match(chrome, /Qualité Économe/);
assert.match(app, /saveLastVolumeQuality\(quality\)/);
assert.match(app, /onQualityPreferenceChange: rememberVolumeQuality/);
assert.match(app, /if \(QUALITY_PINNED_BY_QUERY\) return;/);
assert.match(shell, /data-presentation=\{appBar\.presentationActive/);
assert.match(panel, /audienceMode/);
assert.match(panel, /category\.id !== 'lab'/);
assert.match(solids, /Réglages/);
assert.match(solids, /Mouvement/);
assert.match(solids, /Mesures/);
assert.match(solids, /Solides et collisions/);
assert.match(solids, /Valider ownership CSR/);
assert.match(solids, /Campagne de mouvement rigide/);

console.log('[workbench-preferences:behavior] defaults, persistence, corruption and UI wiring verified.');
