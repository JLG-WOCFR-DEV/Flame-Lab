import { readFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

const sourceFiles = walk(resolve(root, 'src')).filter((path) =>
  ['.ts', '.tsx'].includes(extname(path)),
);
const runtimePath = resolve(root, 'src/gpu/createGpuRuntime.ts');
const runtimeSource = readFileSync(runtimePath, 'utf8');
const nonRuntimeSource = sourceFiles
  .filter((path) => path !== runtimePath)
  .map((path) => readFileSync(path, 'utf8'))
  .join('\n');
const source = sourceFiles.map((path) => readFileSync(path, 'utf8')).join('\n');
const volumeEnginePath = resolve(root, 'src/volume/VolumeFireEngine.ts');
const volumeEngineSource = readFileSync(volumeEnginePath, 'utf8');
const planarTimestampPath = resolve(root, 'src/diagnostics/planarGpuTimestampSampler.ts');
const planarTimestampSource = readFileSync(planarTimestampPath, 'utf8');
const lookPixelComparePath = resolve(root, 'src/diagnostics/lookImagePixelCompare.ts');
const lookPixelCompareSource = readFileSync(lookPixelComparePath, 'utf8');
const frameCriticalSource = sourceFiles
  .filter((path) => (
    path !== volumeEnginePath
    && path !== planarTimestampPath
    && path !== lookPixelComparePath
  ))
  .map((path) => readFileSync(path, 'utf8'))
  .join('\n');
const solver = readFileSync(
  resolve(root, 'src/simulation/FlameMacSolver.ts'),
  'utf8',
);
const pressure = readFileSync(
  resolve(root, 'src/simulation/GpuMultigridPressureSolver.ts'),
  'utf8',
);
const cfl = readFileSync(
  resolve(root, 'src/simulation/GpuCflController.ts'),
  'utf8',
);
const viewport = readFileSync(
  resolve(root, 'src/components/FlameViewport.tsx'),
  'utf8',
);
const failures = [];
if (!lookPixelCompareSource.includes('Never call from the frame loop')) {
  failures.push('lookImagePixelCompare doit rester hors boucle par frame');
}

for (const forbidden of [
  'mapAsync(',
  'readPixels(',
  'copyTextureToBuffer(',
  'getImageData(',
]) {
  if (frameCriticalSource.includes(forbidden)) {
    failures.push(`readback direct interdit hors migration explicite : ${forbidden}`);
  }
}

const migrationReadbackContracts = [
  'async readNativeTexture3D(',
  'async captureFieldSnapshot(',
  'this.snapshotCaptureInProgress = true',
  'await this.device.queue.onSubmittedWorkDone()',
  'encoder.copyTextureToBuffer(',
  'await buffer.mapAsync(',
];
for (const token of migrationReadbackContracts) {
  if (!volumeEngineSource.includes(token)) {
    failures.push(`contrat de readback ponctuel manquant : ${token}`);
  }
}
if ((volumeEngineSource.match(/copyTextureToBuffer\s*\(/g) ?? []).length !== 1) {
  failures.push('VolumeFireEngine doit contenir un seul chemin de copyTextureToBuffer ponctuel');
}
if ((volumeEngineSource.match(/\.mapAsync\s*\(/g) ?? []).length !== 1) {
  failures.push('VolumeFireEngine doit contenir un seul chemin de mapAsync ponctuel');
}

for (const token of [
  'DEFAULT_CAPTURE_INTERVAL_MS = 500',
  '!this.canCapture || now < this.nextCaptureAt',
  'resolveQuerySet(this.querySet',
  'this.readBuffer.mapAsync(GPUMapMode.READ',
  'if (this.pendingPromise)',
]) {
  if (!planarTimestampSource.includes(token)) {
    failures.push(`contrat timestamp Planar2D basse fréquence manquant : ${token}`);
  }
}
if ((planarTimestampSource.match(/\.mapAsync\s*\(/g) ?? []).length !== 1) {
  failures.push('le sampler timestamp Planar2D doit contenir un seul chemin de mapAsync borné');
}

const runtimeRequestDeviceCalls = (runtimeSource.match(/requestDevice\s*\(/g) ?? []).length;
if (nonRuntimeSource.match(/requestDevice\s*\(/)) {
  failures.push('requestDevice() doit rester centralisé dans createGpuRuntime.ts');
}
if (runtimeRequestDeviceCalls < 1 || runtimeRequestDeviceCalls > 3) {
  failures.push('createGpuRuntime.ts doit créer un seul device actif, avec au plus un fallback optionnel');
}
for (const token of [
  'let device: GPUDevice',
  'timestampQueryAdvertised',
  'requiredFeatures: []',
  'capabilities: createCapabilitySnapshot(device, adapter)',
]) {
  if (!runtimeSource.includes(token)) {
    failures.push(`contrat GPUDevice/fallback incomplet : ${token}`);
  }
}

for (const token of [
  "width + 1",
  "height + 1",
  "'flame/mac/u'",
  "'flame/mac/v'",
  'GpuCflController',
  'GpuMultigridPressureSolver',
  'uForward',
  'uBackward',
  'scalarForward',
  'scalarBackward',
  'encodeObstacleUpdateIfNeeded',
  'encodeCompose',
  'runFrame',
  'PLANAR_UNIFORM_SLOT_STRIDE',
  'dynamicOffset: true',
]) {
  if (!solver.includes(token)) failures.push(`solveur MAC incomplet : ${token}`);
}

for (const token of [
  'encodeSolve',
  'encodeSmooth',
  'pressure-restrict',
  'pressure-prolong',
  'coarseSmooth',
  'levelCount',
]) {
  if (!pressure.includes(token)) failures.push(`multigrille incomplet : ${token}`);
}

for (const token of [
  'Math.ceil(width / 4)',
  'maximumView',
  'reduceMac',
  'reductionBindGroups',
  'encode(encoder: GPUCommandEncoder',
]) {
  if (!cfl.includes(token)) failures.push(`réduction CFL incomplète : ${token}`);
}

for (const token of [
  'new THREE.ExternalTexture(displayTarget.texture)',
  'copySolverOutputToDisplay',
  'renderer.backend',
  'rendererDevice !== device',
  'FIXED_TIME_STEP',
  'MAX_SUBSTEPS',
  'pressureLevelCount',
  'cflReductionLevelCount',
  'runFrame',
  'onSubmittedWorkDone',
]) {
  if (!viewport.includes(token)) failures.push(`interop/boucle absente : ${token}`);
}

if (!source.includes("'unfilterable-float'")) {
  failures.push('les champs R32F doivent utiliser des bindings non filtrables');
}
if (!source.includes('ExternalTexture')) {
  failures.push('interop ExternalTexture (display stable) absente');
}
if (!/device\.destroy\(\)|owned\.destroy\(\)/.test(source)) {
  failures.push('destruction explicite du GPUDevice absente');
}
if (!source.includes('new DisposableScope()')) {
  failures.push('scope de lifecycle asynchrone absent');
}

if (failures.length > 0) {
  console.error('[architecture:check] Échecs :');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  '[architecture:check] GPUDevice actif unique (fallback timestamp optionnel centralisé), lifecycle async, MAC/BFECC/multigrille/CFL/SDF, ExternalTexture, absence de readback par frame, readback explicite de migration et timestamps Planar basse fréquence confirmés.',
);
