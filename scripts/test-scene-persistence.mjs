#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  VOLUME_SCENE_BUNDLE_EXTENSION,
  VOLUME_SCENE_BUNDLE_LEGACY_VERSION,
  VOLUME_SCENE_BUNDLE_VERSION,
  clearVolumeSceneAutosave,
  decodeVolumeSceneBundle,
  encodeVolumeSceneBundle,
  hasVolumeSceneAutosave,
  loadVolumeSceneAutosave,
  saveVolumeSceneAutosave,
} from '../src/scene/scenePersistence.ts';
import { sanitizeVolumeSceneDocument } from '../src/scene/sceneDocument.ts';
import { sceneAssetStore } from '../src/scene/SceneAssetStore.ts';
import { prepareSceneImport } from '../src/scene/sceneImport.ts';
import {
  packVolumeFieldTexture,
  resampleVolumeFieldTextureNearest,
  unpackVolumeFieldTexture,
} from '../src/volume/fieldMigration.ts';

const controls = {
  emissionEnabled: true,
  paused: false,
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
  raySteps: 256,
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

function emitterSettings() {
  return {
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
}

function fileWithPath(parts, name, relativePath, type = '') {
  const file = new File(parts, name, { type, lastModified: 1_700_000_000_000 });
  Object.defineProperty(file, 'webkitRelativePath', { value: relativePath, configurable: true });
  return file;
}

function makeTinyField(seed) {
  const grid = [2, 2, 2];
  const packed = new Uint16Array(2 * 2 * 2 * 4);
  for (let index = 0; index < packed.length; index += 1) packed[index] = seed + index;
  return packVolumeFieldTexture(packed, grid);
}

async function rewriteBundleManifest(source, mutate, versionOverride = null) {
  const bytes = new Uint8Array(await source.arrayBuffer());
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const manifestLength = view.getUint32(12, true);
  const manifestStart = 16;
  const manifestEnd = manifestStart + manifestLength;
  const manifest = JSON.parse(new TextDecoder().decode(bytes.subarray(manifestStart, manifestEnd)));
  mutate(manifest);
  const encodedManifest = new TextEncoder().encode(JSON.stringify(manifest));
  const prefix = bytes.slice(0, 16);
  const prefixView = new DataView(prefix.buffer, prefix.byteOffset, prefix.byteLength);
  if (versionOverride !== null) prefixView.setUint32(8, versionOverride, true);
  prefixView.setUint32(12, encodedManifest.byteLength, true);
  return new Blob([prefix, encodedManifest, bytes.subarray(manifestEnd)], {
    type: source.type,
  });
}

const velocity = makeTinyField(100);
const dye = makeTinyField(1000);
const scene = {
  kind: 'flame-lab-volume-scene',
  schemaVersion: 3,
  appVersion: '0.5.0-alpha.4',
  savedAt: '2026-07-29T00:00:00.000Z',
  quality: 'safe',
  realism: {
    requested: 'surface-causal-v1',
    modelVersion: 'surface-causal-v1',
  },
  fieldMigrationMode: 'stretch',
  controls,
  simulationTime: 3.25,
  timelineClearTriggered: false,
  selectedEmitterId: 'emitter-002',
  emitters: [
    {
      id: 'emitter-001',
      slot: 0,
      source: 'teapot',
      assetId: null,
      name: 'Théière',
      selectedPrimitiveIds: ['0-Mesh/group-0/material-0'],
      material: {
        presetId: 'wood-v1',
        overrides: { ignitionThreshold: 0.52 },
        initialFuelLoad: 0.9,
        initialMoisture: 0.14,
      },
      settings: emitterSettings(),
      lifecycle: 'burning',
      envelope: 1,
      transform: { position: [0, 0.4, 0], quaternion: [0, 0, 0, 1], scale: [1, 1, 1] },
      timelineIgniteTriggered: true,
      timelineExtinguishTriggered: false,
    },
    {
      id: 'emitter-002',
      slot: 1,
      source: 'imported',
      assetId: 'asset-regression',
      name: 'Fixture importée',
      selectedPrimitiveIds: ['0-root/0-panel/group-0/material-0'],
      material: {
        presetId: 'fabric-v1',
        overrides: {},
        initialFuelLoad: 0.76,
        initialMoisture: 0.08,
      },
      settings: emitterSettings(),
      lifecycle: 'igniting',
      envelope: 0.4,
      transform: { position: [2, 0.4, -1], quaternion: [0, 0.2, 0, 0.979795897], scale: [1.2, 1.2, 1.2] },
      timelineIgniteTriggered: true,
      timelineExtinguishTriggered: false,
    },
  ],
};
const assetFiles = [
  fileWithPath(['{"asset":{"version":"2.0"}}'], 'scene.gltf', 'fixture/scene.gltf', 'model/gltf+json'),
  fileWithPath([new Uint8Array([1, 2, 3, 4, 5])], 'mesh.bin', 'fixture/buffers/mesh.bin', 'application/octet-stream'),
];
const snapshot = {
  document: scene,
  assets: [{ id: 'asset-regression', files: assetFiles }],
  fields: {
    format: 'rgba16float',
    sourceGrid: [2, 2, 2],
    domainWorldSize: [12, 12, 24],
    capturedAtSimulationTime: 3.25,
    velocity,
    dye,
  },
};

const localStorageValues = new Map();
globalThis.localStorage = {
  get length() { return localStorageValues.size; },
  clear() { localStorageValues.clear(); },
  getItem(key) { return localStorageValues.has(String(key)) ? localStorageValues.get(String(key)) : null; },
  key(index) { return [...localStorageValues.keys()][index] ?? null; },
  removeItem(key) { localStorageValues.delete(String(key)); },
  setItem(key, value) { localStorageValues.set(String(key), String(value)); },
};

assert.equal(hasVolumeSceneAutosave(), false);
assert.equal(saveVolumeSceneAutosave(scene), true);
assert.equal(hasVolumeSceneAutosave(), true);
const autosave = loadVolumeSceneAutosave(controls);
assert.equal(autosave?.selectedEmitterId, 'emitter-002');
assert.equal(autosave?.emitters.length, 2);
assert.equal(autosave?.realism.requested, 'surface-causal-v1');
assert.equal(autosave?.emitters[0].material.presetId, 'wood-v1');
assert.equal(clearVolumeSceneAutosave(), true);
assert.equal(hasVolumeSceneAutosave(), false);

localStorage.setItem('flame-lab:volume-scene:v1', JSON.stringify({
  ...scene,
  schemaVersion: 1,
  realism: undefined,
  emitters: scene.emitters.map(({ material: _material, ...emitter }) => emitter),
}));
assert.equal(hasVolumeSceneAutosave(), true, 'legacy autosave remains discoverable');
const migratedAutosave = loadVolumeSceneAutosave(controls);
assert.equal(migratedAutosave?.schemaVersion, 10);
assert.equal(migratedAutosave?.realism.requested, 'visual-vfx-v1');
assert.equal(migratedAutosave?.emitters[0].material.presetId, 'non-combustible-v1');
assert.equal(clearVolumeSceneAutosave(), true);
assert.equal(hasVolumeSceneAutosave(), false, 'clear removes current and legacy autosaves');

localStorage.setItem('flame-lab:volume-scene:v2', JSON.stringify({
  ...scene,
  schemaVersion: 2,
  emitters: scene.emitters.map(({ material: _material, ...emitter }) => emitter),
}));
const migratedV2Autosave = loadVolumeSceneAutosave(controls);
assert.equal(migratedV2Autosave?.schemaVersion, 10);
assert.equal(migratedV2Autosave?.realism.requested, 'surface-causal-v1');
assert.equal(migratedV2Autosave?.emitters[0].material.presetId, 'non-combustible-v1');
assert.equal(clearVolumeSceneAutosave(), true);

localStorage.setItem('flame-lab:volume-scene:v1', JSON.stringify({
  ...scene,
  schemaVersion: 1,
  realism: undefined,
  emitters: scene.emitters.map((emitter) => ({
    ...emitter,
    material: { presetId: 'wood-v1', initialFuelLoad: 1, initialMoisture: 0 },
  })),
}));
const futureKeyV1Autosave = loadVolumeSceneAutosave(controls);
assert.equal(futureKeyV1Autosave?.schemaVersion, 10);
assert.equal(futureKeyV1Autosave?.emitters[0].material.presetId, 'non-combustible-v1');
assert.equal(futureKeyV1Autosave?.emitters[0].material.initialFuelLoad, 0);
assert.equal(clearVolumeSceneAutosave(), true);

localStorage.setItem('flame-lab:volume-scene:v2', JSON.stringify({
  ...scene,
  schemaVersion: 2,
  emitters: scene.emitters.map((emitter) => ({
    ...emitter,
    material: { presetId: 'wood-v1', initialFuelLoad: 1, initialMoisture: 0 },
  })),
}));
const futureKeyV2Autosave = loadVolumeSceneAutosave(controls);
assert.equal(futureKeyV2Autosave?.emitters[0].material.presetId, 'non-combustible-v1');
assert.equal(clearVolumeSceneAutosave(), true);

// Autosave v3 migrates the combined helper flag while preserving its material.
localStorage.setItem('flame-lab:volume-scene:v3', JSON.stringify({ ...scene, schemaVersion: 3,
  controls: { ...controls, showDomainBounds: true, showFloorGrid: false } }));
const migratedV3 = loadVolumeSceneAutosave(controls);
assert.equal(migratedV3.schemaVersion, 10);
assert.equal(migratedV3.controls.showFloorGrid, true);
assert.equal(migratedV3.emitters[0].material.presetId, scene.emitters[0].material.presetId);
const setAutosaveItem = localStorage.setItem;
localStorage.setItem = () => { throw new Error('Quota exceeded'); };
assert.equal(saveVolumeSceneAutosave(migratedV3), false);
assert.ok(localStorage.getItem('flame-lab:volume-scene:v3'), 'Failed replacement retains legacy autosave');
localStorage.setItem = setAutosaveItem;
assert.equal(saveVolumeSceneAutosave(migratedV3), true);
assert.equal(localStorage.getItem('flame-lab:volume-scene:v3'), null, 'Successful replacement retires legacy autosave');
assert.equal(loadVolumeSceneAutosave(controls).schemaVersion, 10);
clearVolumeSceneAutosave();

localStorage.setItem('flame-lab:volume-scene:v5', JSON.stringify({ ...scene, schemaVersion: 5,
  emitters: scene.emitters.map(emitter => ({ ...emitter, settings: { ...emitter.settings,
    woodVfxSource: { method: 'reserved-future-key' } } })) }));
const migratedV5 = loadVolumeSceneAutosave(controls);
assert.equal(migratedV5.schemaVersion, 10);
assert.equal(migratedV5.emitters[0].settings.woodVfxSource, undefined);
localStorage.setItem = () => { throw new Error('Quota exceeded'); };
assert.equal(saveVolumeSceneAutosave(migratedV5), false);
assert.ok(localStorage.getItem('flame-lab:volume-scene:v5'));
localStorage.setItem = setAutosaveItem;
assert.equal(saveVolumeSceneAutosave(migratedV5), true);
assert.equal(localStorage.getItem('flame-lab:volume-scene:v5'), null);
assert.ok(localStorage.getItem('flame-lab:volume-scene:v10'));
clearVolumeSceneAutosave();

const blob = await encodeVolumeSceneBundle(snapshot, { includeFields: true });
assert.equal(blob.type, 'application/vnd.flame-lab.scene');
assert.ok(blob.size > assetFiles.reduce((sum, file) => sum + file.size, 0));
assert.equal(VOLUME_SCENE_BUNDLE_EXTENSION, '.flame-scene');
assert.equal(VOLUME_SCENE_BUNDLE_VERSION, 2);
assert.equal(VOLUME_SCENE_BUNDLE_LEGACY_VERSION, 1);

const encodedBytes = new Uint8Array(await blob.arrayBuffer());
const encodedView = new DataView(encodedBytes.buffer, encodedBytes.byteOffset, encodedBytes.byteLength);
assert.equal(encodedView.getUint32(8, true), VOLUME_SCENE_BUNDLE_VERSION);
const encodedManifestLength = encodedView.getUint32(12, true);
const encodedPayloadStart = 16 + encodedManifestLength;
const encodedManifest = JSON.parse(
  new TextDecoder().decode(encodedBytes.subarray(16, encodedPayloadStart)),
);
assert.equal(encodedManifest.schemaVersion, 2);
for (const asset of encodedManifest.assets) {
  for (const file of asset.files) assert.match(file.sha256, /^[0-9a-f]{64}$/);
}
assert.match(encodedManifest.fields.velocity.sha256, /^[0-9a-f]{64}$/);
assert.match(encodedManifest.fields.dye.sha256, /^[0-9a-f]{64}$/);

const v4Blob = await encodeVolumeSceneBundle({ ...snapshot, document: { ...scene, schemaVersion: 4,
  controls: { ...controls, showFloorGrid: true, showDomainBounds: false } } }, { includeFields: true });
const v4RoundTrip = await decodeVolumeSceneBundle(v4Blob, controls);
assert.equal(v4RoundTrip.document.schemaVersion, 10);
assert.equal(v4RoundTrip.document.controls.showFloorGrid, true);
assert.equal(v4RoundTrip.document.controls.showDomainBounds, false);
const corruptV4 = await rewriteBundleManifest(v4Blob, (manifest) => { manifest.scene.schemaVersion = 999; });
await assert.rejects(() => decodeVolumeSceneBundle(corruptV4, controls), /Version de scène/);
const decoded = await decodeVolumeSceneBundle(blob, controls);
const finiteSource = { method: 'finite-floor-film-source-v1', centerXZ: [0, 0], radiiXZ: [1.35, 1.35],
  fuelAmount: 1, ignitionOffset: [-.7, 0], ignitionRadius: .24 };
const finiteDocument = { ...decoded.document,
  emitters: decoded.document.emitters.map((emitter, i) => ({ ...emitter,
    settings: { ...emitter.settings, ...(i === 1 ? { floorFilmSource: finiteSource } : {}) } })) };
const finiteBlob = await encodeVolumeSceneBundle({ ...decoded, document: finiteDocument });
const finiteDecoded = await decodeVolumeSceneBundle(finiteBlob, controls);
assert.deepEqual(finiteDecoded.document.emitters[1].settings.floorFilmSource, finiteSource);
const corruptSourceAssetId = 'asset-corrupt-floor-source';
const corruptSourceBlob = await rewriteBundleManifest(finiteBlob, (manifest) => {
  manifest.assets[0].id = corruptSourceAssetId;
  manifest.scene.emitters[1].assetId = corruptSourceAssetId;
  manifest.scene.emitters[1].settings.floorFilmSource.method = 'unsupported-floor-v2';
});
await assert.rejects(() => decodeVolumeSceneBundle(corruptSourceBlob, controls), /source.*film|film.*sol/i);
assert.equal(await sceneAssetStore.getFiles(corruptSourceAssetId), null,
  'a corrupted v5 source is rejected before assets enter the store');
for (const patch of [{ radiiXZ: [-1, 1] }, { fuelAmount: 12 }, { ignitionOffset: [1, 1] }]) {
  const corrupt = await rewriteBundleManifest(finiteBlob, (manifest) => {
    Object.assign(manifest.scene.emitters[1].settings.floorFilmSource, patch);
  });
  await assert.rejects(() => decodeVolumeSceneBundle(corrupt, controls), /film|source/i);
}
localStorage.setItem('flame-lab:volume-scene:v4', JSON.stringify({ ...scene, schemaVersion: 4,
  emitters: finiteDocument.emitters }));
assert.equal(loadVolumeSceneAutosave(controls).emitters[1].settings.floorFilmSource, undefined);
assert.equal(saveVolumeSceneAutosave(finiteDocument), true);
assert.equal(localStorage.getItem('flame-lab:volume-scene:v4'), null);
assert.deepEqual(loadVolumeSceneAutosave(controls).emitters[1].settings.floorFilmSource, finiteSource);
clearVolumeSceneAutosave();
for (const choice of ['resume', 'reset']) {
  const prepared = prepareSceneImport(decoded, choice, 'stretch');
  const roundTrip = await decodeVolumeSceneBundle(
    await encodeVolumeSceneBundle(prepared, { includeFields: true }), controls,
  );
  assert.equal(roundTrip.document.schemaVersion, 10);
  assert.equal(roundTrip.document.controls.paused, true);
  assert.equal(roundTrip.document.fieldMigrationMode, choice === 'resume' ? 'stretch' : 'reset');
  assert.equal(roundTrip.document.simulationTime, prepared.document.simulationTime);
  assert.deepEqual(roundTrip.fields.velocity.data, decoded.fields.velocity.data);
  assert.deepEqual(roundTrip.fields.dye.data, decoded.fields.dye.data);
}
assert.equal(decoded.document.controls.raySteps, 256);
assert.equal(decoded.document.emitters.length, 2);
assert.equal(decoded.document.selectedEmitterId, 'emitter-002');
assert.deepEqual(decoded.document.emitters[0].material, scene.emitters[0].material);
assert.equal(decoded.assets.length, 1);
assert.equal(decoded.assets[0].files.length, 2);
assert.equal(decoded.assets[0].files[1].webkitRelativePath, 'fixture/buffers/mesh.bin');
assert.deepEqual(decoded.fields.domainWorldSize, [12, 12, 24]);
assert.deepEqual(
  [...unpackVolumeFieldTexture(decoded.fields.velocity)],
  [...unpackVolumeFieldTexture(velocity)],
);
assert.deepEqual(
  [...unpackVolumeFieldTexture(decoded.fields.dye)],
  [...unpackVolumeFieldTexture(dye)],
);

const checksumCorrupted = encodedBytes.slice();
checksumCorrupted[encodedPayloadStart] ^= 0x01;
await assert.rejects(
  () => decodeVolumeSceneBundle(new Blob([checksumCorrupted]), controls),
  /Checksum SHA-256 invalide/i,
);

const fuelSnapshot = {
  ...snapshot,
  fields: { ...snapshot.fields, dyeLayout: 'density-temperature-age-visual-fuel-v1' },
};
const fuelBundle = await encodeVolumeSceneBundle(fuelSnapshot, { includeFields: true });
const fuelDecoded = await decodeVolumeSceneBundle(fuelBundle, controls);
assert.equal(fuelDecoded.fields.dyeLayout, fuelSnapshot.fields.dyeLayout);
assert.deepEqual([...unpackVolumeFieldTexture(fuelDecoded.fields.dye)], [...unpackVolumeFieldTexture(dye)]);
assert.equal(decoded.fields.dyeLayout, undefined, 'old bundles retain their legacy alpha semantics');
for (const invalidLayout of ['future-layout-v2', 42, null]) {
  const corruptLayout = await rewriteBundleManifest(fuelBundle, (manifest) => {
    manifest.fields.dyeLayout = invalidLayout;
  });
  await assert.rejects(() => decodeVolumeSceneBundle(corruptLayout, controls), /canaux dye/i);
}
const fuelBytes = new Uint8Array(await fuelBundle.arrayBuffer());
fuelBytes[fuelBytes.length - 1] ^= 1;
await assert.rejects(() => decodeVolumeSceneBundle(new Blob([fuelBytes]), controls), /Checksum SHA-256 invalide/i);

const invalidChecksumMetadata = await rewriteBundleManifest(blob, (manifest) => {
  manifest.assets[0].files[0].sha256 = 'abc';
});
await assert.rejects(
  () => decodeVolumeSceneBundle(invalidChecksumMetadata, controls),
  /sha256.*invalide|checksum.*invalide/i,
);

const malformedMaterialMetadata = await rewriteBundleManifest(blob, (manifest) => {
  manifest.scene.emitters[0].material = {
    presetId: 'wood-v1',
    overrides: Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`unknown-${index}`, index])),
    initialFuelLoad: -8,
    initialMoisture: 'wet',
  };
});
const sanitizedMaterialBundle = await decodeVolumeSceneBundle(malformedMaterialMetadata, controls);
assert.deepEqual(sanitizedMaterialBundle.document.emitters[0].material, {
  presetId: 'wood-v1',
  overrides: {},
  initialFuelLoad: 0,
  initialMoisture: 0.12,
});

