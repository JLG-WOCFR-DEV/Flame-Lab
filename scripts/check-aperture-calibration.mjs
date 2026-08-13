import { readVolumePanelSources } from './volume-panel-sources.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { readVolumeEngineSources } from './volume-engine-sources.mjs';

const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const requireToken = (source, token, label) => {
  if (!source.includes(token)) {
    throw new Error(`[aperture-calibration:check] ${label}: token manquant: ${token}`);
  }
};

const types = read('src/types.ts');
const calibration = read('src/diagnostics/apertureCalibration.ts');
const presets = read('src/volume/apertureStabilization.ts');
const oracle = read('src/volume/aperturePressureOracle.ts');
const clipping = read('src/volume/faceTriangleClipping.ts');
const engine = readVolumeEngineSources(read);
const viewport = read('src/components/VolumeFireViewport.tsx');
const panel = readVolumePanelSources(read);
const appShell = read('src/App.tsx');
const diagnosticsController = read('src/hooks/useVolumeDiagnosticsController.ts');
const testApi = read('src/hooks/useFlameLabTestApi.ts');
const app = [appShell, diagnosticsController, testApi].join('\n');
requireToken(appShell, 'useVolumeDiagnosticsController', 'App diagnostics shell import');
const styles = read('src/styles.css');
const report = read('src/diagnostics/exportVolumeReport.ts');

for (const token of [
  'VolumeApertureCalibrationContext',
  'VolumeApertureCalibrationOptions',
  'VolumeApertureCalibrationSample',
  'VolumeApertureCalibrationReport',
  'context: VolumeApertureCalibrationContext',
  'VolumeApertureCalibrationArtifact',
]) requireToken(types, token, 'types');

for (const token of [
  'VOLUME_APERTURE_SWEEP_VALUES',
  'precise',
  'balanced',
  'robust',
  'identifyApertureStabilizationPreset',
]) requireToken(presets, token, 'presets');

for (const token of [
  'createVolumeApertureCalibrationControls',
  'createVolumeApertureCalibrationContext',
  "controlProfile: 'closed-all-static-clamp-v3'",
  'faceApertureMode: controls.collisionFaceApertureMode',
  "smallCellStabilization: 'clamp'",
  'smallCellRedistributionStrength: finite(controls.collisionSmallCellRedistributionStrength)',
  'smallCellMinimumOpenFace: finite(controls.collisionSmallCellMinimumOpenFace)',
  'volumeApertureCalibrationMatchesCurrentRuntime',
  'sanitizeVolumeApertureCalibrationOptions',
  'createVolumeApertureCalibrationSample',
  'recommendMinimumFluidFraction',
  'lowest-admissible-within-25-percent-v1',
  'createVolumeApertureCalibrationReport',
  'context: createVolumeApertureCalibrationContext',
]) requireToken(calibration, token, 'calibration module');

for (const token of [
  'manufactureDivergenceFromPressure',
  'jacobiAperturePressureSweep',
  'computeAperturePressureResidual',
  'solveAperturePressureJacobi',
]) requireToken(oracle, token, 'pressure oracle');

for (const token of [
  'intersectTriangleWithAxisPlane',
  'clipTriangleToAxisAlignedBox',
  'clipCoplanarPolygonToFaceRectangle',
  'coplanarTriangleFaceCoverage',
]) requireToken(clipping, token, 'face clipping prototype');

for (const token of [
  'summarizeCollisionApertureThreshold',
  'measureCollisionBoundaryDiagnostics',
]) requireToken(engine, token, 'engine');

for (const token of [
  'runApertureCalibration',
  'apertureCalibrationPromiseRef',
  'createVolumeApertureCalibrationSample',
  'restoreSceneSessionSnapshot',
]) requireToken(viewport, token, 'viewport');

for (const token of [
  'Sweep 2 · 5 · 10 · 20 · 35 %',
  'VOLUME_APERTURE_STABILIZATION_PRESETS',
  'Appliquer la recommandation',
  'aperture-calibration-table',
  'volumeApertureCalibrationMatchesCurrentRuntime',
]) requireToken(panel, token, 'control panel');

for (const token of [
  'apertureCalibrationArtifact',
  'runApertureCalibration',
  '__FLAME_LAB_APERTURE_CALIBRATION_RESULT__',
  'downloadLatestApertureCalibration',
]) requireToken(app, token, 'app');

for (const token of [
  '.aperture-preset-row',
  '.aperture-calibration-card',
  '.aperture-calibration-table__row',
]) requireToken(styles, token, 'styles');

requireToken(report, 'schemaVersion: 25', 'runtime report schema');
requireToken(report, 'apertureCalibration:', 'runtime report calibration block');
requireToken(report, 'volumeApertureCalibrationMatchesCurrentRuntime', 'runtime report calibration staleness');
requireToken(report, 'faceTriangleClippingPrototypeAvailableButInactive', 'runtime report clipping caveat');

console.log('[aperture-calibration:check] presets, sweep, pressure oracle and inactive face-clipping prototype confirmed.');
