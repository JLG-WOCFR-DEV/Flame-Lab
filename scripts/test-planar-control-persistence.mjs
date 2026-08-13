/** Versioned Planar2D control persistence checks (CPU only). */
import { strict as assert } from 'node:assert';
import { dirname, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const persistence = await import(
  pathToFileURL(join(root, 'src/components/planarControlPersistence.ts')).href
);
const presets = await import(
  pathToFileURL(join(root, 'src/components/planarControlPresets.ts')).href
);

const values = new Map();
const storage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, value),
  removeItem: (key) => values.delete(key),
};

const custom = {
  ...presets.DEFAULT_PLANAR_CONTROLS,
  sootSource: 1.12,
  smokeTurbulence: 14.5,
  smokeShadow: 1.8,
  obstacleMode: 'pillars',
  paused: true,
};
assert(persistence.savePlanarControls(custom, storage), 'écriture');
assert.deepEqual(persistence.loadPlanarControls(storage), custom, 'aller-retour v1');

storage.setItem(persistence.PLANAR_CONTROLS_STORAGE_KEY, JSON.stringify({
  schemaVersion: 1,
  controls: {
    ...custom,
    fuelRate: Infinity,
    smokeTurbulence: 900,
    multigridCycles: 2.8,
    obstacleMode: 'triangle',
    debugView: 'unknown',
  },
}));
const sanitized = persistence.loadPlanarControls(storage);
assert.equal(sanitized.fuelRate, presets.DEFAULT_PLANAR_CONTROLS.fuelRate, 'non fini → défaut');
assert.equal(sanitized.smokeTurbulence, 24, 'turbulence bornée');
assert.equal(sanitized.multigridCycles, 3, 'entier borné');
assert.equal(sanitized.obstacleMode, presets.DEFAULT_PLANAR_CONTROLS.obstacleMode, 'enum obstacle');
assert.equal(sanitized.debugView, presets.DEFAULT_PLANAR_CONTROLS.debugView, 'enum debug');
assert.equal(
  persistence.sanitizePlanarControls({ ...custom, sootSource: undefined }, custom).sootSource,
  custom.sootSource,
  'patch invalide → valeur courante',
);

storage.setItem(persistence.PLANAR_CONTROLS_STORAGE_KEY, '{cassé');
assert.deepEqual(
  persistence.loadPlanarControls(storage),
  presets.DEFAULT_PLANAR_CONTROLS,
  'JSON corrompu → défaut',
);
storage.setItem(persistence.PLANAR_CONTROLS_STORAGE_KEY, JSON.stringify({
  schemaVersion: 99,
  controls: custom,
}));
assert.deepEqual(
  persistence.loadPlanarControls(storage),
  presets.DEFAULT_PLANAR_CONTROLS,
  'version future refusée',
);
assert(persistence.clearPlanarControls(storage), 'suppression');
assert.equal(storage.getItem(persistence.PLANAR_CONTROLS_STORAGE_KEY), null, 'clé supprimée');

console.log('[planar-persistence:behavior] document v1, bornes, corruption, version future et suppression vérifiés.');
