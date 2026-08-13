#!/usr/bin/env node
import { readVolumePanelSources } from './volume-panel-sources.mjs';
import fs from 'node:fs';
import { readVolumeEngineSources } from './volume-engine-sources.mjs';

function read(path) {
  return fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}

const gather = read('src/volume/smallCellOwnershipRhsGather.ts');
const diagnostic = read('src/volume/smallCellOwnershipRhsDiagnostics.ts');
const engine = readVolumeEngineSources(read);
const viewport = read('src/components/VolumeFireViewport.tsx');
const appShell = read('src/App.tsx');
const diagnosticsController = read('src/hooks/useVolumeDiagnosticsController.ts');
const testApi = read('src/hooks/useFlameLabTestApi.ts');
const app = [appShell, diagnosticsController, testApi].join('\n');
if (!appShell.includes('useVolumeDiagnosticsController')) {
  throw new Error('App must mount the diagnostics controller.');
}
const panel = readVolumePanelSources(read);
const env = read('src/vite-env.d.ts');

for (const token of [
  'csr-ownership-weighted-pressure-rhs-gather-v1',
  'csr-recipient-gather-offsets-sources-weights-v1',
  'exportInvertedOwnershipGatherCsr',
  'redistributeExtensiveRhsWithInvertedGatherCsr',
]) {
  if (!gather.includes(token)) {
    throw new Error(`ownership gather module missing token: ${token}`);
  }
}

for (const token of [
  'clamp-one-ring-csr-ownership-gpu-divergence-parity-v2',
  'createOwnershipGpuFinalizeParity',
  'normalizeExtensiveRhsToDivergence',
  'gpuFinalizeParityMeasured',
  'schemaVersion: 2',
  'provesTslParity',
]) {
  if (!diagnostic.includes(token)) {
    throw new Error(`ownership diagnostic module missing token: ${token}`);
  }
}

for (const token of [
  'runSmallCellOwnershipCsrDiagnostic',
  'forDiagnostic: true',
  'ownership-csr-gpu-divergence',
  'createOwnershipGpuFinalizeParity',
  'syncSmallCellStabilizationUniforms',
]) {
  if (!engine.includes(token)) {
    throw new Error(`VolumeFireEngine ownership diagnostic missing token: ${token}`);
  }
}

for (const [source, token, label] of [
  [viewport, 'runSmallCellOwnershipCsrDiagnostic', 'viewport'],
  [app, 'flame-lab:ownership-csr-complete', 'app event'],
  [app, 'runSmallCellOwnershipCsrDiagnostic', 'app runner'],
  [app, 'ownershipCsrBusy', 'app busy'],
  [panel, 'Valider ownership CSR', 'panel button'],
  [panel, 'ownershipCsrReport', 'panel report'],
  [env, '__FLAME_LAB_OWNERSHIP_CSR_RESULT__', 'window result'],
  [env, 'runSmallCellOwnershipCsrDiagnostic', 'api type'],
]) {
  if (!source.includes(token)) {
    throw new Error(`ownership diagnostic wiring missing token (${label}): ${token}`);
  }
}

console.log('[small-cell-ownership:check] CSR gather, GPU parity diagnostic, UI and API contracts verified.');
