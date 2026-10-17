#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  collectVolumeSceneAssetIds,
  parseVolumeSceneDocument,
  sanitizeVolumeSceneDocument,
} from '../src/scene/sceneDocument.ts';

const defaults = {
  showFloorGrid: false,
  emissionEnabled: true,
  paused: false,
  qualityPolicy: 'auto',
  adaptiveSimulationQuality: false,
  simulationQuality: 1,
  cameraFollowEmitter: false,
  cameraFollowAnchor: 'base',
  volumeShadows: 'auto',
  simulationSpeed: 1.2,
  smokeDensity: 11.02,
  temperature: 8,
  motionBoost: 0.2,
  windStrength: 6.5,
  buoyancy: 7.1,
  smokeWeight: 0.15,
  turbulence: 3.2,
  turbulenceDecay: 0.25,
  turbulenceFrequency: 7.4,
  vorticityConfinement: 0,
  velocityDamping: 0.57,
  smokeLifespan: 3.5,
  fireLifespan: 1.3,
  pressureIterations: 4,
  raySteps: 16,
  renderScale: 0.55,
  denoise: true,
  denoiseStrength: 0.5,
  bloom: true,
  bloomStrength: 0.1,
  bloomRadius: 1,
  bloomThreshold: 0.5,
  fireIntensity: 40,
  glowSpread: 5,
  shadowAbsorption: 2.72,
  shadowAmbient: 0.24,
  asymmetry: 0,
  powderStrength: 0.5,
  multiScattering: 0.4,
  saturation: 1.1,
  fireHue: 0,
  fireColorMode: 'ramp',
  blackbodyTemperatureK: 1900,
  compositeMode: 'transmittance',
  advectionScheme: 'semi-lagrangian',
  fireStartColor: '#ffe68c',
  fireMidColor: '#ff7305',
  fireEndColor: '#ff0000',
  exposure: 2,
  teapotEmissive: 0.2,
  pointLightIntensity: 10,
  keyLightIntensity: 900,
  debugView: 'beauty',
  sliceAxis: 'xz',
  slicePosition: 0.5,
  diagnosticGain: 1,
  diagnosticGrid: false,
  surfaceSampleCount: 4096,
  surfaceEmissionRate: 0.35,
  surfaceJitter: 0.035,
  surfaceNormalOffset: 0.04,
  autoRotateEmitter: true,
  collisionsEnabled: true,
  collisionSourceMode: 'all',
  collisionFillMode: 'closed',
  collisionShellThickness: 0,
  collisionClosingIterations: 0,
  collisionMinimumComponentVoxels: 0,
  collisionDistanceBand: 8,
  collisionFaceApertureMode: 'sdf',
  collisionFaceApertureSupersample: 1,
  collisionSlip: 0.8,
  collisionPushOut: 1,
  collisionMinimumFluidFraction: 0.1,
  collisionSmallCellStabilization: 'clamp',
  collisionSmallCellRedistributionStrength: 1,
  collisionSmallCellMinimumOpenFace: 0.01,
  collisionMotionMode: 'static',
  collisionWallCoupling: 1,
  collisionMaximumLinearSpeed: 20,
  collisionMaximumAngularSpeed: 12,
  domainWidth: 12,
  domainHeight: 12,
  domainDepth: 24,
  domainCenterX: 0,
  domainCenterZ: 0,
  domainBottomOffset: 0.4,
  showDomainBounds: false,
  showWorldAxes: false,
  timelineEnabled: true,
  timelineClearEnabled: false,
  timelineClearAt: 10,
};

const settings = {
  smokeDensity: 8,
  temperature: 7,
  surfaceEmissionRate: 0.3,
  surfaceSampleCount: 1024,
  motionBoost: 0.1,
  windStrength: 5,
  autoRotate: false,
  ignitionDuration: 0.7,
  extinctionDuration: 1.2,
  timelineEnabled: true,
  igniteAt: 1,
  extinguishAt: 5,
};

