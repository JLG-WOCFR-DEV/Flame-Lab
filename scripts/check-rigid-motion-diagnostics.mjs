import { readVolumePanelSourcesAsync } from './volume-panel-sources.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readVolumeEngineSourcesAsync } from './volume-engine-sources.mjs';

async function read(path) {
  return await readFile(new URL(`../${path}`, import.meta.url), 'utf8');
}

function requireTokens(source, label, tokens) {
  for (const token of tokens) {
    assert.ok(source.includes(token), `${label} missing token: ${token}`);
  }
}

const core = await read('src/volume/rigidMotionBoundaryDiagnostics.ts');
const client = await read('src/diagnostics/RigidMotionDiagnosticsClient.ts');
const worker = await read('src/diagnostics/rigidMotionDiagnostics.worker.ts');
const engine = await readVolumeEngineSourcesAsync(read);
const viewport = await read('src/components/VolumeFireViewport.tsx');
const appShell = await read('src/App.tsx');
const diagnosticsController = await read('src/hooks/useVolumeDiagnosticsController.ts');
const testApi = await read('src/hooks/useFlameLabTestApi.ts');
const app = [appShell, diagnosticsController, testApi].join('\n');
assert.ok(appShell.includes('useVolumeDiagnosticsController'), 'App must mount the diagnostics controller');
const panel = await readVolumePanelSourcesAsync(read);
const exportReport = await read('src/diagnostics/exportVolumeReport.ts');
const declarations = await read('src/vite-env.d.ts');
const documentation = await read('docs/RIGID_MOVING_WALL_DIAGNOSTICS.md');

requireTokens(core, 'rigidMotionBoundaryDiagnostics.ts', [
  'warped-reference-sdf-relative-moving-wall-flux-v1',
  'mapCurrentWorldPointToReference',
  'transformReferenceNormalToCurrent',
  'rigidWallVelocityAtPoint',
  'relativeToWall',
  'perFrameReadback: false',
  'exactMovingCutCellGeometry: false',
]);
requireTokens(client, 'RigidMotionDiagnosticsClient.ts', [
  'rigidMotionDiagnostics.worker.ts',
  'computeRigidMotionBoundaryDiagnostic',
  'cancel(',
  'dispose()',
]);
requireTokens(worker, 'rigidMotionDiagnostics.worker.ts', [
  "type: 'measure'",
  'computeRigidMotionBoundaryDiagnostic',
]);
requireTokens(engine, 'VolumeFireEngine.ts', [
  'captureRigidMotionDiagnosticInput',
  'measureRigidMotionBoundaryDiagnostics',
  'getLatestRigidMotionBoundaryDiagnosticReport',
  'rigid-motion-diagnostic-velocity',
  'rigid-motion-diagnostic-dye',
  'rigid-motion-diagnostic-divergence',
  'referenceCollisionRevision',
  'collisionMotionLinearVelocity.toArray()',
]);
requireTokens(viewport, 'VolumeFireViewport.tsx', [
  'runRigidMotionBoundaryDiagnostic',
  'getLatestRigidMotionBoundaryDiagnosticReport',
]);
requireTokens(app, 'App.tsx', [
  'rigidMotionDiagnosticBusy',
  '__FLAME_LAB_RIGID_MOTION_RESULT__',
  'flame-lab:rigid-motion-diagnostic-complete',
  'runRigidMotionBoundaryDiagnostic',
  'apiVersion: 10 as const',
]);
requireTokens(panel, 'VolumeControlPanel.tsx', [
  'Mesurer flux relatif',
  'Flux relatif à la paroi',
  'rigidMotionDiagnosticReport',
  'relativeToWall.inwardFluxEstimate',
]);
requireTokens(exportReport, 'exportVolumeReport.ts', [
  'schemaVersion: 25',
  'rigidMotionBoundaryDiagnostic',
  'rigidMotionBoundaryDiagnosticPerFrameReadback: false',
]);
requireTokens(declarations, 'vite-env.d.ts', [
  'apiVersion: 10',
  '__FLAME_LAB_RIGID_MOTION_RESULT__',
  'runRigidMotionBoundaryDiagnostic',
]);
requireTokens(documentation, 'RIGID_MOVING_WALL_DIAGNOSTICS.md', [
  'warped-reference-sdf-relative-moving-wall-flux-v1',
  'fluide − paroi',
  'readback ponctuel',
]);

const animationLoopStart = engine.indexOf('this.renderer.setAnimationLoop');
const animationLoopEnd = engine.indexOf('\n  assertAlive()', animationLoopStart);
const animationLoop = engine.slice(animationLoopStart, animationLoopEnd);
for (const forbidden of [
  'measureRigidMotionBoundaryDiagnostics(',
  'rigid-motion-diagnostic-velocity',
  'rigid-motion-diagnostic-dye',
  'rigid-motion-diagnostic-divergence',
]) {
  assert.ok(!animationLoop.includes(forbidden), `per-frame loop must not contain ${forbidden}`);
}

console.log('[rigid-motion-diagnostic:check] engine, Worker, UI, API, report and no-per-frame-readback contracts verified.');
