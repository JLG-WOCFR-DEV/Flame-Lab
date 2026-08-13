/** Pure contracts for the diagnostics controller's campaign option resolver. */
import { strict as assert } from 'node:assert';
import { dirname, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const controller = await import(
  pathToFileURL(join(root, 'src/hooks/volumeDiagnosticsCampaignOptions.ts')).href
);

const trajectoryOptions = {
  'translation-slow': { preset: 'translation-slow', translationAmplitude: 2, rotationAmplitudeDegrees: 0 },
  'translation-fast': { preset: 'translation-fast', translationAmplitude: 4, rotationAmplitudeDegrees: 0 },
  'rotation-slow': { preset: 'rotation-slow', translationAmplitude: 0, rotationAmplitudeDegrees: 20 },
  'rotation-fast': { preset: 'rotation-fast', translationAmplitude: 0, rotationAmplitudeDegrees: 40 },
  combined: { preset: 'combined', translationAmplitude: 3, rotationAmplitudeDegrees: 60 },
};
const createTrajectoryOptions = (preset, overrides = {}) => ({
  ...trajectoryOptions[preset],
  ...Object.fromEntries(Object.entries(overrides).filter(([, value]) => value !== undefined)),
});

const translation = controller.resolveRigidMotionCampaignOptions(
  { preset: 'translation-slow' },
  'combined',
  'lite',
  createTrajectoryOptions,
);
const translationPreset = trajectoryOptions['translation-slow'];

assert.equal(translation.requestedPreset, 'translation-slow');
assert.equal(translation.resolvedRuntimeProfile, 'lite');
assert.equal(
  translation.options.rotationAmplitudeDegrees,
  translationPreset.rotationAmplitudeDegrees,
  'a bare API translation preset must not inherit the UI combined rotation amplitude',
);
assert.equal(
  translation.options.translationAmplitude,
  translationPreset.translationAmplitude,
  'the requested preset supplies its own translation envelope',
);

const explicitGate = controller.resolveRigidMotionCampaignOptions(
  { preset: 'rotation-fast', runtimeProfile: 'gate', sampleCount: 9 },
  'translation-slow',
  'lite',
  createTrajectoryOptions,
);
assert.equal(explicitGate.requestedPreset, 'rotation-fast');
assert.equal(explicitGate.resolvedRuntimeProfile, 'gate');
assert.equal(explicitGate.options.runtimeProfile, 'gate');
assert.equal(explicitGate.options.sampleCount, 9);

console.log('[volume-diagnostics-controller:behavior] résolution de preset/API rigide et profil runtime vérifiés.');
