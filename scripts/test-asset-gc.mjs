#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  buildSceneAssetGarbageCollectionReport,
  computeOrphanAssetIds,
  selectSceneAssetPurgeCandidates,
} from '../src/scene/SceneAssetStore.ts';

const records = [
  {
    id: 'asset-active',
    createdAt: '2026-07-29T00:00:00.000Z',
    fileCount: 2,
    byteLength: 2_048,
    inMemory: true,
    persisted: true,
  },
  {
    id: 'asset-history',
    createdAt: '2026-07-29T00:00:01.000Z',
    fileCount: 1,
    byteLength: 512,
    inMemory: false,
    persisted: true,
  },
  {
    id: 'asset-orphan-a',
    createdAt: '2026-07-29T00:00:02.000Z',
    fileCount: 3,
    byteLength: 4_096,
    inMemory: true,
    persisted: true,
  },
  {
    id: 'asset-orphan-b',
    createdAt: '2026-07-29T00:00:03.000Z',
    fileCount: 1,
    byteLength: 128,
    inMemory: true,
    persisted: false,
  },
  {
    id: '../invalid',
    createdAt: '2026-07-29T00:00:04.000Z',
    fileCount: 1,
    byteLength: 99_999,
    inMemory: true,
    persisted: true,
  },
];

assert.deepEqual(
  computeOrphanAssetIds(
    ['asset-active', 'asset-orphan-a', 'asset-orphan-b', '../invalid'],
    ['asset-active'],
  ),
  ['asset-orphan-a', 'asset-orphan-b'],
);

const firstAnalysis = buildSceneAssetGarbageCollectionReport(
  records,
  ['asset-active', 'asset-history'],
  true,
);
assert.equal(firstAnalysis.available, true);
assert.deepEqual(firstAnalysis.orphanedAssetIds, ['asset-orphan-a', 'asset-orphan-b']);
assert.equal(firstAnalysis.orphanedBytes, 4_224);
assert.equal(firstAnalysis.persistentBytes, 6_656);
assert.deepEqual(
  selectSceneAssetPurgeCandidates(firstAnalysis).map((record) => record.id),
  ['asset-orphan-a', 'asset-orphan-b'],
);

// Between analysis and confirmation, asset-orphan-a becomes referenced by undo history.
const confirmationAnalysis = buildSceneAssetGarbageCollectionReport(
  records,
  ['asset-active', 'asset-history', 'asset-orphan-a'],
  true,
);
assert.deepEqual(
  selectSceneAssetPurgeCandidates(
    confirmationAnalysis,
    firstAnalysis.orphanedAssetIds,
  ).map((record) => record.id),
  ['asset-orphan-b'],
  'confirmation must re-check references and only keep IDs that are still orphaned',
);
assert.deepEqual(
  selectSceneAssetPurgeCandidates(confirmationAnalysis, ['../invalid', 'asset-orphan-b'])
    .map((record) => record.id),
  ['asset-orphan-b'],
  'invalid candidate IDs must be ignored',
);

const unavailable = buildSceneAssetGarbageCollectionReport(records, [], false);
assert.equal(unavailable.available, false);
assert.equal(unavailable.orphanedAssetIds.includes('asset-active'), true);

console.log('[asset-gc:behavior] analyse, métriques, filtrage des IDs et confirmation à références réévaluées vérifiés.');