const historicalMaterialMetadata = await rewriteBundleManifest(blob, (manifest) => {
  manifest.scene.schemaVersion = 1;
  manifest.scene.emitters[0].material = {
    presetId: 'wood-v1',
    initialFuelLoad: 1,
    initialMoisture: 0,
  };
});
const historicalMaterialBundle = await decodeVolumeSceneBundle(historicalMaterialMetadata, controls);
assert.deepEqual(historicalMaterialBundle.document.emitters[0].material, {
  presetId: 'non-combustible-v1',
  overrides: {},
  initialFuelLoad: 0,
  initialMoisture: 0,
}, 'bundle inner scene v1 must ignore a reserved material key');
assert.equal(historicalMaterialBundle.document.schemaVersion, 10);

const legacyBundle = await rewriteBundleManifest(blob, (manifest) => {
  manifest.schemaVersion = 1;
  for (const asset of manifest.assets) {
    for (const file of asset.files) delete file.sha256;
  }
  delete manifest.fields.velocity.sha256;
  delete manifest.fields.dye.sha256;
}, VOLUME_SCENE_BUNDLE_LEGACY_VERSION);
const decodedLegacy = await decodeVolumeSceneBundle(legacyBundle, controls);
assert.equal(decodedLegacy.document.emitters.length, 2);
assert.equal(decodedLegacy.assets[0].files.length, 2);
assert.ok(decodedLegacy.fields, 'legacy bundle v1 remains readable');
assert.equal(decodedLegacy.fields.domainWorldSize, undefined, 'v1 did not persist physical domain size');

