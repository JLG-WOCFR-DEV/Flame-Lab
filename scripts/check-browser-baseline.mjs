#!/usr/bin/env node
import { readVolumePanelSources } from './volume-panel-sources.mjs';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readVolumeEngineSources } from './volume-engine-sources.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const failures = [];
const requireToken = (source, token, label = token) => {
  if (!source.includes(token)) failures.push(`absent: ${label}`);
};

const types = read('src/types.ts');
const diagnostics = read('src/diagnostics/browserBaseline.ts');
const fixtures = read('src/volume/BuiltinCollisionFixtures.ts');
const engine = readVolumeEngineSources(read);
const viewport = read('src/components/VolumeFireViewport.tsx');
const panel = readVolumePanelSources(read);
const appShell = read('src/App.tsx');
const diagnosticsController = read('src/hooks/useVolumeDiagnosticsController.ts');
const testApi = read('src/hooks/useFlameLabTestApi.ts');
const app = [appShell, diagnosticsController, testApi].join('\n');
requireToken(appShell, 'useVolumeDiagnosticsController', 'App diagnostics shell import');
const report = read('src/diagnostics/exportVolumeReport.ts');
const env = read('src/vite-env.d.ts');

for (const token of [
  'export type VolumeBrowserBaselineFixture',
  'export interface VolumeBrowserBaselineOptions',
  'export interface VolumeBrowserBaselineReport',
  'export interface VolumeBrowserBaselineArtifact',
]) requireToken(types, token, `types ${token}`);

for (const token of [
  'VOLUME_BROWSER_BASELINE_PRESETS',
  'parseVolumeBrowserBaselineQuery',
  'summarizeVolumeBrowserBaselineRuntime',
  'createVolumeBrowserBaselineReport',
  "performanceThresholdsCalibrated: false",
]) requireToken(diagnostics, token, `diagnostics ${token}`);

for (const token of [
  'buildClosedCube',
  'buildOpenPlane',
  'buildCrackedBox',
  'buildFragmentedSolids',
  'VOLUME_BROWSER_BASELINE_FIXTURE_LABELS',
]) requireToken(fixtures, token, `fixture ${token}`);

for (const token of [
  'addBuiltinCollisionFixture(',
  'getLatestMetricsSnapshot()',
  'waitForSimulationAdvance(',
  'sampleRuntimeWindow(',
  'captureFrameBlob(',
]) requireToken(engine, token, `engine ${token}`);

for (const token of [
  'runBrowserBaseline:',
  'exportSceneSessionSnapshot({',
  'runCollisionValidationSuite({',
  'restoreSceneSessionSnapshot(originalSnapshot',
  'sha256Hex(capture)',
]) requireToken(viewport, token, `viewport ${token}`);

for (const token of [
  'Baseline navigateur',
  'Rapide · 1× / 5 s',
  'Standard · 10× / 20 s',
  'Stress · 50× / 60 s',
  'Soak · 10 min',
  'browser-baseline-card',
]) requireToken(panel, token, `panel ${token}`);

for (const token of [
  'BROWSER_BASELINE_AUTORUN',
  '__FLAME_LAB_TEST_API__',
  '__FLAME_LAB_BASELINE_RESULT__',
  "flame-lab:baseline-complete",
  'runBrowserBaselinePreset',
]) requireToken(app, token, `app ${token}`);

for (const token of [
  '__FLAME_LAB_TEST_API__',
  '__FLAME_LAB_BASELINE_RESULT__',
  '__FLAME_LAB_BASELINE_ERROR__',
]) requireToken(env, token, `window API ${token}`);

for (const token of [
  'schemaVersion: 25',
  'browserBaseline:',
  'browserBaselineCanBeAutomatedByQuery: true',
]) requireToken(report, token, `runtime report ${token}`);

if (/setAnimationLoop[\s\S]{0,6000}runBrowserBaseline/.test(engine)) {
  failures.push('baseline browser detected inside the per-frame loop');
}

if (failures.length) {
  console.error('[browser-baseline:check] Échecs :');
  failures.forEach((failure) => console.error(`  - ${failure}`));
  process.exit(1);
}
console.log('[browser-baseline:check] fixtures, automation API, runtime campaign and report integration confirmed.');
