#!/usr/bin/env node
import { readAppShellSourcesAsync } from './app-shell-sources.mjs';
import { readVolumeEngineSourcesAsync } from './volume-engine-sources.mjs';
import { access, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];

async function source(path) {
  return readFile(join(rootDir, path), 'utf8');
}
function requireToken(content, token, label) {
  if (!content.includes(token)) failures.push(`${label} absent : ${token}`);
}
function forbidToken(content, token, label) {
  if (content.includes(token)) failures.push(`${label} interdit : ${token}`);
}

const [
  appShell,
  workspace,
  panelShell,
  principalCategory,
  emittersCategory,
  layersOverlay,
  viewport,
  engine,
  sceneDocument,
  bundleMetadata,
  persistence,
  assetStore,
  migration,
  report,
  history,
  materialPresets,
] = await Promise.all([
  readAppShellSourcesAsync(source),
  source('src/hooks/useVolumeSceneWorkspace.ts'),
  source('src/components/VolumeControlPanel.tsx'),
  source('src/components/volume-panel/VolumePrincipalCategory.tsx'),
  source('src/components/volume-panel/VolumeEmittersCategory.tsx'),
  source('src/components/volume-panel/VolumeEmitterLayers.tsx'),
  source('src/components/VolumeFireViewport.tsx'),
  readVolumeEngineSourcesAsync(source),
  source('src/scene/sceneDocument.ts'),
  source('src/scene/sceneBundleMetadata.ts'),
  source('src/scene/scenePersistence.ts'),
  source('src/scene/SceneAssetStore.ts'),
  source('src/volume/fieldMigration.ts'),
  source('src/diagnostics/exportVolumeReport.ts'),
  source('src/scene/sceneHistory.ts'),
  source('src/interactions/materialPresets.ts'),
]);
const panel = [panelShell, principalCategory, emittersCategory, layersOverlay].join('\n');
const app = [appShell, workspace].join('\n');

for (const token of [
  'useVolumeSceneWorkspace',
  'state.pendingRestore',
  'state.runtimeGeneration',
  'saveSceneLocally',
  'restoreSceneLocally',
  'onInitialSceneRestored={actions.handleInitialSceneRestored}',
  'recordLogicalHistory',
  'navigateSceneHistory',
  'assetGarbageCollection',
  'onEmitterTransformStart',
  'volumeWorkspace.sceneOperations',
  'changeQualityRef.current = options.changeVolumeQuality',
]) requireToken(app, token, 'App scene workspace wiring');

for (const token of [
  'cachedSnapshotRef',
  'queueSnapshotForMount',
  'viewport.isReady()',
  'createVolumeSceneSessionSnapshot',
  'analyzeVolumeSceneOrphanedAssets',
  'expectedOrphans',
  'allowDuringSceneOperation',
  "const loadScenePersistence = () => import('../scene/scenePersistence')",
  'sceneAssetStore.hasAutosave()',
  'sceneAssetStore.saveAutosave(snapshot.document)',
  "recordLogicalHistory('Importer une scène portable', 'scene:import', 0, true)",
  "recordLogicalHistory('Restaurer la sauvegarde navigateur', 'scene:restore-local', 0, true)",
  'operations.require(kind)',
  'operations.coordinator.isActive(current.token)',
  'operations.finish(current.token)',
]) requireToken(workspace, token, 'Volume scene workspace lifecycle');
forbidToken(
  app,
  "from './scene/scenePersistence'",
  'Import synchrone du bundle de persistance dans App',
);

for (const token of [
  'Sauver dans ce navigateur',
  'Restaurer la sauvegarde',
  'Exporter + champs',
  'Étirement nearest-neighbor',
  'Conserver la masse de fumée',
  'Confirmer la purge',
  'Annuler',
  'Rétablir',
  'Dupliquer',
  'Renommer',
  'assetGarbageCollection',
]) requireToken(panel, token, 'VolumeControlPanel persistence UI');

for (const token of [
  'captureSceneSnapshot',
  'isReady: () => engineRef.current !== null',
  'restoreSceneSnapshot',
  'initialSceneSnapshot',
  'notifyInitialRestore(failure)',
  'onEmitterTransformStart',
]) requireToken(viewport, token, 'VolumeFireViewport restore contract');

for (const token of [
  'captureFieldSnapshot()',
  'copyTextureToBuffer',
  'restoreFieldSnapshot(fields, mode)',
  'migrateVolumeFieldSnapshot',
  'exportSceneSessionSnapshot',
  'restoreSceneSessionSnapshot',
  'deferFinalize = false',
  'duplicateEmitter(this: VolumeEngineCoreHost, emitterId: string)',
  'renameEmitter(this: VolumeEngineCoreHost, emitterId: string, name: string)',
  'domainWorldSize',
]) requireToken(engine, token, 'VolumeFireEngine scene/field contract');