const withoutFields = await encodeVolumeSceneBundle(snapshot, { includeFields: false });
const decodedWithoutFields = await decodeVolumeSceneBundle(withoutFields, controls);
assert.equal(decodedWithoutFields.fields, undefined);
assert.equal(decodedWithoutFields.assets[0].files[0].webkitRelativePath, 'fixture/scene.gltf');

await assert.rejects(
  () => encodeVolumeSceneBundle({ ...snapshot, assets: [] }, { includeFields: false }),
  /référencé par la scène mais absent/i,
);
await assert.rejects(
  () => encodeVolumeSceneBundle({
    ...snapshot,
    assets: [{ id: '../invalid', files: assetFiles }],
  }, { includeFields: false }),
  /invalide/i,
);
await assert.rejects(
  () => encodeVolumeSceneBundle({
    ...snapshot,
    assets: [{ id: 'asset-regression', files: [] }],
  }, { includeFields: false }),
  /aucun fichier/i,
);


await assert.rejects(
  () => encodeVolumeSceneBundle({ ...snapshot, fields: undefined }, { includeFields: true }),
  /aucun snapshot GPU/i,
);
await assert.rejects(
  () => encodeVolumeSceneBundle({
    ...snapshot,
    assets: [...snapshot.assets, { id: 'asset-regression', files: assetFiles }],
  }, { includeFields: false }),
  /dupliqué/i,
);

