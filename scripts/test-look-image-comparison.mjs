import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LOOK_COMPARISON_METHOD,
  LOOK_SNAPSHOT_METHOD,
  createLookFingerprint,
  createLookSnapshot,
  parseLookSnapshot,
} from '../src/diagnostics/lookSnapshot.ts';
import {
  FROZEN_LOOK_IMAGE_PAIR_METHOD,
  LOOK_IMAGE_COMPARISON_REFUSAL,
  admitLookImageComparison,
  assembleFrozenLookImagePair,
  isLookImageComparisonRefusal,
  parseFrozenLookImagePair,
  validateLookSnapshot,
} from '../src/diagnostics/lookImageComparison.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = await readFile(new URL('../src/diagnostics/lookImageComparison.ts', import.meta.url), 'utf8');
assert.doesNotMatch(source, /captureHighQualityFrameBlob|captureFrameBlob|GPUBuffer|mapAsync/);
assert.match(source, /frozen-look-image-pair-v1/);
assert.equal(FROZEN_LOOK_IMAGE_PAIR_METHOD, 'frozen-look-image-pair-v1');
assert.notEqual(FROZEN_LOOK_IMAGE_PAIR_METHOD, LOOK_SNAPSHOT_METHOD);
assert.notEqual(FROZEN_LOOK_IMAGE_PAIR_METHOD, LOOK_COMPARISON_METHOD);

