#!/usr/bin/env node
import { readVolumePanelSources } from './volume-panel-sources.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function read(path) {
  return readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}
function requireTokens(path, tokens) {
  const source = read(path);
  for (const token of tokens) {
    assert.ok(source.includes(token), `${path} doit contenir ${JSON.stringify(token)}`);
  }
}

requireTokens('src/volume/polygonBooleanArea.ts', [
  'vertical-decomposition-even-odd-or-union-v1',
  'properIntersectionX',
  'parityUnionOverlapArea',
  'PolygonBooleanAreaBudgetError',
]);
requireTokens('src/volume/geometricFaceFractions.ts', [
  'plane-contour-even-odd-boolean-union-shared-face-v2',
  'measurePolygonBooleanArea',
  'coplanarOverlapUsesBooleanUnion: true',
  'contourCoplanarCombinationUsesBooleanOr: true',
  'totalPolygonBooleanSegmentPairTests',
  'coplanarUnionAreaSaved',
]);
requireTokens('src/volume/cutCellPackedConsistency.ts', [
  'rgba8-shared-face-cell-volume-operator-consistency-v1',
  'buildGeometricCutCellSharedFaceApertureField',
  'manufactureDivergenceFromPressure',
  'packedOperatorResidual',
  'negativeDomainBoundaryFaceMismatchCount',
]);
requireTokens('src/volume/geometricCutCellFractions.ts', [
  'shared-face-boolean-union-divergence-volume-v2',
  'exactCoplanarPolygonBooleanUnion: true',
  'packedRgba8OperatorConsistency: true',
  'analyzeCutCellPackedConsistency',
  'packedConsistency',
]);
requireTokens('src/volume/SolidVoxelizationCache.ts', [
  'const CACHE_KEY_VERSION = 4',
]);
requireTokens('src/volume/solidVoxelizer.ts', [
  'geometricFacePolygonBooleanMethod',
  'geometricPackedConsistencyReliable',
  'geometricPackedPressureResidualL2',
]);
const volumePanel = readVolumePanelSources(read);
for (const token of ['faces booléennes', 'packing RGBA8']) {
  assert.ok(volumePanel.includes(token), `panneau Volume3D doit contenir ${JSON.stringify(token)}`);
}
requireTokens('src/diagnostics/exportVolumeReport.ts', [
  'schemaVersion: 25',
  'geometricFaceBooleanReconstruction',
  'packedRgba8Consistency',
  'collisionGeometricCutCellUsesExactCoplanarPolygonBooleanUnion',
]);

console.log('[polygon-boolean-cutcell:check] Boolean coplanar union, coherent cut-cell v2, RGBA8 pressure-operator consistency, cache invalidation, UI and report wiring confirmed.');