const corrupted = new Uint8Array(await blob.arrayBuffer());
corrupted[0] ^= 0xff;
await assert.rejects(
  () => decodeVolumeSceneBundle(new Blob([corrupted]), controls),
  /Signature du bundle/,
);

const unknownVersion = new Uint8Array(await blob.arrayBuffer());
new DataView(
  unknownVersion.buffer,
  unknownVersion.byteOffset,
  unknownVersion.byteLength,
).setUint32(8, 99, true);
await assert.rejects(
  () => decodeVolumeSceneBundle(new Blob([unknownVersion]), controls),
  /Version de bundle 99/i,
);

await assert.rejects(
  () => decodeVolumeSceneBundle(blob.slice(0, blob.size - 1), controls),
  /payload|tronqué|taille/i,
);

const overlappingChunks = await rewriteBundleManifest(blob, (manifest) => {
  manifest.assets[0].files[1].offset = manifest.assets[0].files[0].offset;
});
await assert.rejects(
  () => decodeVolumeSceneBundle(overlappingChunks, controls),
  /superposés/i,
);

const emptyAssetBundle = await rewriteBundleManifest(blob, (manifest) => {
  manifest.assets[0].files = [];
});
await assert.rejects(
  () => decodeVolumeSceneBundle(emptyAssetBundle, controls),
  /aucun fichier/i,
);

