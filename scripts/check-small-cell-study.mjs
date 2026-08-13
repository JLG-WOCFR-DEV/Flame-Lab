#!/usr/bin/env node
import { readVolumePanelSources } from './volume-panel-sources.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { readVolumeEngineSources } from './volume-engine-sources.mjs';

const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const requireToken = (source, token, label) => {
  if (!source.includes(token)) {
    throw new Error(`[small-cell:check] ${label}: token manquant: ${token}`);
  }
};

const core = read('src/volume/smallCellStateRedistribution.ts');
const client = read('src/volume/SmallCellStudyClient.ts');
const worker = read('src/volume/smallCellStudy.worker.ts');
const engine = readVolumeEngineSources(read);
const viewport = read('src/components/VolumeFireViewport.tsx');
const panel = readVolumePanelSources(read);
const appShell = read('src/App.tsx');
const diagnosticsController = read('src/hooks/useVolumeDiagnosticsController.ts');
const testApi = read('src/hooks/useFlameLabTestApi.ts');
const app = [appShell, diagnosticsController, testApi].join('\n');
requireToken(appShell, 'useVolumeDiagnosticsController', 'App diagnostics shell import');
const declarations = read('src/vite-env.d.ts');
const report = read('src/diagnostics/exportVolumeReport.ts');
const docs = read('docs/SMALL_CELL_STATE_REDISTRIBUTION_REFERENCE.md');

for (const token of [
  'SMALL_CELL_NEIGHBORHOOD_METHOD',
  'open-face-priority-overlapping-neighborhood-v1',
  'SMALL_CELL_REDISTRIBUTION_METHOD',
  'equal-ownership-weighted-state-redistribution-v1',
  'buildSmallCellNeighborhoodPlan',
  'createNeighborhoodPlanGpuFeasibility',
  'csr-overlapping-neighborhood-gpu-prebuild-feasibility-v1',
  'on-collision-revision-change-only',
  'applyWeightedStateRedistribution',
  'runSmallCellConservationStudy',
  'redistributionRelativeMassError',
  'constantStateMaximumError',
  'outputWithinInputBounds',
  'gpuPrebuildFeasibility',
]) requireToken(core, token, 'core');

const ownership = read('src/volume/smallCellOwnershipRhsGather.ts');
const ownershipDiag = read('src/volume/smallCellOwnershipRhsDiagnostics.ts');
for (const token of [
  'csr-ownership-weighted-pressure-rhs-gather-v1',
  'exportNeighborhoodPlanCsrBuffers',
  'redistributeExtensiveRhsWithOwnershipPlan',
]) requireToken(ownership, token, 'ownership gather');
for (const token of [
  'clamp-one-ring-csr-ownership-gpu-divergence-parity-v2',
  'createOwnershipCsrRhsDiagnosticReport',
  'createOwnershipGpuFinalizeParity',
  'ownershipCsrOptInSolver',
  'gpuFinalizeParityMeasured',
]) requireToken(ownershipDiag, token, 'ownership diagnostic');
requireToken(engine, 'runSmallCellOwnershipCsrDiagnostic', 'engine ownership diagnostic');

for (const token of [
  'SmallCellStudyClient',
  'new Worker',
  'smallCellStudy.worker',
  'generation',
  'cancel(reason',
]) requireToken(client, token, 'client');

for (const token of [
  'runSmallCellConservationStudy',
  'postMessage',
]) requireToken(worker, token, 'worker');

for (const token of [
  'runSmallCellConservationStudy(options',
  'getLatestSmallCellStudyReport',
  'sourceUsesGeometricCellVolumes',
  'fluid-resampled',
  'packRuntimeGeometryToSharedFaceRgba8',
  'this.smallCellStudy?.dispose()',
]) requireToken(engine, token, 'engine');

for (const token of [
  'runSmallCellConservationStudy',
  'getLatestSmallCellStudyReport',
]) requireToken(viewport, token, 'viewport');

for (const token of [
  'Étudier les petites cellules',
  'Oracle petites cellules',
  'Référence CPU à voisinages recouvrants',
  'downloadSmallCellStudyReport',
]) requireToken(panel, token, 'control panel');

for (const token of [
  'smallCellStudyReport',
  'smallCellStudyBusy',
  '__FLAME_LAB_SMALL_CELL_STUDY_RESULT__',
  'flame-lab:small-cell-study-complete',
  'apiVersion: 10 as const',
]) requireToken(app, token, 'app');

for (const token of [
  'apiVersion: 10;',
  'runSmallCellConservationStudy',
  '__FLAME_LAB_SMALL_CELL_STUDY_RESULT__',
]) requireToken(declarations, token, 'browser declarations');

for (const token of [
  'schemaVersion: 25',
  'smallCellConservationStudy:',
  'smallCellStateRedistributionReferenceAvailable',
  'smallCellStateRedistributionReferenceIsDistinctFromActiveGpuStabilization',
  'smallCellStateRedistributionReferencePerFrameReadback: false',
]) requireToken(report, token, 'runtime report');

for (const token of [
  'Weighted State Redistribution',
  'open-face-priority-overlapping-neighborhood-v1',
  'equal-ownership-weighted-state-redistribution-v1',
  'Le solveur GPU expérimental reste distinct de cet oracle',
]) requireToken(docs, token, 'documentation');

console.log('[small-cell:check] oracle CPU, Worker, moteur, UI, API navigateur et rapport runtime confirmés.');
