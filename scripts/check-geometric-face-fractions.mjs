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

const geometry = read('src/volume/geometricFaceFractions.ts');
const contour = read('src/volume/geometricContourFaceFractions.ts');
const clipping = read('src/volume/geometricFaceClipping.ts');
const client = read('src/volume/GeometricFaceFractionClient.ts');
const worker = read('src/volume/geometricFaceFractions.worker.ts');
const engine = readVolumeEngineSources(read);
const viewport = read('src/components/VolumeFireViewport.tsx');
const panel = readVolumePanelSources(read);
const appShell = read('src/App.tsx');
const diagnosticsController = read('src/hooks/useVolumeDiagnosticsController.ts');
const testApi = read('src/hooks/useFlameLabTestApi.ts');
const app = [appShell, diagnosticsController, testApi].join('\n');
requireToken(appShell, 'useVolumeDiagnosticsController', 'App diagnostics shell import');
const env = read('src/vite-env.d.ts');
const report = read('src/diagnostics/exportVolumeReport.ts');

for (const token of [
  'plane-contour-even-odd-boolean-union-shared-face-v2',
  'buildGeometricFaceFractionField',
  'buildSdfFaceFractionFieldFromPackedSolid',
  'buildSharedFaceFractionFieldFromPackedApertures',
  'compareGeometricAndSdfFaceFractions',
  'compareGeometricAndCandidateFaceFractions',
  'reliableClosedManifoldReference',
  'nestedContourParity: true',
  'runtimeSolverIntegration: true',
  'coplanarBooleanUnion: true',
  'measurePolygonBooleanArea',
  'totalPolygonBooleanSegmentPairTests',
  'exactGeneralMeshBooleanUnion: false',
]) requireToken(geometry, token, `geometry ${token}`);

for (const token of [
  'plane-contour-even-odd-scanline-8x-v1',
  'buildGeometricContourFaceFractions',
  'closedLoopComponentCount',
  'openChainComponentCount',
  'oddScanlineCount',
  'reliable',
]) requireToken(contour, token, `contour solver ${token}`);

for (const token of [
  'clipPolygonToFaceRectangle',
  'intersectTriangleWithFaceRectangle',
  'polygonArea2D',
]) requireToken(clipping, token, `clipping ${token}`);

for (const token of [
  'class GeometricFaceFractionClient',
  "new URL('./geometricFaceFractions.worker.ts'",
  'cancel(',
  'buildGeometricFaceFractionField(fallbackRequest)',
]) requireToken(client, token, `client ${token}`);

for (const token of [
  'buildGeometricFaceFractionField(message.request)',
  'result.openX.buffer',
  'result.openY.buffer',
  'result.openZ.buffer',
]) requireToken(worker, token, `worker ${token}`);

for (const token of [
  'runGeometricApertureReference()',
  'lastCollisionTriangleSoup',
  'getLatestGeometricApertureReferenceReport()',
  "solverStillUsesSdfApertures: this.collisionMetrics.faceApertureMode === 'sdf'",
]) requireToken(engine, token, `engine ${token}`);

for (const token of [
  'runGeometricApertureReference:',
  'getLatestGeometricApertureReferenceReport:',
]) requireToken(viewport, token, `viewport ${token}`);

for (const token of [
  'Comparer actif / référence géométrique',
  'Référence géométrique',
  'downloadGeometricApertureReferenceReport',
  'geometricApertureReference: props.geometricApertureReport',
]) requireToken(panel, token, `panel ${token}`);

for (const token of [
  'runGeometricApertureReference',
  '__FLAME_LAB_GEOMETRIC_APERTURE_RESULT__',
  'flame-lab:geometric-aperture-reference-complete',
  'downloadLatestGeometricApertureReference',
  'apiVersion: 10 as const',
]) requireToken(app, token, `app ${token}`);

for (const token of [
  'apiVersion: 10;',
  'runGeometricApertureReference:',
  '__FLAME_LAB_GEOMETRIC_APERTURE_RESULT__',
]) requireToken(env, token, `window API ${token}`);

for (const token of [
  'schemaVersion: 25',
  'geometricApertureReference:',
  'geometricFaceFractionReferenceUsesSharedFaces: true',
  'geometricFaceFractionReferenceSolverIntegration: true',
  'geometricContourSolverMethod',
]) requireToken(report, token, `runtime report ${token}`);

const animationLoopIndex = engine.indexOf('setAnimationLoop');
const referenceMethodIndex = engine.indexOf('async runGeometricApertureReference()');
if (animationLoopIndex >= 0 && referenceMethodIndex >= 0) {
  const animationWindow = engine.slice(animationLoopIndex, Math.min(engine.length, animationLoopIndex + 16000));
  if (animationWindow.includes('runGeometricApertureReference(')) {
    failures.push('référence géométrique détectée dans la fenêtre de boucle d’animation');
  }
}

if (failures.length) {
  console.error('[geometric-faces:check] Échecs :');
  failures.forEach((failure) => console.error(`  - ${failure}`));
  process.exit(1);
}
console.log('[geometric-faces:check] shared-face contour reference, worker, UI, API and report integration confirmed.');
