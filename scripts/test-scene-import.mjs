import assert from 'node:assert/strict';
import {
  describeSceneImport, prepareSceneImport, SceneImportReview, sceneImportCompletionMessage, sceneRestoreReceipt,
} from '../src/scene/sceneImport.ts';
import { migrateVolumeFieldSnapshot, packVolumeFieldTexture } from '../src/volume/fieldMigration.ts';

// Nonzero captured fields with a saved reset policy: the formerly misleading
// success message must describe the applied operation, not chunk presence.
const grid = [2, 2, 2];
const values = new Float32Array(2 * 2 * 2 * 4).fill(0.25);
const field = packVolumeFieldTexture(values, grid);
const fields = {
  format: 'rgba16float', sourceGrid: grid, domainWorldSize: [4, 4, 4],
  capturedAtSimulationTime: 5.425, velocity: field, dye: field,
};
const emitter = {
  id: 'saved-fire', settings: { timelineEnabled: true }, lifecycle: 'burning',
  envelope: 1, timelineIgniteTriggered: true, timelineExtinguishTriggered: true,
};
const snapshot = {
  document: {
    schemaVersion: 4, quality: 'safe', fieldMigrationMode: 'reset', simulationTime: 6,
    timelineClearTriggered: true, controls: { paused: false }, emitters: [emitter],
  },
  assets: [], fields,
};
const resetReceipt = sceneRestoreReceipt(null, 0);
const message = sceneImportCompletionMessage(snapshot, resetReceipt);
assert.ok(message.includes('réinitialisé'), `reset must be explicit even when chunks exist: ${message}`);
assert.ok(!message.includes('champs inclus'), 'chunk presence cannot stand for applied restoration');
assert.ok(sceneImportCompletionMessage(snapshot, null).includes('non confirmé'), 'missing completion receipt cannot claim success of field restore');

const preview = describeSceneImport(snapshot, 'foyer.flame-scene', 7);
assert.equal(preview.hasFields, true);
assert.equal(preview.capturedAtSimulationTime, 5.425);
assert.equal(preview.resumeSimulationTime, 6, 'a newer logical timeline must not rewind to an older field capture');
assert.equal(preview.savedMigrationMode, 'reset');
assert.equal('fields' in preview, false, 'React preview must not retain field buffers');

const resumed = prepareSceneImport(snapshot, 'resume', 'stretch');
assert.equal(resumed.document.fieldMigrationMode, 'stretch');
assert.equal(resumed.document.simulationTime, 6);
assert.equal(resumed.document.controls.paused, true);
assert.equal(resumed.document.emitters, snapshot.document.emitters);
assert.equal(resumed.fields, snapshot.fields, 'preflight must not rewrite field bytes');
assert.equal(resumed.assets, snapshot.assets);
assert.equal(snapshot.document.fieldMigrationMode, 'reset');
assert.equal(snapshot.document.controls.paused, false);
const restarted = prepareSceneImport(snapshot, 'reset', 'conservative');
assert.equal(restarted.document.fieldMigrationMode, 'reset');
assert.equal(restarted.document.simulationTime, 0);
assert.equal(restarted.document.controls.paused, true);
assert.equal(restarted.document.timelineClearTriggered, false);
assert.equal(restarted.document.emitters[0].lifecycle, 'off');
assert.equal(restarted.document.emitters[0].timelineIgniteTriggered, false);
assert.equal(snapshot.document.emitters[0].lifecycle, 'burning');
const fieldless = { document: snapshot.document, assets: [] };
assert.throws(() => prepareSceneImport(fieldless, 'resume', 'stretch'), /ne contient pas/);
assert.equal(describeSceneImport(fieldless, 'scene.flame-scene', 8).hasFields, false);
const review = new SceneImportReview();
review.stage(7, snapshot);
assert.equal(review.cancel(6), false);
assert.equal(review.choose(6, 'resume', 'stretch'), null);
assert.equal(review.cancel(7), true);
assert.equal(review.choose(7, 'resume', 'stretch'), null, 'cancelled review cannot commit');
review.stage(8, snapshot);
review.stage(9, fieldless);
assert.equal(review.choose(8, 'resume', 'stretch'), null, 'an old dialog cannot replace a newer file');
assert.equal(review.cancel(8), false, 'an old dialog cannot dismiss a newer one');
assert.equal(review.choose(9, 'reset', 'stretch').document.controls.paused, true);
assert.equal(review.choose(9, 'reset', 'stretch'), null, 'double confirm cannot commit twice');

// Actual CPU remapper reports direct transfer on the same grid, regardless of
// requested conservation; the UI must reflect that outcome.
const direct = migrateVolumeFieldSnapshot(fields, grid, 'conservative', { targetWorldSize: [4, 4, 4] });
assert.equal(direct.report.mode, 'direct');
assert.ok(sceneImportCompletionMessage(resumed, sceneRestoreReceipt(direct.report, 5.425)).includes('sans changement de grille'));
const conservative = migrateVolumeFieldSnapshot(fields, [3, 2, 2], 'conservative', { targetWorldSize: [4, 4, 4] });
assert.equal(conservative.report.mode, 'conservative');
assert.ok(sceneImportCompletionMessage(resumed, sceneRestoreReceipt(conservative.report, 5.425)).includes('masse globale'));
assert.ok(!sceneImportCompletionMessage(resumed, sceneRestoreReceipt(conservative.report, 5.425)).includes('énergie'));
console.log('[scene-import:behavior] saved reset, explicit resume, pause, timeline rewind and actual CPU transfer receipts verified.');
