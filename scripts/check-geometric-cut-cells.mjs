#!/usr/bin/env node
import { readVolumePanelSources } from './volume-panel-sources.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readVolumeEngineSources } from './volume-engine-sources.mjs';

function read(path) {
  return readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}
function requireTokens(path, tokens) {
  const source = read(path);
  for (const token of tokens) {
    assert.ok(source.includes(token), `${path} doit contenir ${JSON.stringify(token)}`);
  }
}

requireTokens('src/volume/geometricCutCellFractions.ts', [
  "shared-face-boolean-union-divergence-volume-v2",
  'clipTriangleToAxisAlignedBox',
  'median-of-three-axis-volume-estimates',
  'buildGeometricFaceFractionField',
  'solidFractions',
  'fluidFractions',
  'globalVolumeRelativeError',
  'orientedClosedManifoldRequired',
  'exactCoplanarPolygonBooleanUnion',
  'packedConsistency',
]);
requireTokens('src/volume/sharedFaceApertures.ts', [
  "'geometric-cutcell'",
  'buildGeometricCutCellSharedFaceApertureField',
  'fluidFractions',
]);
requireTokens('src/volume/solidVoxelizer.ts', [
  "sanitized.faceApertureMode === 'geometric-cutcell'",
  'buildGeometricCutCellFractionField',
  'geometricCellVolumeReliable',
  'Fallback automatique vers les apertures SDF',
]);
{
  const engine = readVolumeEngineSources(read);
  for (const token of [
    'collisionGeometricCellVolumeMethod',
    "view === 'solid-volume'",
  ]) {
    assert.ok(engine.includes(token), `Volume engine doit contenir ${JSON.stringify(token)}`);
  }
}
const volumePanel = readVolumePanelSources(read);
for (const token of ['Faces + volumes cohérents', 'volumes cut-cell']) {
  assert.ok(volumePanel.includes(token), `panneau Volume3D doit contenir ${JSON.stringify(token)}`);
}
requireTokens('src/components/volumeControlConfig.ts', [
  "'solid-volume': 'Fraction fluide de cellule'",
]);
requireTokens('src/diagnostics/exportVolumeReport.ts', [
  'schemaVersion: 25',
  'geometricFaceBooleanReconstruction',
  'packedRgba8Consistency',
  'geometricCellVolumes',
  'collisionGeometricCutCellUsesDivergenceTheoremCellVolumes',
]);
requireTokens('src/scene/sceneDocument.ts', [
  "source.collisionFaceApertureMode === 'geometric-cutcell'",
]);
requireTokens('src/types.ts', [
  "| 'geometric-cutcell'",
  "| 'solid-volume'",
  'collisionGeometricCellVolumeRelativeError',
  'collisionGeometricFacePolygonBooleanMethod',
  'collisionGeometricPackedConsistencyReliable',
]);

console.log('[geometric-cut-cells:check] coherent shared-face and cell-volume cut-cell path is wired through voxelizer, cache, runtime, UI, reports and scene persistence.');
