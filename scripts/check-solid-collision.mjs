#!/usr/bin/env node
import { readVolumePanelSources } from './volume-panel-sources.mjs';
import { readAppShellSources } from './app-shell-sources.mjs';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readVolumeEngineSources } from './volume-engine-sources.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(root, path), 'utf8');
const engine = readVolumeEngineSources(read);
const voxelizer = read('src/volume/solidVoxelizer.ts');
const client = read('src/volume/SolidVoxelizerClient.ts');
const cache = read('src/volume/SolidVoxelizationCache.ts');
const worker = read('src/volume/solidVoxelizer.worker.ts');
const aperture = read('src/volume/cutCellAperture.ts');
const sharedApertures = read('src/volume/sharedFaceApertures.ts');
const contourApertures = read('src/volume/geometricContourFaceFractions.ts');
const cutCellVolumes = read('src/volume/geometricCutCellFractions.ts');
const sampler = read('src/volume/SurfaceEmitterSampler.ts');
const types = read('src/types.ts');
const panel = readVolumePanelSources(read);
const quality = read('src/volume/quality.ts');
const report = read('src/diagnostics/exportVolumeReport.ts');
const collisionDiagnostics = read('src/diagnostics/collisionBoundaryDiagnostics.ts');
const collisionDiagnosticsClient = read('src/diagnostics/CollisionDiagnosticsClient.ts');
const collisionDiagnosticsWorker = read('src/diagnostics/collisionDiagnostics.worker.ts');
const appEntry = read('src/App.tsx');
const appShell = readAppShellSources(read);
const diagnosticsController = read('src/hooks/useVolumeDiagnosticsController.ts');
const app = [appShell, diagnosticsController].join('\n');
if (!appEntry.includes('useVolumeDiagnosticsController')) {
  throw new Error('App must mount the diagnostics controller.');
}
const failures = [];

const requireToken = (source, token, label = token) => {
  if (!source.includes(token)) failures.push(`absent: ${label}`);
};

for (const token of [
  'triangleIntersectsUnitVoxel',
  'floodExterior',
  'buildOccupancy',
  'createSolidDistanceGeometry',
  'distanceTransform1D',
  'exactSquaredEuclideanDistance',
  'DEFAULT_MAX_CANDIDATE_TESTS = 80_000_000',
  'MAX_SOLID_TRIANGLES = 250_000',
  'MAX_SOLID_CLOSING_ITERATIONS = 2',
  'closeBinarySolidSurface',
  'filterSmallSolidComponents',
  'analyzeComponents',
  "fillMode: request.fillMode === 'closed'",
  'likelyOpenMesh',
  'leakRisk',
  'surfaceComponentCount',
  'removedComponentCount',
  'packed[packedOffset] = occupancy[index] !== 0 ? 255 : 0',
  'solidFraction',
  'packGeometry',
  "distanceMethod: DISTANCE_METHOD",
  'faceApertureMethod',
  'buildSharedSdfFaceApertureField',
  'buildGeometricSupersampledFaceApertureField',
  'buildGeometricContourFaceFractions',
  'buildGeometricContourSharedFaceApertureField',
  'buildGeometricCutCellFractionField',
  'buildGeometricCutCellSharedFaceApertureField',
  "sanitized.faceApertureMode === 'geometric-contour'",
  "sanitized.faceApertureMode === 'geometric-cutcell'",
  'packedApertures',
]) requireToken(voxelizer, token, `voxelizer ${token}`);


for (const token of [
  'buildSharedSdfFaceApertureField',
  'buildGeometricSupersampledFaceApertureField',
  'sdf-shared-positive-faces-rgba8',
  'geometric-supersampled-occupancy-2x',
  'plane-contour-even-odd-scanline-8x-v1',
  'buildGeometricContourSharedFaceApertureField',
  'buildGeometricCutCellSharedFaceApertureField',
  'createEmptySharedFaceApertureField',
  'negative face of a cell is read from the positive face',
]) requireToken(sharedApertures, token, `shared apertures ${token}`);


for (const token of [
  'GEOMETRIC_CONTOUR_FACE_METHOD',
  'buildGeometricContourFaceFractions',
  'intersectTriangleWithAxisPlane',
  'summarizeSegmentGraph',
  'rasterizePlaneContours',
  'Half-open interval avoids counting a contour vertex twice',
  'closedLoopComponentCount',
  'openChainComponentCount',
  'nonManifoldNodeCount',
  'oddScanlineCount',
]) requireToken(contourApertures, token, `contour apertures ${token}`);

for (const token of [
  'GEOMETRIC_CUT_CELL_METHOD',
  'clipTriangleToAxisAlignedBox',
  'buildGeometricFaceFractionField',
  'median3',
  'globalVolumeRelativeError',
  'fluidFractions',
]) requireToken(cutCellVolumes, token, `cut-cell volumes ${token}`);

