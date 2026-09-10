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
  CREATION_HIDDEN_DIAL_SLIDER_KEYS,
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
assert.ok(fluid.dynamique);
assert.equal(fluid.dynamique._collapsed, true, 'Dynamics stay folded');
assert.equal(fluid.durées._collapsed, true);
assert.equal(fluid.émission._collapsed, undefined, 'Emission folder opens first');
assert.equal(fluid.dynamique.réinit.type, 'action');
const look = volumeDialConfig('Rendu', DEFAULT_VOLUME_CONTROLS);
assert.ok(look.feuEtCouleur);
assert.ok(look.budgetRendu);
assert.equal(look.feuEtCouleur._collapsed, undefined, 'Look folder opens first');
assert.equal(look.budgetRendu._collapsed, true, 'Budget folder stays folded');
assert.equal(look.budgetRendu.réinit.type, 'action');

const creationFluid = filterDialTree(fluid, 'creation');
assert.equal(creationFluid.émission, undefined, 'Création leaves live emission to Source VFX');
assert.equal(creationFluid.durées, undefined, 'Création drops empty lifespan folder');
assert.ok(creationFluid.dynamique, 'Création keeps buoyancy / turbulence');
assert.equal(creationFluid.dynamique._collapsed, undefined, 'Création opens dynamics once emission is hidden');
assert.ok(CREATION_HIDDEN_DIAL_SLIDER_KEYS.has('smokeDensity'));
assert.ok(CREATION_HIDDEN_DIAL_SLIDER_KEYS.has('temperature'));
assert.ok(CREATION_HIDDEN_DIAL_SLIDER_KEYS.has('surfaceEmissionRate'));

const creationLook = filterDialTree(look, 'creation');
assert.equal(
  creationLook.budgetRendu,
  undefined,
  'Création leaves ray / scale / pression to Fichier + paliers manuels',
);
assert.equal(creationLook.projectionFluide, undefined);
assert.ok(creationLook.feuEtCouleur);
assert.equal(creationLook.feuEtCouleur._collapsed, undefined);
const labFluid = filterDialTree(fluid, 'lab');
assert.ok(labFluid.émission, 'Lab keeps the emission template folder');

assert.ok(CREATION_HIDDEN_DIAL_SLIDER_KEYS.has('raySteps'));
assert.ok(CREATION_HIDDEN_DIAL_SLIDER_KEYS.has('renderScale'));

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
  {
    ...snapshot.values,
    dynamique: {
      ...snapshot.values.dynamique,
      flottabilité: DEFAULT_VOLUME_CONTROLS.buoyancy + 0.5,
    },
  },
  DEFAULT_VOLUME_CONTROLS,
  (key, value) => changes.push([key, value]),
);
assert.deepEqual(changes, [['buoyancy', DEFAULT_VOLUME_CONTROLS.buoyancy + 0.5]]);

const { applyVolumeDialAction } = await vite.ssrLoadModule('/src/components/volumeDialConfig.ts');
const resets = [];
applyVolumeDialAction('Fluide', 'dynamique.réinit', (key, value) => resets.push([key, value]));
assert.ok(resets.some(([key]) => key === 'buoyancy'));

const bridge = await readFile(join(root, 'src/components/VolumeDialBridge.tsx'), 'utf8');
const lineCount = bridge.split('\n').length;
assert.ok(lineCount < 180, `VolumeDialBridge must stay thin (got ${lineCount} lines)`);
assert.match(bridge, /volumeDialConfig/);
assert.match(bridge, /applyVolumeDialAction/);
assert.doesNotMatch(bridge, /function lookConfig/);

console.log('[volume-dial-config:behavior] folders, Création filter, snapshot and apply verified.');
} finally {
  await vite.close();
}