for (const token of [
  "VOLUME_SCENE_KIND = 'flame-lab-volume-scene'",
  'VOLUME_SCENE_SCHEMA_VERSION = 11',
  'VOLUME_SCENE_FLOOR_GUIDES_SCHEMA_VERSION = 4',
  'VOLUME_SCENE_PREVIOUS_SCHEMA_VERSION = 2',
  'VOLUME_SCENE_LEGACY_SCHEMA_VERSION = 1',
  'sanitizeVolumeSceneDocument',
  'collectVolumeSceneAssetIds',
  "createSurfaceMaterialAuthorState('non-combustible-v1')",
  'sourceSchemaVersion >= VOLUME_SCENE_MATERIAL_SCHEMA_VERSION',
  'sanitizeSurfaceMaterialAuthorState(value.material, MIGRATED_SURFACE_MATERIAL)',
]) requireToken(sceneDocument, token, 'Scene document schema');

for (const token of [
  'export interface SurfaceMaterialAuthorState',
  'sanitizeSurfaceMaterialAuthorState',
  'resolveSurfaceMaterialCoefficients',
  'MAX_SURFACE_MATERIAL_OVERRIDE_INPUT_KEYS = 32',
]) requireToken(materialPresets, token, 'Author material schema');

for (const token of [
  "VOLUME_SCENE_BUNDLE_EXTENSION = '.flame-scene'",
  'VOLUME_SCENE_BUNDLE_VERSION = 2',
  'VOLUME_SCENE_BUNDLE_LEGACY_VERSION = 1',
]) requireToken(bundleMetadata, token, 'Scene bundle metadata');

for (const token of [
  "MAGIC_TEXT = 'FLAMELAB'",
  'VOLUME_SCENE_BUNDLE_VERSION',
  'VOLUME_SCENE_BUNDLE_LEGACY_VERSION',
  'SHA-256',
  'sha256Hex',
  'verifyDescriptorChecksum',
  'encodeVolumeSceneBundle',
  'decodeVolumeSceneBundle',
  'createVolumeSceneSessionSnapshot',
  'Export avec champs demandé',
  'Chunks du bundle superposés',
  'Zone non référencée dans le payload',
  'MAX_SINGLE_ASSET_BYTES',
  'before mutating the session asset store',
  'domainWorldSize',
  'analyzeVolumeSceneOrphanedAssets',
  'expectedOrphanIds',
]) requireToken(persistence, token, 'Binary scene bundle');
forbidToken(persistence, 'base64', 'Binary bundle must not base64-encode payloads');

for (const token of [
  "DATABASE_NAME = 'flame-lab-scene-assets'",
  "AUTOSAVE_KEY = 'flame-lab:volume-scene:v6'",
  "FLOOR_FILM_AUTOSAVE_KEY = 'flame-lab:volume-scene:v5'",
  "PREVIOUS_AUTOSAVE_KEY = 'flame-lab:volume-scene:v4'",
  "MATERIAL_AUTOSAVE_KEY = 'flame-lab:volume-scene:v3'",
  "LEGACY_AUTOSAVE_KEY = 'flame-lab:volume-scene:v2'",
  "OLDEST_AUTOSAVE_KEY = 'flame-lab:volume-scene:v1'",
  'registerFiles',
  'resolveSceneAssets',
  'localStorage',
  'indexedDB',
  'transaction.oncomplete',
  'ASSET_ID_PATTERN',
  'getNonPersistentSceneAssetIds',
  'analyzeGarbageCollection',
  'selectSceneAssetPurgeCandidates',
  'expectedOrphanIdsInput',
]) requireToken(assetStore, token, 'Browser asset persistence');
forbidToken(assetStore, 'base64', 'Active browser asset store must not keep the retired JSON/base64 format');

for (const token of [
  'WEBGPU_COPY_BYTES_PER_ROW_ALIGNMENT = 256',
  'resampleVolumeFieldTextureNearest',
  'migrateVolumeFieldSnapshot',
  'separable finite-volume density overlap plus bounded trilinear velocity/thermals and residual mass correction',
  'relativeSmokeMassErrorAfter',
  'domainWorldSize',
  'raw half-float bit patterns',
  'assertVolumeFieldSnapshot',
]) requireToken(migration, token, 'Field migration');

for (const token of [
  'class VolumeSceneHistory',
  'coalesceMs',
  'commitUndo',
  'commitRedo',
  'getReferencedAssetIds',
  'getDocuments',
  'overrides: { ...emitter.material.overrides }',
]) requireToken(history, token, 'Logical scene history');

for (const token of [
  'schemaVersion: 25',
  'scenePersistence',
  'userTriggeredFieldReadbackOnly: true',
  "supportedFieldMigrationModes: ['reset', 'stretch', 'conservative']",
  'binaryChunkIntegrity',
  'fieldMigration: metrics.fieldMigration',
]) requireToken(report, token, 'Runtime report persistence metadata');

try {
  await access(join(rootDir, 'src/volume/scenePersistence.ts'));
  failures.push('Ancienne implémentation dupliquée src/volume/scenePersistence.ts encore présente.');
} catch {
  // Expected: one canonical scene persistence implementation under src/scene.
}

if (failures.length > 0) {
  console.error('[scene:check] Échecs :');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exitCode = 1;
} else {
  console.log('[scene:check] bundle v2 SHA-256, chargement paresseux, compatibilité v1, migration conservatrice, historique logique et purge contrôlée confirmés.');
}