for (const token of [
  'SDF_FACE_APERTURE_METHOD',
  'faceOpenFractionFromSignedDistance',
  'summarizeSdfFaceApertures',
  'apertureWeightedJacobiUpdate',
]) requireToken(aperture, token, `aperture ${token}`);

for (const token of [
  "new Worker(new URL('./solidVoxelizer.worker.ts', import.meta.url)",
  'transferredTriangles.buffer',
  'this.worker.terminate()',
  'voxelizeTriangleSoup(fallbackRequest)',
  'computeSolidVoxelizationCacheKey(request)',
  'cacheHit: true',
  'this.cache.set(cacheKey, result)',
]) requireToken(client, token, `worker client ${token}`);
for (const token of [
  'class SolidVoxelizationCache',
  'new Sha256()',
  'computeSolidVoxelizationCacheKey',
  'evictToBudget',
]) requireToken(cache, token, `solid cache ${token}`);
for (const token of ['DedicatedWorkerGlobalScope', '[result.packedField.buffer, result.packedGeometry.buffer, result.packedApertures.buffer]']) {
  requireToken(worker, token, `worker ${token}`);
}
for (const token of [
  'buildSelectedSurfaceTriangleSoup',
  'buildSelectedSurfaceTriangleSoupAsync',
  'yieldSurfaceExtraction',
  'rootWorldMatrix',
  'skippedDegenerateTriangles',
]) requireToken(sampler, token, `triangle soup ${token}`);

for (const token of [
  'new THREE.Data3DTexture(',
  "this.solidField.name = 'volume/solid-field-rgba8'",
  "this.solidGeometryField.name = 'volume/solid-geometry-rgba8'",
  "this.solidApertureField.name = 'volume/solid-apertures-rgba8'",
  'this.solidFieldNode = texture3D(this.solidField)',
  'this.solidGeometryFieldNode = texture3D(this.solidGeometryField)',
  'this.solidApertureFieldNode = texture3D(this.solidApertureField)',
  'sampleSolid(previousPosition)',
  'previousSignedDistance.lessThan(0)',
  'this.uCollisionPushOut',
  'inwardNormalSpeed',
  'sampleSharedPositiveFace',
  'sampleCollisionStencil',
  'this.solidApertureField.minFilter = THREE.LinearFilter',
  'faceUVW.sub(halfCollisionTexel)',
  'coordinate.x.add(1).div(this.gridX)',
  'apertureRight',
  'stabilizedFluid',
  'coefficientRight',
  'denominator.greaterThan(0.000001).and(centerFluid.greaterThan(0.001))',
  'axisOpen',
  "view === 'solid'",
  "view === 'solid-surface'",
  "view === 'solid-interior'",
  "view === 'solid-distance'",
  "view === 'solid-normal'",
  "view === 'solid-aperture'",
  "view === 'solid-volume'",
  'async buildCollisionTriangleSoup(this: VolumeEngineCoreHost, signal?: AbortSignal)',
  'collisionSourceMode',
  'collisionClosingIterations',
  'collisionMinimumComponentVoxels',
  'this.collisionCacheStats = result.cacheStats',
  'this.collisionCacheKey = result.cacheKey',
  'this.collisionCacheRestoreMilliseconds = result.cacheRestoreMilliseconds',
  'markCollisionDirty(',
  'async rebuildCollisionField(',
  "this.collisionStatus = 'building'",
  "this.collisionStatus = 'ready'",
  'this.solidField.image.data = this.solidFieldData',
  'this.solidGeometryField.image.data = this.solidGeometryData',
  'this.solidApertureField.image.data = this.solidApertureData',
  "!this.controlsSnapshot.collisionsEnabled",
  'this.solidVoxelizer?.dispose()',
  'runCollisionValidationSuite(',
  'captureCollisionDiagnosticInput()',
  'this.collisionDiagnostics.measure(diagnosticInput)',
  'summarizeCollisionRebuildSamples({',
  'this.collisionDiagnostics?.dispose()',
]) requireToken(engine, token, `engine ${token}`);

