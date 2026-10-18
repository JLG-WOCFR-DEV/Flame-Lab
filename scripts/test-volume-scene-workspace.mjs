#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { readAppShellSourcesAsync } from './app-shell-sources.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [app, workspace] = await Promise.all([
  readAppShellSourcesAsync((path) => readFile(resolve(root, path), 'utf8')),
  readFile(resolve(root, 'src/hooks/useVolumeSceneWorkspace.ts'), 'utf8'),
]);

const vite = await createServer({
  root,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true },
});
const [controlConfig, sceneDocument, workspaceModel, quality, sceneLibrary, sourceRecipes] = await Promise.all([
  vite.ssrLoadModule('/src/components/volumeControlConfig.ts'),
  vite.ssrLoadModule('/src/scene/sceneDocument.ts'),
  vite.ssrLoadModule('/src/hooks/volumeSceneWorkspaceModel.ts'),
  vite.ssrLoadModule('/src/volume/quality.ts'),
  vite.ssrLoadModule('/src/workbench/sceneLibrary.ts'),
  vite.ssrLoadModule('/src/workbench/sourceRecipes.ts'),
]);
await vite.close();
const { DEFAULT_VOLUME_CONTROLS } = controlConfig;
const { createVolumeSceneDocument } = sceneDocument;
const {
  controlsForVolumeQuality,
  createDefaultVolumeSceneControls,
  createVolumeHistoryRestoreDocument,
  createVolumeSceneExportFileName,
  migrationIncludesVolumeFields,
  patchVolumeSnapshotForTarget,
  withoutVolumeFieldSnapshot,
} = workspaceModel;
const { VOLUME_QUALITY_PROFILES } = quality;

// Evaluate the actual hook's constructor call, not a duplicate of its wiring.
// Opening a complete scene after a smoke/candle card must not change its recipe.
const guidedCalls = [...workspace.matchAll(/const snapshot = (createSceneLibrarySnapshot\([\s\S]*?\));/g)];
assert.equal(guidedCalls.length, 1, 'One guided scene construction path');
const guidedCall = guidedCalls[0][1];
const constructFromHook = new Function('preparedEntry', 'live', 'controlsForVolumeQuality',
  'DEFAULT_VOLUME_CONTROLS', 'assetId', 'file', 'FLAME_LAB_VERSION',
  'createSceneLibrarySnapshot', `return ${guidedCall};`);
for (const entry of sceneLibrary.SCENE_LIBRARY) for (const tier of ['low', 'safe', 'balanced']) {
  const build = controls => constructFromHook(entry, { controls, quality: tier }, controlsForVolumeQuality,
    DEFAULT_VOLUME_CONTROLS, 'test-asset', new File(['{}'], `${entry.id}.gltf`), 'test',
    sceneLibrary.createSceneLibrarySnapshot).document;
  const clean = build(DEFAULT_VOLUME_CONTROLS);
  const afterOtherRecipe = build({ ...DEFAULT_VOLUME_CONTROLS, velocityDamping: .45, smokeWeight: 0,
    turbulenceFrequency: 1.5, miniatureDomain: true, domainHeight: 3,
    volumeEmissionGain: 32, studioAmbient: .05, surfaceNormalOffset: .9,
    raySteps: 17, renderScale: .2, pressureIterations: 15 });
  assert.deepEqual(afterOtherRecipe.controls, clean.controls,
    `${entry.id}/${tier}: a complete recipe must not inherit the preceding card`);
  assert.deepEqual(afterOtherRecipe.emitters, clean.emitters);
  assert.equal(clean.controls.raySteps, VOLUME_QUALITY_PROFILES[tier].defaultRaySteps);
  assert.equal(clean.controls.renderScale, VOLUME_QUALITY_PROFILES[tier].defaultRenderScale);
}
const sourceCalls = [...workspace.matchAll(/const snapshot = (createSourceRecipeSnapshot\([\s\S]*?\));/g)];
assert.equal(sourceCalls.length, 1, 'One directional source recipe construction path');
const constructSourceFromHook = new Function('id', 'live', 'controlsForVolumeQuality',
  'DEFAULT_VOLUME_CONTROLS', 'FLAME_LAB_VERSION', 'createSourceRecipeSnapshot', `return ${sourceCalls[0][1]};`);