const stagedAssetId = 'asset-invalid-field-metadata';
const stagedScene = {
  ...scene,
  selectedEmitterId: 'emitter-staged',
  emitters: [{
    ...scene.emitters[1],
    id: 'emitter-staged',
    slot: 0,
    assetId: stagedAssetId,
  }],
};
const stagedSnapshot = {
  ...snapshot,
  document: stagedScene,
  assets: [{ id: stagedAssetId, files: assetFiles }],
};
const stagedBlob = await encodeVolumeSceneBundle(stagedSnapshot, { includeFields: true });
const invalidFieldMetadata = await rewriteBundleManifest(stagedBlob, (manifest) => {
  manifest.fields.velocity.bytesPerRow = 1;
});
await assert.rejects(
  () => decodeVolumeSceneBundle(invalidFieldMetadata, controls),
  /bytesPerRow/i,
);
assert.equal(
  await sceneAssetStore.getFiles(stagedAssetId),
  null,
  'corrupt field metadata must be rejected before the asset store is mutated',
);


const gappedChunks = await rewriteBundleManifest(blob, (manifest) => {
  manifest.assets[0].files[1].offset += 1;
});
await assert.rejects(
  () => decodeVolumeSceneBundle(gappedChunks, controls),
  /trous|contigus|payload/i,
);