const baseControls = {
  qualityPolicy: 'fixed',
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

const camera = {
  position: [0, 1.2, 4],
  target: [0, 0.4, 0],
  projection: 'perspective',
  fovOrSize: 35,
  near: 0.1,
  far: 40,
};
const canvas = { width: 1280, height: 720, devicePixelRatio: 1 };

function slot(label, patch = {}) {
  return createLookSnapshot({
    controls: { ...baseControls, ...patch },
    label,
    capturedAt: '2026-09-08T16:00:00.000Z',
  });
}

function request(overrides = {}) {
  return {
    backend: 'volume-3d',
    runtimeReady: true,
    debugView: 'beauty',
    pointerActive: false,
    collisionStatus: 'disabled',
    live: createLookFingerprint(baseControls),
    slotA: slot('A'),
    slotB: slot('B', { bloomStrength: 0.12, raySteps: 40 }),
    qualityProfileRequested: 'safe',
    qualityProfileEffective: 'safe',
    seed: 0x464c,
    canvas,
    camera,
    ...overrides,
  };
}

const admitted = admitLookImageComparison(request());
const historicalColour = slot('historical colour');
for (const key of ['emissionGamma','flameBlueStrength','sootStrength']) delete historicalColour.fingerprint.values[key];
const historicalAdmission = validateLookSnapshot(historicalColour);
assert.equal(historicalAdmission.fingerprint.values.emissionGamma, 1);
assert.equal(historicalAdmission.fingerprint.values.flameBlueStrength, 0);
assert.equal(historicalAdmission.fingerprint.values.sootStrength, 0);
for (const [key,value] of [['emissionGamma',0],['flameBlueStrength',true],['sootStrength',2]]) {
  const malformedColour = slot('bad colour'); malformedColour.fingerprint.values[key] = value;
  assert.equal(validateLookSnapshot(malformedColour).ok, false);
}
assert.equal(admitted.ok, true);
assert.equal(admitted.a.values.raySteps, 24);
assert.equal(admitted.b.values.raySteps, 40);
assert.equal(admitted.bEffective.values.raySteps, 24, 'le protocole commun prend les pas live');
assert.equal(admitted.bEffective.values.bloomStrength, 0.12, 'le look B hors qualité commune est conservé');
assert.equal(admitted.quality.policyEffective, 'fixed');
assert.equal(admitted.a.values.temporalDenoise, false);

const liveMutable = createLookFingerprint(baseControls);
const afterAdmit = admitLookImageComparison(request({ live: liveMutable }));
assert.equal(afterAdmit.ok, true);
liveMutable.values.raySteps = 99;
assert.equal(afterAdmit.live.values.raySteps, 24, 'l’admission clone après validation');

const incomplete = createLookSnapshot({
  controls: { ...baseControls, raySteps: undefined },
  label: 'trou',
});
assert.ok(parseLookSnapshot(incomplete), 'l’enveloppe snapshot actuelle reste permissive');
const full = validateLookSnapshot(incomplete);
assert.equal(full.ok, false);
assert.equal(full.code, LOOK_IMAGE_COMPARISON_REFUSAL.snapshot);
assert.match(full.path, /raySteps/);

assert.equal(admitLookImageComparison(request({
  live: createLookFingerprint({ ...baseControls, raySteps: Number.NaN }),
})).ok, false);
assert.equal(admitLookImageComparison(request({
  live: createLookFingerprint({ ...baseControls, denoiseMode: 'magic' }),
})).ok, false);
assert.equal(admitLookImageComparison(request({
  slotA: slot('A', { fireStartColor: 'red' }),
})).ok, false);

assert.equal(admitLookImageComparison(request({ backend: 'planar-2d' })).code, LOOK_IMAGE_COMPARISON_REFUSAL.backend);
assert.equal(admitLookImageComparison(request({ runtimeReady: false })).code, LOOK_IMAGE_COMPARISON_REFUSAL.notReady);
assert.equal(admitLookImageComparison(request({ debugView: 'density' })).code, LOOK_IMAGE_COMPARISON_REFUSAL.debugView);
assert.equal(admitLookImageComparison(request({ pointerActive: true })).code, LOOK_IMAGE_COMPARISON_REFUSAL.pointer);
assert.equal(admitLookImageComparison(request({ collisionStatus: 'building' })).code, LOOK_IMAGE_COMPARISON_REFUSAL.collision);
assert.equal(admitLookImageComparison(request({ collisionStatus: 'dirty' })).code, LOOK_IMAGE_COMPARISON_REFUSAL.collision);
assert.equal(admitLookImageComparison(request({
  live: createLookFingerprint({ ...baseControls, temporalDenoise: true }),
})).code, LOOK_IMAGE_COMPARISON_REFUSAL.temporal);
assert.equal(admitLookImageComparison(request({
  slotB: slot('B', { temporalDenoise: true }),
})).code, LOOK_IMAGE_COMPARISON_REFUSAL.temporal);
assert.equal(admitLookImageComparison(request({
  slotB: slot('B', { pointLightIntensity: 4 }),
})).code, LOOK_IMAGE_COMPARISON_REFUSAL.pointLight);
assert.equal(admitLookImageComparison(request({
  live: createLookFingerprint({ ...baseControls, qualityPolicy: 'auto' }),
})).code, LOOK_IMAGE_COMPARISON_REFUSAL.qualityPolicy);
assert.equal(admitLookImageComparison(request({ seed: 70_000 })).code, LOOK_IMAGE_COMPARISON_REFUSAL.seed);
assert.equal(admitLookImageComparison(request({ canvas: { ...canvas, width: 0 } })).code, LOOK_IMAGE_COMPARISON_REFUSAL.canvas);

const hashA = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const hashB = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const sidecar = assembleFrozenLookImagePair({
  admission: admitted,
  pairId: 'pair-test-1',
  generatedAt: '2026-09-08T16:01:00.000Z',
  simulationTimeSeconds: 1.25,
  engineGeneration: 7,
  sceneRevision: 3,
  collisionRevision: { available: false, reason: 'collision-disabled' },
  pngA: { sha256: hashA, byteLength: 1200 },
  pngB: { sha256: hashB, byteLength: 1300 },
  build: {
    method: 'flame-lab-build-identity-v1',
    sourceSha256: 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
    recipeSha256: 'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
    buildId: 'build-test',
    buildNonce: 'nonce-test',
  },
  environment: {
    os: { available: false, reason: 'os-unavailable' },
    gpu: 'Apple M-series',
    driver: { available: false, reason: 'driver-unavailable' },
    browser: 'Headless test',
  },
});
assert.equal(isLookImageComparisonRefusal(sidecar), false);
assert.equal(sidecar.method, FROZEN_LOOK_IMAGE_PAIR_METHOD);
assert.equal(sidecar.stateRevisions.engineGeneration, 7);
assert.equal(sidecar.stateRevisions.collisionRevision.available, false);
assert.equal(sidecar.environment.os.available, false);
assert.equal(sidecar.environment.gpu.available, true);
assert.equal(sidecar.environment.driver.available, false);
assert.equal(sidecar.neutralized.simulationStepped, false);
assert.equal(sidecar.quality.policyEffective, 'fixed');
assert.equal(sidecar.png.a.sha256, hashA);

const parsed = parseFrozenLookImagePair(JSON.parse(JSON.stringify(sidecar)));
assert.equal(isLookImageComparisonRefusal(parsed), false);
assert.equal(parsed.pairId, 'pair-test-1');
assert.equal(parsed.look.b.requested.values.raySteps, 40);
assert.equal(parsed.look.b.effective.values.raySteps, 24);

assert.equal(assembleFrozenLookImagePair({
  admission: admitted,
  pairId: 'pair-test-1',
  simulationTimeSeconds: 1,
  engineGeneration: 1,
  sceneRevision: 1,
  collisionRevision: 'not-a-revision-hash-but-a-string',
  pngA: { sha256: hashA, byteLength: 10 },
  pngB: { sha256: hashB, byteLength: 10 },
  build: null,
  environment: { os: null, gpu: null, driver: null, browser: null },
}).code, LOOK_IMAGE_COMPARISON_REFUSAL.revision);

assert.equal(assembleFrozenLookImagePair({
  admission: admitted,
  pairId: 'pair-test-1',
  simulationTimeSeconds: 1,
  engineGeneration: 1,
  sceneRevision: 1,
  collisionRevision: 2,
  pngA: { sha256: 'nope', byteLength: 10 },
  pngB: { sha256: hashB, byteLength: 10 },
  build: null,
  environment: { os: null, gpu: null, driver: null, browser: null },
}).code, LOOK_IMAGE_COMPARISON_REFUSAL.hash);

assert.equal(parseFrozenLookImagePair({
  ...sidecar,
  method: LOOK_COMPARISON_METHOD,
}).code, LOOK_IMAGE_COMPARISON_REFUSAL.sidecar);

const missingLive = admitLookImageComparison(request({ live: { method: LOOK_SNAPSHOT_METHOD } }));
assert.equal(missingLive.ok, false);
assert.equal(missingLive.code, LOOK_IMAGE_COMPARISON_REFUSAL.snapshot);

const repo = await readFile(resolve(root, 'docs/REPOSITORY_MAP.md'), 'utf8');
assert.match(repo, /lookImageComparison\.ts/);

console.log('[look-image-comparison:behavior] validation stricte, admission V1 et sidecar frozen-look-image-pair-v1 vérifiés.');
