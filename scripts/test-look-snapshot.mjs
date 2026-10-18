import assert from 'node:assert/strict';
import {
  LOOK_COMPARISON_METHOD,
  LOOK_SNAPSHOT_METHOD,
  compareLookSnapshots,
  createLookFingerprint,
  createLookSnapshot,
  lookControlsFromSnapshot,
  lookSnapshotFileName,
  lookSnapshotMatchesControls,
  nextLookAbSlot,
  parseLookSnapshot,
} from '../src/diagnostics/lookSnapshot.ts';

/** Minimal control bag — avoids pulling volumeControlConfig (domain imports). */
const baseControls = {
  qualityPolicy: 'auto',
  raySteps: 24,
  renderScale: 0.58,
  denoise: false,
  denoiseStrength: 0.28,
  denoiseMode: 'bilateral',
  temporalDenoise: false,
  temporalDenoiseDamp: 0.84,
  sharpen: false,
  sharpenAmount: 0.45,
  toneLut: 0.5,
  bloom: true,
  bloomStrength: 0.045,
  bloomRadius: 0.65,
  bloomThreshold: 0.55,
  fireIntensity: 28,
  glowSpread: 3.6,
  shadowAbsorption: 2.2,
  shadowAmbient: 0.18,
  asymmetry: 0.05,
  powderStrength: 0.35,
  multiScattering: 0.28,
  saturation: 1.05,
  fireHue: -6,
  fireColorMode: 'ramp',
  blackbodyTemperatureK: 1900,
  compositeMode: 'legacy',
  fireStartColor: '#ffd27a',
  fireMidColor: '#e85a10',
  fireEndColor: '#8a1200',
  exposure: 1.25,
  pointLightIntensity: 3.2,
  keyLightIntensity: 420,
};

const a = createLookSnapshot({
  controls: baseControls,
  label: 'A',
  note: 'baseline',
});
assert.equal(a.method, LOOK_SNAPSHOT_METHOD);
assert.equal(a.fingerprint.values.denoiseMode, 'bilateral');

const bControls = {
  ...baseControls,
  raySteps: 32,
  renderScale: 0.72,
  temporalDenoise: true,
  sharpen: true,
  toneLut: 0.7,
  compositeMode: 'transmittance',
};
const b = createLookSnapshot({ controls: bControls, label: 'B-nettete' });
const cmp = compareLookSnapshots(a, b);
assert.equal(cmp.method, LOOK_COMPARISON_METHOD);
assert.equal(cmp.identical, false);
assert.ok(cmp.deltas.some((d) => d.key === 'raySteps'));
assert.ok(cmp.deltas.some((d) => d.key === 'temporalDenoise'));
assert.ok(cmp.deltas.some((d) => d.key === 'toneLut'));
assert.ok(cmp.deltas.some((d) => d.key === 'compositeMode'));

const same = compareLookSnapshots(a, createLookSnapshot({
  controls: baseControls,
  label: 'A2',
}));
assert.equal(same.identical, true);

const fp = createLookFingerprint(baseControls);
assert.equal(fp.method, LOOK_SNAPSHOT_METHOD);
assert.match(lookSnapshotFileName('Netteté'), /^flame-lab-look-nettet/);

const restored = lookControlsFromSnapshot(b);
assert.equal(restored.raySteps, 32);
assert.equal(restored.temporalDenoise, true);
assert.equal(parseLookSnapshot(a)?.label, 'A');
assert.equal(parseLookSnapshot({ method: 'nope' }), null);
assert.equal(parseLookSnapshot(null), null);

assert.equal(lookSnapshotMatchesControls(a, baseControls), true);
assert.equal(lookSnapshotMatchesControls(a, bControls), false);
assert.equal(nextLookAbSlot({ a, b }, baseControls), 'b');
assert.equal(nextLookAbSlot({ a, b }, bControls), 'a');
assert.equal(nextLookAbSlot({ a: null, b }, bControls), 'b');
assert.equal(nextLookAbSlot({ a: null, b: null }, baseControls), null);

console.log('[look-snapshot:behavior] fingerprint, deltas and identical compare verified.');
const oldLook = structuredClone(a);
delete oldLook.fingerprint.values.emissionReconstruction;
delete oldLook.fingerprint.values.emissionGamma;
delete oldLook.fingerprint.values.flameBlueStrength;
delete oldLook.fingerprint.values.sootStrength;
assert.equal(parseLookSnapshot(oldLook).fingerprint.values.emissionGamma, 1);
assert.equal(parseLookSnapshot(oldLook).fingerprint.values.flameBlueStrength, 0);
assert.equal(parseLookSnapshot(oldLook).fingerprint.values.sootStrength, 0);
assert.equal(parseLookSnapshot(oldLook).fingerprint.values.emissionReconstruction, false);
const smoothed = createLookSnapshot({ controls: { ...baseControls, emissionReconstruction: true }, label: 'smoothed' });
assert(compareLookSnapshots(a, smoothed).deltas.some(d => d.key === 'emissionReconstruction'));