const sanitizedMalformedScene = sanitizeVolumeSceneDocument({
  ...scene,
  selectedEmitterId: 'valid-teapot',
  emitters: [
    {
      ...scene.emitters[1],
      id: 'invalid-import',
      slot: 0,
      assetId: null,
    },
    {
      ...scene.emitters[0],
      id: 'valid-teapot',
      slot: 0,
    },
  ],
}, controls);
assert.equal(sanitizedMalformedScene.emitters.length, 1);
assert.equal(sanitizedMalformedScene.emitters[0].id, 'valid-teapot');
assert.equal(sanitizedMalformedScene.emitters[0].slot, 0);

const sourcePacked = unpackVolumeFieldTexture(velocity);
for (const [label, targetGrid] of [
  ['Safe', [64, 64, 128]],
  ['Balanced', [80, 80, 160]],
  ['Reference', [100, 100, 200]],
]) {
  const migrated = resampleVolumeFieldTextureNearest(velocity, targetGrid);
  const packed = unpackVolumeFieldTexture(migrated);
  assert.equal(packed.length, targetGrid[0] * targetGrid[1] * targetGrid[2] * 4, `${label} length`);
  assert.deepEqual([...packed.slice(0, 4)], [...sourcePacked.slice(0, 4)], `${label} first voxel`);
  assert.deepEqual([...packed.slice(-4)], [...sourcePacked.slice(-4)], `${label} last voxel`);
}