for (const token of [
  'collisionsEnabled: boolean',
  'collisionFillMode: VolumeSolidFillMode',
  "| 'solid'",
  "| 'solid-surface'",
  "| 'solid-interior'",
  "| 'solid-distance'",
  "| 'solid-normal'",
  "| 'solid-aperture'",
  "| 'solid-volume'",
  'collisionPushOut: number',
  'collisionMinimumFluidFraction: number',
  'collisionSourceMode: VolumeCollisionSourceMode',
  'collisionClosingIterations: number',
  'collisionMinimumComponentVoxels: number',
  'collisionStatus: VolumeCollisionStatus',
  'collisionCacheKey: string',
  'collisionCacheRestoreMilliseconds: number',
  'export interface VolumeCollisionBoundaryDiagnostics',
  'export interface VolumeCollisionRebuildStressReport',
  'export interface VolumeCollisionValidationReport',
]) requireToken(types, token, `types ${token}`);
for (const token of [
  'Solides et collisions',
  'Activer le champ solide',
  'Glissement tangentiel',
  'Répulsion solide',
  'Fraction fluide minimale',
  'faces partielles',
  'Fermeture des petits trous',
  'Filtre petites composantes',
  'Géométrie utilisée',
  'metrics.collisionSolidVoxelCount',
  'metrics.collisionCacheKey',
  'metrics.collisionCacheRestoreMilliseconds',
  'Contours géométriques · expérimental',
  'Faces + volumes cohérents · expérimental',
  'Validation ponctuelle des collisions',
  'Mesurer + 1 rebuild',
  'Valider ×10',
  'Stress ×50',
  'Exporter validation JSON',
]) requireToken(panel, token, `panel ${token}`);
for (const token of [
  "collisionCacheRestoreMilliseconds: 0",
  "collisionCacheKey: ''",
]) requireToken(app, token, `app ${token}`);

for (const token of [
  'COLLISION_FIELD_BYTES_PER_VOXEL = 12',
  'collisionGrid:',
  'estimatedCollisionFieldMiB',
]) requireToken(quality, token, `quality ${token}`);
for (const token of [
  'schemaVersion: 25',
  'collisionField:',
  "voxelizer: 'yielding main-thread triangle extraction plus CPU worker",
  'collisionDistanceIsNotEuclidean: false',
  'sdfBacktracePushOut: true',
  'pressureProjectionUsesVariableFaceApertures: true',
  'collisionFaceAperturesAreStoredExplicitlyAndShared: true',
  'collisionGeometricAperturesUseTwoTimesOccupancySupersampling',
  'collisionContourAperturesUseTrianglePlaneContours',
  'collisionContourAperturesUseEightRowScanlineQuadrature',
  'collisionGeometricCutCellUsesDivergenceTheoremCellVolumes',
  'cutCells: false',
  'morphologicalClosingIterations',
  'collisionCacheIsSessionLocalAndNonPersistent',
  'cacheRestoreMilliseconds',
  'key: metrics.collisionCacheKey',
  'collisionValidation:',
  'collisionValidationIsUserTriggeredOnly: true',
  'collisionValidationPerFrameReadback: false',
]) requireToken(report, token, `report ${token}`);

for (const token of [
  'computeCollisionBoundaryDiagnostics',
  'inwardNormalFluxEstimate',
  'penetrationSampleRatio',
  'smokeInsideSolidRatio',
  'divergenceInterfaceLInf',
  'summarizeCollisionRebuildSamples',
]) requireToken(collisionDiagnostics, token, `collision diagnostic ${token}`);
for (const token of [
  'SDF_FACE_APERTURE_METHOD',
  'faceOpenFractionFromSignedDistance',
  'summarizeSdfFaceApertures',
  'apertureWeightedJacobiUpdate',
]) requireToken(aperture, token, `aperture ${token}`);

for (const token of [
  "new Worker(new URL('./collisionDiagnostics.worker.ts', import.meta.url)",
  'computeCollisionBoundaryDiagnostics(fallbackInput)',
  'this.worker.terminate()',
]) requireToken(collisionDiagnosticsClient, token, `collision diagnostic client ${token}`);
for (const token of [
  'DedicatedWorkerGlobalScope',
  'computeCollisionBoundaryDiagnostics(input)',
]) requireToken(collisionDiagnosticsWorker, token, `collision diagnostic worker ${token}`);

if (/setAnimationLoop[\s\S]{0,5000}(mapAsync|copyTextureToBuffer)/.test(engine)) {
  failures.push('readback collision détecté dans la boucle animation');
}

if (engine.includes('sampleCollisionStencil(uvw)')) {
  failures.push('le stencil collision ne doit plus être indexé par la cellule collision nearest');
}
if (engine.includes('this.solidApertureField.minFilter = THREE.NearestFilter')) {
  failures.push('le champ d’apertures doit être interpolé linéairement entre grilles');
}

if (failures.length) {
  console.error('[solid:check] Échecs :');
  failures.forEach((failure) => console.error(`  - ${failure}`));
  process.exit(1);
}
console.log('[solid:check] voxelizer/cache, Euclidean SDF, shared face apertures, geometric 2×, contour and coherent cut-cell modes, plus collision validation contracts confirmed.');
