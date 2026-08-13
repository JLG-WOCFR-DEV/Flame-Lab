import { readVolumePanelSources } from './volume-panel-sources.mjs';
import fs from 'node:fs';
import { readVolumeEngineSources } from './volume-engine-sources.mjs';

function read(path) {
  return fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}

const sampling = read('src/volume/runtimeApertureSampling.ts');
const diagnostic = read('src/volume/smallCellGpuRhsDiagnostics.ts');
const redistribution = read('src/volume/smallCellGpuRhsRedistribution.ts');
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
const report = read('src/diagnostics/exportVolumeReport.ts');
const env = read('src/vite-env.d.ts');

for (const token of [
  'threejs-linear-rgba8-clamp-to-edge-cpu-mirror-v1',
  'samplePackedRgba8Linear',
  'buildRuntimeApertureGeometry',
  'outerDomainFacesAreOpen',
]) {
  if (!sampling.includes(token) && !diagnostic.includes(token)) {
    throw new Error(`runtime aperture diagnostic contract missing token: ${token}`);
  }
}

for (const token of [
  'dual-mode-rgba16f-runtime-rhs-conservation-pressure-residual-v1',
  'createSmallCellGpuRhsDiagnosticReport',
  'decodeRgba16fRedChannel',
  'gpuRelativeConservationError',
  'gpuVsCpuMirror',
  'pressureResidual',
  'perFrameReadback: false',
]) {
  if (!diagnostic.includes(token)) {
    throw new Error(`small-cell GPU diagnostic module missing token: ${token}`);
  }
}

for (const token of [
  'SmallCellGpuRhsGeometry',
  'redistributePressureRhsOneRingFromGeometry',
]) {
  if (!redistribution.includes(token)) {
    throw new Error(`generic CPU mirror missing token: ${token}`);
  }
}

for (const token of [
  'runSmallCellGpuRhsDiagnostic',
  'seedUnprojectedVelocityForDiagnostics',
  'boostDiagnosticRawRhs',
  'diagnostic-raw-rhs-boost',
  'Flame Lab diagnostic · sauvegarde pressureA',
  'copyTextureToTexture',
  'timedReadback(this.pressureB, `${label}-raw-rhs`)',
  'readbackCpuMilliseconds',
  'redistributeVsClampExtraPathCpuMilliseconds',
  'productionDivergenceDispatchCount',
  'this.uCollisionSmallCellRedistributionEnabled.value = enabled ? 1 : 0',
  'this.lastSmallCellGpuRhsDiagnosticReport',
]) {
  if (!engine.includes(token)) {
    throw new Error(`VolumeFireEngine diagnostic path missing token: ${token}`);
  }
}

for (const [source, token] of [
  [viewport, 'runSmallCellGpuRhsDiagnostic'],
  [app, 'flame-lab:small-cell-gpu-rhs-complete'],
  [app, 'apiVersion: 10 as const'],
  [panel, 'Valider le RHS GPU'],
  [panel, 'smallCellGpuRhsReport'],
  [report, 'schemaVersion: 25'],
  [report, 'smallCellGpuRhsDiagnostic'],
  [env, 'apiVersion: 10'],
  [env, '__FLAME_LAB_SMALL_CELL_GPU_RHS_RESULT__'],
]) {
  if (!source.includes(token)) {
    throw new Error(`integration contract missing token: ${token}`);
  }
}

if (/mapAsync\s*\(/.test(engine.slice(engine.indexOf('animate('), engine.indexOf('dispose(')))) {
  throw new Error('A per-frame mapAsync call appears in the animation section.');
}

console.log('[small-cell-gpu-diagnostic:check] runtime readback, CPU mirror, UI and report contracts verified.');
