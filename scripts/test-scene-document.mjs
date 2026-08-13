#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  collectVolumeSceneAssetIds,
  parseVolumeSceneDocument,
  sanitizeVolumeSceneDocument,
} from '../src/scene/sceneDocument.ts';

const defaults = {
  emissionEnabled: true,
  paused: false,
  qualityPolicy: 'auto',
  adaptiveSimulationQuality: false,
  simulationQuality: 1,
  cameraFollowEmitter: false,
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
  async () => sanitizeVolumeSceneDocument({ ...raw, schemaVersion: 2 }, defaults),
  /Version de scène/,
);

console.log('[scene-document:behavior] assainissement, clamps, IDs/slots, transforms et assets importés vérifiés.');
