import { readVolumePanelSources } from './volume-panel-sources.mjs';
import fs from 'node:fs';
import { readVolumeEngineSources } from './volume-engine-sources.mjs';

function read(path) {
  return fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}

const core = read('src/volume/smallCellGpuRhsRedistribution.ts');
const engine = readVolumeEngineSources(read);
const controls = readVolumePanelSources(read);
const types = read('src/types.ts');
const scene = read('src/scene/sceneDocument.ts');
const report = read('src/diagnostics/exportVolumeReport.ts');

const requiredCore = [
  'open-face-weighted-pressure-rhs-gather-v1',
  'redistributePressureRhsOneRing',
  'minimumOpenFace',
  'relativeConservationError',
  'sourceL1Norm',
  'normalizedConservationError',
];
for (const token of requiredCore) {
  if (!core.includes(token)) throw new Error(`small-cell GPU CPU mirror missing token: ${token}`);
}

const requiredEngine = [
  'uCollisionSmallCellRedistributionEnabled',
  'uCollisionSmallCellRedistributionStrength',
  'uCollisionSmallCellMinimumOpenFace',
  'volume/divergence-raw',
  'volume/divergence-finalize',
  'pressureB',
];
for (const token of requiredEngine) {
  if (!engine.includes(token)) throw new Error(`VolumeFireEngine missing experimental GPU redistribution token: ${token}`);
}

for (const token of [
  'collisionSmallCellStabilization',
  'collisionSmallCellRedistributionStrength',
  'collisionSmallCellMinimumOpenFace',
]) {
  if (!types.includes(token)) throw new Error(`types.ts missing ${token}`);
  if (!controls.includes(token)) throw new Error(`VolumeControlPanel missing ${token}`);
  if (!scene.includes(token)) throw new Error(`sceneDocument missing ${token}`);
  if (!report.includes(token)) throw new Error(`exportVolumeReport missing ${token}`);
}

if (!engine.includes('dispatches += pressureIterations + 6')) {
  throw new Error('Volume3D dispatch accounting must include the extra finalize pass.');
}

console.log('[small-cell-gpu-rhs:check] experimental TSL pressure-RHS redistribution contracts verified.');
