#!/usr/bin/env node
import assert from 'node:assert/strict';
import { VolumeSceneHistory } from '../src/scene/sceneHistory.ts';

function document(value, assetId = null) {
  return {
    kind: 'flame-lab-volume-scene',
    schemaVersion: 1,
    appVersion: 'test',
    savedAt: `2026-07-29T00:00:0${value}.000Z`,
    quality: 'safe',
    fieldMigrationMode: 'reset',
    controls: { marker: value },
    simulationTime: value,
    timelineClearTriggered: false,
    selectedEmitterId: 'emitter-001',
    emitters: [{
      id: 'emitter-001',
      slot: 0,
      source: assetId ? 'imported' : 'teapot',
      assetId,
      name: `Emitter ${value}`,
      selectedPrimitiveIds: ['primitive'],
      settings: { smokeDensity: value },
      lifecycle: 'burning',
      envelope: 1,
      transform: {
        position: [value, 0, 0],
        quaternion: [0, 0, 0, 1],
        scale: [1, 1, 1],
      },
      timelineIgniteTriggered: false,
      timelineExtinguishTriggered: false,
    }],
  };
}

const history = new VolumeSceneHistory(3);
assert.equal(history.push(document(0, 'asset-a'), {
  label: 'Slider A', key: 'slider:a', now: 0, coalesceMs: 500,
}), true);
assert.equal(history.push(document(1, 'asset-a'), {
  label: 'Slider A', key: 'slider:a', now: 200, coalesceMs: 500,
}), false);
assert.equal(history.getState().undoCount, 1);

assert.equal(history.push(document(2, 'asset-a'), {
  label: 'Slider A', key: 'slider:a', now: 600, coalesceMs: 500,
}), false, 'coalescing must use the latest input, before fingerprinting');
assert.equal(history.getState().undoCount, 1);

assert.equal(history.push(document(2, 'asset-b'), {
  label: 'Slider A', key: 'slider:a', now: 1_200, coalesceMs: 500,
}), true);
assert.equal(history.push(document(3, 'asset-c'), {
  label: 'Commande B', key: 'command:b', now: 1_300,
}), true);
assert.equal(history.push(document(4, 'asset-d'), {
  label: 'Commande C', key: 'command:c', now: 1_400,
}), true);
assert.equal(history.getState().undoCount, 3, 'history must obey its bounded capacity');

let current = document(5, 'asset-live');
let target = history.commitUndo(current);
assert.equal(target?.simulationTime, 4);
target.controls.marker = 999;
assert.equal(history.peekRedo()?.controls.marker, 5, 'history entries must be clone-isolated');

current = document(4, 'asset-d');
target = history.commitUndo(current);
assert.equal(target?.simulationTime, 3);
current = document(3, 'asset-c');
target = history.commitRedo(current);
assert.equal(target?.simulationTime, 4);
assert.equal(history.getState().canUndo, true);
assert.equal(history.getState().canRedo, true);

history.push(document(9, 'asset-nine'), { label: 'Nouvelle branche', now: 2_000 });
assert.equal(history.getState().canRedo, false, 'a new checkpoint must invalidate redo');
assert.deepEqual(
  history.getReferencedAssetIds(),
  ['asset-b', 'asset-c', 'asset-nine'],
  'asset references from retained history must be discoverable for GC protection',
);

history.clear();
assert.deepEqual(history.getState(), {
  canUndo: false,
  canRedo: false,
  undoCount: 0,
  redoCount: 0,
  nextUndoLabel: null,
  nextRedoLabel: null,
});

console.log('[scene-history:behavior] historique borné, coalescing, isolation, undo/redo et références assets vérifiés.');

const gestureHistory = new VolumeSceneHistory();
gestureHistory.beginGesture(document(0, 'asset-start'), {
  label: 'Modifier un contrôle',
  key: 'panel-range-gesture',
  matchAnyKey: true,
});
assert.equal(gestureHistory.push(document(0, 'asset-start'), {
  label: 'Modifier buoyancy', key: 'control:buoyancy', now: 0, coalesceMs: 500,
}), true, 'the first mutation must checkpoint the gesture start');
assert.equal(gestureHistory.push(document(1, 'asset-drag'), {
  label: 'Modifier buoyancy', key: 'control:buoyancy', now: 750, coalesceMs: 500,
}), false);
assert.equal(gestureHistory.push(document(2, 'asset-drag'), {
  label: 'Modifier buoyancy', key: 'control:buoyancy', now: 1_500, coalesceMs: 500,
}), false);
assert.equal(gestureHistory.push(document(3, 'asset-drag'), {
  label: 'Modifier buoyancy', key: 'control:buoyancy', now: 2_250, coalesceMs: 500,
}), false, 'a drag longer than two seconds remains one undo transaction');
assert.equal(gestureHistory.endGesture('panel-range-gesture'), true);
assert.equal(gestureHistory.getState().undoCount, 1);
assert.equal(
  gestureHistory.commitUndo(document(4, 'asset-end'))?.simulationTime,
  0,
  'undo must restore the state from before the drag, not a later coalesced state',
);

gestureHistory.clear();
gestureHistory.beginGesture(document(5), {
  label: 'Gesture sans mutation',
  key: 'panel-range-gesture',
  matchAnyKey: true,
});
assert.equal(gestureHistory.endGesture('panel-range-gesture'), true);
assert.equal(gestureHistory.getState().undoCount, 0, 'a no-op gesture must not create history');

console.log('[scene-history:behavior] transactions de geste longues et fermeture sans mutation vérifiées.');