for (const entry of sourceRecipes.SOURCE_RECIPES) for (const tier of ['low', 'safe', 'balanced']) {
  const build = controls => constructSourceFromHook(entry.id, { controls, quality: tier }, controlsForVolumeQuality,
    DEFAULT_VOLUME_CONTROLS, 'test', sourceRecipes.createSourceRecipeSnapshot).document;
  const clean = build(DEFAULT_VOLUME_CONTROLS);
  const afterOtherRecipe = build({ ...DEFAULT_VOLUME_CONTROLS, velocityDamping: .45,
    turbulenceFrequency: 1.5, miniatureDomain: true, volumeEmissionGain: 32, studioAmbient: .05,
    emissionGamma: 2.6, flameBlueStrength: 1, flameDetail: .25,
    raySteps: 17, renderScale: .2, pressureIterations: 15 });
  assert.deepEqual(afterOtherRecipe.controls, clean.controls, `${entry.id}/${tier}: prior card must not change the source recipe`);
  assert.deepEqual(afterOtherRecipe.emitters, clean.emitters);
  assert.equal(clean.controls.raySteps, VOLUME_QUALITY_PROFILES[tier].defaultRaySteps);
  assert.equal(clean.controls.renderScale, VOLUME_QUALITY_PROFILES[tier].defaultRenderScale);
  assert.equal(clean.controls.temporalDenoise, VOLUME_QUALITY_PROFILES[tier].defaultTemporalDenoise);
}

function occurrences(source, token) {
  return source.split(token).length - 1;
}

// Regression guard for the interrupted extraction: App owns only the hook
// wiring, while the workspace owns the scene transaction implementation.
assert.equal(occurrences(app, 'useVolumeSceneWorkspace({'), 1);
assert.equal(occurrences(workspace, 'const issueEmitterCommand = useCallback('), 1);
for (const retiredAppImplementationToken of [
  'setVolumeEmitterCommand(',
  'cachedVolumeSceneRef',
  'pendingRestoreOperationRef',
  'const beginSceneOperation',
  'setVolumeResetToken(',
]) {
  assert.equal(
    app.includes(retiredAppImplementationToken),
    false,
    `App ne doit plus réimplémenter le workspace: ${retiredAppImplementationToken}`,
  );
}

for (const wiringToken of [
  'volumeWorkspace.state',
  'volumeWorkspace.actions',
  'volumeWorkspace.history',
  'sceneOperations: volumeWorkspace.sceneOperations',
  'changeQualityRef.current = options.changeVolumeQuality',
  'workspaceScene.resetRuntime();',
  'workspace: volumeWorkspace',
  'apiVersion: 10',
]) {
  assert.ok(app.includes(wiringToken), `Wiring App manquant: ${wiringToken}`);
}

for (const contractToken of [
  'operations.require(kind)',
  'operations.coordinator.isActive(current.token)',
  'operations.finish(current.token)',
  'persistVolumeSnapshotAssets(snapshot)',
  'sceneAssetStore.saveAutosave(snapshot.document)',
  'recordLogicalHistory(\'Importer une scène portable\'',
  'recordLogicalHistory(\'Restaurer la sauvegarde navigateur\'',
  'pendingRestoreOperationRef.current = operationId',
  'handleInitialSceneRestored',
  "const loadScenePersistence = () => import('../scene/scenePersistence')",
]) {
  assert.ok(workspace.includes(contractToken), `Contrat workspace manquant: ${contractToken}`);
}

const sourceControls = { ...DEFAULT_VOLUME_CONTROLS };
const highControls = controlsForVolumeQuality(sourceControls, 'high');
const highProfile = VOLUME_QUALITY_PROFILES.high;
assert.notEqual(highControls, sourceControls);
assert.equal(highControls.pressureIterations, highProfile.defaultPressureIterations);
assert.equal(highControls.raySteps, highProfile.defaultRaySteps);
assert.equal(highControls.renderScale, highProfile.defaultRenderScale);
assert.equal(highControls.sharpen, highProfile.defaultSharpen);
assert.equal(sourceControls.sharpen, false);
assert.equal(sourceControls.toneLut, 0.5);
assert.equal(
  controlsForVolumeQuality(sourceControls, 'low').raySteps,
  VOLUME_QUALITY_PROFILES.low.defaultRaySteps,
);
assert.equal(VOLUME_QUALITY_PROFILES.low.studioFloorFilm, false);
assert.equal(VOLUME_QUALITY_PROFILES.low.maxSimulationSubsteps, 1);
assert.equal(
  controlsForVolumeQuality(sourceControls, 'safe').sharpen,
  VOLUME_QUALITY_PROFILES.safe.defaultSharpen,
);
assert.equal(sourceControls.raySteps, DEFAULT_VOLUME_CONTROLS.raySteps);

assert.equal(migrationIncludesVolumeFields('reset'), false);
assert.equal(migrationIncludesVolumeFields('stretch'), true);
assert.equal(migrationIncludesVolumeFields('conservative'), true);