console.log('[scene:behavior] Autosave local, bundle binaire, assets imbriqués, checksums SHA-256, compatibilité v1, validation transactionnelle, champs optionnels, corruption, overlaps/gaps et migrations vérifiés.');

// Nested scene evolution keeps binary bundle v2 and its corruption guard.
const emissionBundle = await rewriteBundleManifest(blob, manifest => {
  manifest.scene.schemaVersion = 9;
  manifest.scene.controls.emissionReconstruction = true;
});
assert.equal((await decodeVolumeSceneBundle(emissionBundle, controls)).document.controls.emissionReconstruction, true);
const legacyEmissionBundle = await rewriteBundleManifest(emissionBundle, manifest => { manifest.scene.schemaVersion = 8; });
assert.equal((await decodeVolumeSceneBundle(legacyEmissionBundle, controls)).document.controls.emissionReconstruction, false);
const futureEmissionBundle = await rewriteBundleManifest(emissionBundle, manifest => { manifest.scene.schemaVersion = 11; });
await assert.rejects(() => decodeVolumeSceneBundle(futureEmissionBundle, controls), /Version de scène 11/);
const invalidEmissionBundle = await rewriteBundleManifest(emissionBundle, manifest => { manifest.scene.controls.emissionReconstruction = 'true'; });
assert.equal((await decodeVolumeSceneBundle(invalidEmissionBundle, controls)).document.controls.emissionReconstruction, false);
console.log('[scene:behavior] v9 option roundtrip and corrupt future nested schema rejected');
