import { readVolumePanelSourcesAsync } from './volume-panel-sources.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readVolumeEngineSourcesAsync } from './volume-engine-sources.mjs';

const engine = await readVolumeEngineSourcesAsync((p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8'));
const appShell = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
const diagnosticsController = await readFile(new URL('../src/hooks/useVolumeDiagnosticsController.ts', import.meta.url), 'utf8');
const testApi = await readFile(new URL('../src/hooks/useFlameLabTestApi.ts', import.meta.url), 'utf8');
const app = [appShell, diagnosticsController, testApi].join('\n');
assert.ok(appShell.includes('useVolumeDiagnosticsController'), 'App must mount the diagnostics controller');
const panel = await readVolumePanelSourcesAsync(
  (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8'),
);
const viewport = await readFile(new URL('../src/components/VolumeFireViewport.tsx', import.meta.url), 'utf8');
const report = await readFile(new URL('../src/volume/pressureConvergenceDiagnostics.ts', import.meta.url), 'utf8');

for (const token of [
  'runPressureConvergenceDiagnostic',
  'pressureConvergenceDiagnosticPromise',
  'pressureConvergenceDiagnosticGeneration',
]) assert.ok(engine.includes(token), `VolumeFireEngine missing ${token}`);

for (const token of [
  'runPressureConvergenceDiagnostic',
  'pressureConvergenceBusy',
  '__FLAME_LAB_PRESSURE_CONVERGENCE_RESULT__',
  'flame-lab:pressure-convergence-complete',
]) assert.ok(app.includes(token), `App missing ${token}`);

for (const token of [
  'Convergence de pression',
  'Balayer Jacobi',
  'pressureConvergenceReport',
]) assert.ok(panel.includes(token), `VolumeControlPanel missing ${token}`);

assert.ok(viewport.includes('runPressureConvergenceDiagnostic'));
assert.ok(report.includes('same-rhs-same-warm-start-jacobi-iteration-sweep-v1'));
assert.ok(report.includes('sameDivergenceForEveryIterationCount: true'));
assert.ok(report.includes('samePressureWarmStartForEveryIterationCount: true'));
assert.ok(report.includes('pressureStateRestoredAfterDiagnostic: true'));
assert.ok(report.includes('perFrameReadback: false'));

console.log('[pressure-convergence:check] engine, UI, API and report contracts verified.');