const document = createVolumeSceneDocument({
  appVersion: 'test',
  controls: sourceControls,
  quality: 'balanced',
  requestedRealism: 'surface-causal-v1',
  fieldMigrationMode: 'reset',
  emitterScene: {
    emitters: [],
    selectedEmitterId: null,
    maxEmitters: 8,
    sampleCapacity: 0,
    allocatedSamples: 0,
    requestedSamples: 0,
    activeEmitterCount: 0,
    timelineTime: 0,
    timelineClearTriggered: false,
    combinedBoundsSize: [0, 0, 0],
    combinedBoundsCenter: [0, 0, 0],
    warnings: [],
  },
});
assert.equal(document.schemaVersion, 11);
assert.equal(document.realism.requested, 'surface-causal-v1');
const asset = { id: 'asset-test', files: [] };
const fieldlessSnapshot = { document, assets: [asset] };
const fieldlessPatched = patchVolumeSnapshotForTarget(
  fieldlessSnapshot,
  'high',
  highControls,
  'conservative',
);
assert.equal(fieldlessPatched.document.fieldMigrationMode, 'reset');
assert.equal(fieldlessPatched.assets, fieldlessSnapshot.assets);
assert.equal(fieldlessSnapshot.document.quality, 'balanced');

const fields = { density: new ArrayBuffer(0) };
const fieldSnapshot = { ...fieldlessSnapshot, fields };
const fieldPatched = patchVolumeSnapshotForTarget(
  fieldSnapshot,
  'high',
  highControls,
  'conservative',
);
assert.equal(fieldPatched.document.fieldMigrationMode, 'conservative');
assert.equal(fieldPatched.fields, fields);

const historyTarget = createVolumeHistoryRestoreDocument(
  fieldPatched.document,
  new Date('2026-08-11T00:00:00.000Z'),
);
assert.equal(historyTarget.fieldMigrationMode, 'reset');
assert.equal(historyTarget.savedAt, '2026-08-11T00:00:00.000Z');
assert.equal(fieldPatched.document.fieldMigrationMode, 'conservative');

const fieldless = withoutVolumeFieldSnapshot(fieldPatched);
assert.equal('fields' in fieldless, false);
assert.equal(fieldless.document, fieldPatched.document);
assert.equal(fieldless.assets, fieldPatched.assets);

const stain = {
  method: 'visual-floor-stain-v1',
  resolution: 32,
  water: new Float32Array(32 * 32),
  fuel: new Float32Array(32 * 32),
  heat: new Float32Array(32 * 32),
};
const withStain = withoutVolumeFieldSnapshot({ ...fieldPatched, visualFloorStain: stain });
assert.equal('fields' in withStain, false);
assert.equal(withStain.visualFloorStain, stain);
assert.equal(
  createVolumeSceneExportFileName(true, new Date('2026-08-11T12:34:56.789Z')),
  'flame-lab-scene-2026-08-11T12-34-56-789Z-avec-champs.flame-scene',
);

const defaultSceneControls = createDefaultVolumeSceneControls('safe');
assert.equal(defaultSceneControls.emissionEnabled, true);
assert.equal(defaultSceneControls.paused, false);
assert.equal(defaultSceneControls.collisionsEnabled, false);
assert.equal(defaultSceneControls.smokeDensity, 14);
assert.equal(defaultSceneControls.temperature, 10);
assert.equal(defaultSceneControls.surfaceEmissionRate, 1.35);
for(const tier of ['low','safe','balanced']){
  const c=createDefaultVolumeSceneControls(tier),p=VOLUME_QUALITY_PROFILES[tier];
  assert.equal(c.raySteps,p.defaultRaySteps);assert.equal(c.renderScale,p.defaultRenderScale);
  assert.equal(c.temporalDenoise,p.defaultTemporalDenoise);assert.equal(c.bloom,tier!=='low');
  assert.equal(c.miniatureDomain,false);assert.deepEqual(c.flowForces,[]);
  for(const key of ['domainWidth','domainHeight','domainDepth','velocityDamping','turbulenceFrequency','studioAmbient'])assert.equal(c[key],DEFAULT_VOLUME_CONTROLS[key],key);
  assert.equal(c.volumeEmissionGain,4);assert.equal(c.toneMapper,'agx');assert.equal(c.emissionGamma,2.4);assert.equal(c.isolateVolumeBackground,true);assert.equal(c.showEmitterMeshes,false);
  if(tier==='safe'){const selected=controlsForVolumeQuality(DEFAULT_VOLUME_CONTROLS,tier);assert.equal(selected.bloom,true);assert.equal(selected.bloomStrength,.05);assert.equal(selected.bloomThreshold,.6);}
}
assert.equal(sourceControls.emissionEnabled, DEFAULT_VOLUME_CONTROLS.emissionEnabled);

console.log(
  '[volume-scene-workspace:behavior] extraction unique, API v10, garde atomique et migrations de snapshot vérifiées.',
);
