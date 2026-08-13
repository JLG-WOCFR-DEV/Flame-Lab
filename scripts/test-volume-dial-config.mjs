/**
 * Behavioral checks for the extracted Volume DialKit config (no React / GPU).
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const vite = await createServer({
  root,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true },
});
try {
const {
  applyVolumeDialValues,
  collectVolumeDialSnapshot,
  filterDialTree,
  VOLUME_DIAL_SLIDER_KEYS,
  volumeDialConfig,
} = await vite.ssrLoadModule('/src/components/volumeDialConfig.ts');

const { DEFAULT_VOLUME_CONTROLS } = await vite.ssrLoadModule(
  '/src/components/volumeControlConfig.ts',
);

assert.equal(VOLUME_DIAL_SLIDER_KEYS.Fluide.includes('simulationSpeed'), false);
assert.ok(VOLUME_DIAL_SLIDER_KEYS.Rendu.includes('fireIntensity'));
assert.ok(VOLUME_DIAL_SLIDER_KEYS.Solides.includes('collisionSlip'));

const fluid = volumeDialConfig('Fluide', DEFAULT_VOLUME_CONTROLS);
assert.equal(typeof fluid, 'object');
const look = volumeDialConfig('Rendu', DEFAULT_VOLUME_CONTROLS);
assert.ok(look.feuEtCouleur);
assert.ok(look.budgetRendu);

const creationLook = filterDialTree(look, 'creation');
assert.equal(creationLook.budgetRendu, undefined, 'Création hides advanced look folders');
assert.ok(creationLook.feuEtCouleur);

const snapshot = collectVolumeDialSnapshot('Fluide', DEFAULT_VOLUME_CONTROLS);
assert.ok(snapshot.signature.includes(String(DEFAULT_VOLUME_CONTROLS.buoyancy)));
const again = collectVolumeDialSnapshot('Fluide', DEFAULT_VOLUME_CONTROLS);
assert.equal(snapshot.signature, again.signature);

const patched = [];
applyVolumeDialValues(
  'Fluide',
  { ...snapshot.values, Portance: DEFAULT_VOLUME_CONTROLS.buoyancy + 1 },
  DEFAULT_VOLUME_CONTROLS,
  (key, value) => patched.push([key, value]),
);
assert.equal(patched.length, 0, 'unknown DialKit keys must not mutate controls');

const changes = [];
applyVolumeDialValues(
  'Fluide',
  { ...snapshot.values, flottabilité: DEFAULT_VOLUME_CONTROLS.buoyancy + 0.5 },
  DEFAULT_VOLUME_CONTROLS,
  (key, value) => changes.push([key, value]),
);
assert.deepEqual(changes, [['buoyancy', DEFAULT_VOLUME_CONTROLS.buoyancy + 0.5]]);

const bridge = await readFile(join(root, 'src/components/VolumeDialBridge.tsx'), 'utf8');
const lineCount = bridge.split('\n').length;
assert.ok(lineCount < 180, `VolumeDialBridge must stay thin (got ${lineCount} lines)`);
assert.match(bridge, /volumeDialConfig/);
assert.doesNotMatch(bridge, /function lookConfig/);

console.log('[volume-dial-config:behavior] folders, Création filter, snapshot and apply verified.');
} finally {
  await vite.close();
}