const raw = {
  kind: 'flame-lab-volume-scene',
  schemaVersion: 1,
  appVersion: 'future-build',
  savedAt: 'not-a-date',
  quality: 'unknown',
  fieldMigrationMode: 'stretch',
  controls: {
    ...defaults,
    simulationSpeed: Infinity,
    pressureIterations: 500,
    raySteps: 999,
    qualityPolicy: 'invalid',
    renderScale: -2,
    fireStartColor: 'orange',
    fireColorMode: 'neon',
    blackbodyTemperatureK: 99_999,
    compositeMode: 'hdr-fusion',
    advectionScheme: 'spectral',
    vorticityConfinement: 9,
    domainWidth: 500,
    collisionFaceApertureMode: 'geometric-cutcell',
    collisionFaceApertureSupersample: 99,
    collisionMotionMode: 'selected-rigid',
    collisionWallCoupling: 2,
    collisionMaximumLinearSpeed: -10,
    collisionMaximumAngularSpeed: 1_000,
  },
  simulationTime: -50,
  timelineClearTriggered: 1,
  selectedEmitterId: 'missing',
  emitters: [
    {
      id: 'duplicate',
      slot: 0,
      source: 'teapot',
      assetId: null,
      name: 'A',
      selectedPrimitiveIds: ['p0', 'p0'],
      settings: { ...settings, smokeDensity: 999, surfaceSampleCount: 1 },
      lifecycle: 'burning',
      envelope: 5,
      transform: {
        position: [1, 2, 3],
        quaternion: [0, 2, 0, 0],
        scale: [0, 2, 5000],
      },
      timelineIgniteTriggered: true,
      timelineExtinguishTriggered: false,
    },
    {
      id: 'duplicate',
      slot: 0,
      source: 'imported',
      assetId: 'asset-model',
      name: 'B',
      selectedPrimitiveIds: ['p1'],
      settings,
      lifecycle: 'igniting',
      envelope: 0.25,
      transform: {
        position: [4, 5, 6],
        quaternion: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
      timelineIgniteTriggered: true,
      timelineExtinguishTriggered: false,
    },
    {
      id: 'invalid-import',
      slot: 2,
      source: 'imported',
      assetId: 'bad id with spaces',
      name: 'Must be dropped',
      selectedPrimitiveIds: [],
      settings,
      lifecycle: 'off',
      envelope: 0,
      transform: {
        position: [0, 0, 0],
        quaternion: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    },
  ],
};

const document = sanitizeVolumeSceneDocument(raw, defaults);
{
  const local = structuredClone(document);
  local.emitters[0].settings.vfxSeedShape = 'upward-disc-v1';
  assert.equal(sanitizeVolumeSceneDocument(local, defaults).emitters[0].settings.vfxSeedShape, 'upward-disc-v1');
  for (const schemaVersion of [1, 5, 8]) {
    assert.equal(sanitizeVolumeSceneDocument({ ...local, schemaVersion }, defaults).emitters[0].settings.vfxSeedShape, undefined);
  }
  local.emitters[0].settings.vfxSeedShape = 'unknown';
  assert.throws(() => sanitizeVolumeSceneDocument(local, defaults), /VFX inconnue/);
}

assert.equal(document.schemaVersion, 11, 'legacy scenes migrate to the current schema');
assert.deepEqual(document.realism, {
  requested: 'visual-vfx-v1',
  modelVersion: 'visual-vfx-v1',
});
assert.deepEqual(document.emitters[0].material, {
  presetId: 'non-combustible-v1',
  overrides: {},
  initialFuelLoad: 0,
  initialMoisture: 0,
}, 'historical scenes must not become combustible during migration');
assert.equal(document.quality, 'balanced');
assert.equal(document.fieldMigrationMode, 'stretch');
assert.equal(document.simulationTime, 0);
assert.equal(document.timelineClearTriggered, true);
assert.equal(document.controls.simulationSpeed, defaults.simulationSpeed);
assert.equal(document.controls.pressureIterations, 32);
assert.equal(document.controls.raySteps, 256);
assert.equal(document.controls.qualityPolicy, 'auto');
assert.equal(document.controls.renderScale, 0.1);
assert.equal(document.controls.fireStartColor, defaults.fireStartColor);
assert.equal(document.controls.fireColorMode, 'ramp', 'invalid fire color mode falls back');
assert.equal(document.controls.blackbodyTemperatureK, 4_500, 'blackbody kelvin clamped');
assert.equal(document.controls.compositeMode, defaults.compositeMode, 'invalid composite mode falls back');
assert.equal(document.controls.advectionScheme, defaults.advectionScheme, 'invalid advection scheme falls back');
assert.equal(document.controls.vorticityConfinement, 1, 'vorticity confinement clamped');
assert.equal(document.controls.domainWidth, 32);
assert.equal(document.controls.showWorldAxes, false, 'world axes stay off when the scene omits them');
assert.equal(document.controls.cameraFollowAnchor, 'base', 'legacy scenes keep base follow');
assert.equal(document.controls.volumeShadows, 'auto', 'legacy scenes keep profile shadows');
assert.equal(document.controls.collisionFaceApertureMode, 'geometric-cutcell');
assert.equal(document.controls.collisionFaceApertureSupersample, 1);
assert.equal(document.controls.collisionMotionMode, 'selected-rigid');
assert.equal(document.controls.collisionWallCoupling, 1);
assert.equal(document.controls.collisionMaximumLinearSpeed, 0.1);
assert.equal(document.controls.collisionMaximumAngularSpeed, 100);
assert.equal(document.emitters.length, 2, 'imported emitters without a stable asset ID are removed');
assert.deepEqual(document.emitters.map((emitter) => emitter.id), ['duplicate', 'duplicate-2']);
assert.deepEqual(document.emitters.map((emitter) => emitter.slot), [0, 1]);
assert.equal(document.selectedEmitterId, 'duplicate');
assert.deepEqual(document.emitters[0].selectedPrimitiveIds, ['p0']);
assert.equal(document.emitters[0].settings.smokeDensity, 20);
assert.equal(document.emitters[0].settings.surfaceSampleCount, 128);
assert.equal(document.emitters[0].envelope, 1);
assert.deepEqual(document.emitters[0].transform.quaternion, [0, 1, 0, 0]);
assert.deepEqual(document.emitters[0].transform.scale, [0.001, 2, 1000]);
assert.deepEqual(collectVolumeSceneAssetIds(document), ['asset-model']);
assert.ok(Number.isFinite(Date.parse(document.savedAt)));

const axesOn = sanitizeVolumeSceneDocument({
  ...document,
  controls: { ...document.controls, showWorldAxes: true },
}, defaults);
assert.equal(axesOn.controls.showWorldAxes, true, 'opt-in world axes survive sanitization');

const tipOn = sanitizeVolumeSceneDocument({
  ...document,
  controls: { ...document.controls, cameraFollowAnchor: 'tip' },
}, defaults);
assert.equal(tipOn.controls.cameraFollowAnchor, 'tip', 'plume-tip follow survives sanitization');

const shadowsOn = sanitizeVolumeSceneDocument({
  ...document,
  controls: { ...document.controls, volumeShadows: 'on' },
}, defaults);
assert.equal(shadowsOn.controls.volumeShadows, 'on', 'forced volume shadows survive sanitization');

const parsed = parseVolumeSceneDocument(JSON.stringify(document), defaults);
assert.deepEqual(parsed.emitters.map((emitter) => emitter.id), ['duplicate', 'duplicate-2']);
await assert.rejects(
  async () => parseVolumeSceneDocument('{', defaults),
  /JSON de scène invalide/,
);
await assert.rejects(
  async () => sanitizeVolumeSceneDocument({ ...raw, kind: 'other' }, defaults),
  /Type de document/,
);
await assert.rejects(
  async () => sanitizeVolumeSceneDocument({ ...raw, schemaVersion: 12 }, defaults),
  /Version de scène/,
);

const reactive = sanitizeVolumeSceneDocument({
  ...raw,
  schemaVersion: 2,
  realism: {
    requested: 'reactive-volume-v1',
    modelVersion: 'reactive-volume-v1',
    active: 'visual-vfx-v1',
    fallbackReason: 'reactive-model-unavailable',
  },
}, defaults);
assert.deepEqual(reactive.realism, {
  requested: 'reactive-volume-v1',
  modelVersion: 'reactive-volume-v1',
});
assert.equal('active' in reactive.realism, false, 'runtime fallback must not be serialized');
assert.equal(reactive.schemaVersion, 11, 'v2 scenes migrate to v11');
assert.equal(reactive.emitters[0].material.presetId, 'non-combustible-v1');

const invalidRealism = sanitizeVolumeSceneDocument({
  ...raw,
  schemaVersion: 2,
  realism: { requested: 'perfect-fire-v99' },
}, defaults);
assert.equal(invalidRealism.realism.requested, 'visual-vfx-v1');

const authoredMaterial = sanitizeVolumeSceneDocument({
  ...raw,
  schemaVersion: 3,
  realism: {
    requested: 'surface-causal-v1',
    modelVersion: 'surface-causal-v1',
  },
  emitters: raw.emitters.map((emitter, index) => ({
    ...emitter,
    material: index === 0
      ? {
          presetId: 'fabric-v1',
          initialFuelLoad: -1,
          initialMoisture: Number.NaN,
          overrides: Object.fromEntries(
            Array.from({ length: 40 }, (_, itemIndex) => [`unknown-${itemIndex}`, itemIndex]),
          ),
        }
      : {
          presetId: 'wood-v1',
          initialFuelLoad: 0.7,
          initialMoisture: 0.3,
          overrides: { ignitionThreshold: 0.62 },
        },
  })),
}, defaults);
assert.deepEqual(authoredMaterial.emitters[0].material, {
  presetId: 'fabric-v1',
  overrides: {},
  initialFuelLoad: 0,
  initialMoisture: 0.08,
});
assert.deepEqual(authoredMaterial.emitters[1].material, {
  presetId: 'wood-v1',
  overrides: { ignitionThreshold: 0.62 },
  initialFuelLoad: 0.7,
  initialMoisture: 0.3,
});

const historicalAuthorMaterial = {
  presetId: 'wood-v1',
  initialFuelLoad: 1,
  initialMoisture: 0,
};
const expectedHistoricalMaterial = {
  presetId: 'non-combustible-v1',
  overrides: {},
  initialFuelLoad: 0,
  initialMoisture: 0,
};
function minimalBoxScene(schemaVersion, material = historicalAuthorMaterial) {
  return {
    kind: 'flame-lab-volume-scene',
    schemaVersion,
    quality: 'safe',
    fieldMigrationMode: 'reset',
    controls: defaults,
    emitters: [{
      id: 'box-1',
      slot: 0,
      source: 'box',
      name: 'Cube',
      selectedPrimitiveIds: [],
      material,
      settings,
      lifecycle: 'off',
      envelope: 0,
      transform: {
        position: [0, 0, 0],
        quaternion: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
    }],
  };
}
for (const schemaVersion of [1, 2]) {
  const migrated = sanitizeVolumeSceneDocument(minimalBoxScene(schemaVersion), defaults);
  assert.equal(migrated.schemaVersion, 11, `schema ${schemaVersion} migrates to v11`);
  assert.deepEqual(
    migrated.emitters[0].material,
    expectedHistoricalMaterial,
    `schema ${schemaVersion} must ignore a reserved v3 material key`,
  );
  const parsed = parseVolumeSceneDocument(JSON.stringify(minimalBoxScene(schemaVersion)), defaults);
  assert.deepEqual(parsed.emitters[0].material, expectedHistoricalMaterial, `parse schema ${schemaVersion}`);
  const malformed = sanitizeVolumeSceneDocument(minimalBoxScene(schemaVersion, {
    presetId: 'not-a-preset',
    initialFuelLoad: Number.NaN,
    extra: true,
  }), defaults);
  assert.deepEqual(malformed.emitters[0].material, expectedHistoricalMaterial);
}
const currentMaterial = sanitizeVolumeSceneDocument(minimalBoxScene(3), defaults);
assert.deepEqual(currentMaterial.emitters[0].material, {
  presetId: 'wood-v1',
  overrides: {},
  initialFuelLoad: 1,
  initialMoisture: 0,
}, 'schema 3 must keep a valid author material');

console.log('[scene-document:behavior] migrations historiques→v11, réalisme et matières auteur, assainissement, clamps, IDs/slots, transforms et assets vérifiés.');

// v4 splits the grid from the box; older documents preserve their combined appearance.
for (const version of [1, 2, 3]) {
  for (const bounds of [true, false]) {
    const migrated = sanitizeVolumeSceneDocument({ ...document, schemaVersion: version,
      controls: { ...document.controls, showDomainBounds: bounds, showFloorGrid: !bounds } }, defaults);
    assert.equal(migrated.controls.showFloorGrid, bounds);
    assert.equal(migrated.controls.showDomainBounds, bounds);
  }
}
for (const grid of [true, false]) {
  const current = sanitizeVolumeSceneDocument({ ...document, schemaVersion: 4,
    controls: { ...document.controls, showDomainBounds: !grid, showFloorGrid: grid } }, defaults);
  assert.equal(current.controls.showFloorGrid, grid);
  assert.equal(current.controls.showDomainBounds, !grid);
}

const finiteSource = { method: 'finite-floor-film-source-v1', centerXZ: [0, 0], radiiXZ: [1.35, 1.35],
  fuelAmount: 1, ignitionOffset: [-.7, 0], ignitionRadius: .24 };
const finiteScene = structuredClone(document);
finiteScene.emitters[0].settings.floorFilmSource = finiteSource;
const finiteSanitized = sanitizeVolumeSceneDocument(finiteScene, defaults);
assert.deepEqual(finiteSanitized.emitters[0].settings.floorFilmSource, finiteSource);
assert.notEqual(finiteSanitized.emitters[0].settings.floorFilmSource.centerXZ, finiteSource.centerXZ);
for (const schemaVersion of [1, 2, 3, 4]) {
  const old = structuredClone(finiteScene); old.schemaVersion = schemaVersion;
  old.emitters[0].settings.floorFilmSource = { method: 'reserved-future-key' };
  const migrated = sanitizeVolumeSceneDocument(old, defaults);
  assert.equal(migrated.schemaVersion, 11);
  assert.equal(migrated.emitters[0].settings.floorFilmSource, undefined, 'older schemas retain their surface source');
}
for (const patch of [{ method: 'future-v2' }, { fuelAmount: Infinity }, { radiiXZ: [0, 1] },
  { ignitionOffset: [.9, .9] }, { centerXZ: [0, 1, 2] }]) {
  const invalid = structuredClone(finiteScene);
  invalid.emitters[0].settings.floorFilmSource = { ...finiteSource, ...patch };
  assert.throws(() => sanitizeVolumeSceneDocument(invalid, defaults), /film|source/i);
}

const malformedGrid = sanitizeVolumeSceneDocument({ ...document, schemaVersion: 4,
  controls: { ...document.controls, showFloorGrid: 'false' } }, defaults);
assert.equal(malformedGrid.controls.showFloorGrid, false, 'invalid booleans use the new-scene default');

// v9 emission reconstruction is explicit; opening v1-v8 never changes the look.
for (let version = 1; version <= 8; version++) {
  const migrated = sanitizeVolumeSceneDocument({ ...raw, schemaVersion: version,
    controls: { ...raw.controls, emissionReconstruction: true } }, { ...defaults, emissionReconstruction: true });
  assert.equal(migrated.schemaVersion, 11);
  assert.equal(migrated.controls.emissionReconstruction, false, `v${version} preserves historical emission`);
}
for (const value of [undefined, false, 'true', 1, null]) {
  const clean = sanitizeVolumeSceneDocument({ ...raw, schemaVersion: 9,
    controls: { ...raw.controls, emissionReconstruction: value } }, defaults);
  assert.equal(clean.controls.emissionReconstruction, false);
}
const reconstructed = sanitizeVolumeSceneDocument({ ...raw, schemaVersion: 9,
  controls: { ...raw.controls, emissionReconstruction: true } }, defaults);
assert.equal(parseVolumeSceneDocument(JSON.stringify(reconstructed), defaults).controls.emissionReconstruction, true);

// Additive visual controls in schema 9. Never inherit an active look while
// importing a historical or malformed document.
for (const input of [{}, { emissionGamma: '2.4', flameBlueStrength: true, sootStrength: null }]) {
  const clean = parseVolumeSceneDocument(JSON.stringify({ ...document, controls: input }),
    { ...defaults, emissionGamma: 4, flameBlueStrength: 1, sootStrength: 1 });
  assert.equal(clean.controls.emissionGamma, 1);
  assert.equal(clean.controls.flameBlueStrength, 0);
  assert.equal(clean.controls.sootStrength, 0);
}
const coloured = parseVolumeSceneDocument(JSON.stringify({ ...document, controls: { ...document.controls,
  emissionGamma: 2.4, flameBlueStrength: .3, sootStrength: .5 } }), defaults);
assert.equal(coloured.controls.emissionGamma, 2.4);
assert.equal(coloured.controls.flameBlueStrength, .3);
assert.equal(coloured.controls.sootStrength, .5);
console.log('[scene-document] v1-v8 rollback, v9 opt-in and invalid boolean verified');

for (const flickerAmount of [undefined, true, '1', null]) {
  const restored = parseVolumeSceneDocument(JSON.stringify({ ...document, controls: { ...document.controls, flickerAmount } }),
    { ...defaults, flickerAmount: 1 });
  assert.equal(restored.controls.flickerAmount, 0);
}
const flickerScene = parseVolumeSceneDocument(JSON.stringify({ ...document, controls: { ...document.controls, flickerAmount: .75 } }), defaults);
assert.equal(flickerScene.controls.flickerAmount, .75);

for (const toneMapper of [undefined, true, 'unknown', 6]) {
  const restored = parseVolumeSceneDocument(JSON.stringify({ ...document, controls: { ...document.controls, toneMapper } }),
    { ...defaults, toneMapper: 'agx' });
  assert.equal(restored.controls.toneMapper, 'aces');
}
assert.equal(parseVolumeSceneDocument(JSON.stringify({ ...document, controls: { ...document.controls, toneMapper: 'agx' } }), defaults).controls.toneMapper, 'agx');

for (const flameDetail of [undefined, null, true, '1']) {
  const restored = parseVolumeSceneDocument(JSON.stringify({ ...document, controls: { ...document.controls, flameDetail } }),
    { ...defaults, flameDetail: .8 });
  assert.equal(restored.controls.flameDetail, 0);
}
assert.equal(parseVolumeSceneDocument(JSON.stringify({ ...document, controls: { ...document.controls, flameDetail: .35 } }), defaults).controls.flameDetail, .35);

for (const embers of [undefined, null, true, '1']) {
  const restored = parseVolumeSceneDocument(JSON.stringify({ ...document, controls: { ...document.controls, embers } }),
    { ...defaults, embers: .6 });
  assert.equal(restored.controls.embers, 0);
}
for (const studioScale of [undefined, null, true, '2']) {
  const restored = parseVolumeSceneDocument(JSON.stringify({ ...document, controls: { ...document.controls, studioScale } }),
    { ...defaults, studioScale: 4 });
  assert.equal(restored.controls.studioScale, 1);
}
assert.equal(parseVolumeSceneDocument(JSON.stringify({ ...document, controls: { ...document.controls, studioScale: 2 } }), defaults).controls.studioScale, 2);
for (const isolateVolumeBackground of [undefined, null, 1, 'true']) {
  const restored = parseVolumeSceneDocument(JSON.stringify({ ...document, controls: { ...document.controls, isolateVolumeBackground } }),
    { ...defaults, isolateVolumeBackground: true });
  assert.equal(restored.controls.isolateVolumeBackground, false);
}
assert.equal(parseVolumeSceneDocument(JSON.stringify({ ...document, controls: { ...document.controls, isolateVolumeBackground: true } }), defaults).controls.isolateVolumeBackground, true);
assert.equal(parseVolumeSceneDocument(JSON.stringify({ ...document, controls: { ...document.controls, embers: .6 } }), defaults).controls.embers, .6);
