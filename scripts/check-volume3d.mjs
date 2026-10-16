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
const lightingModel = read('src/volume/render/FlameVolumetricLightingModel.ts');
const viewport = read('src/components/VolumeFireViewport.tsx');
const quality = read('src/volume/quality.ts');
const panel = [
  readVolumePanelSources(read),
  read('src/components/volumeControlConfig.ts'),
].join('\n');
const app = [
  readAppShellSources(read),
  read('src/hooks/useVolumeSceneWorkspace.ts'),
].join('\n');
const runtime = read('src/gpu/createGpuRuntime.ts');
const report = read('src/diagnostics/exportVolumeReport.ts');
const types = read('src/types.ts');
const loader = read('src/volume/LocalGltfAssetLoader.ts');
const sampler = read('src/volume/SurfaceEmitterSampler.ts');
const source = [engine, lightingModel, viewport, quality, panel, app, runtime, report, types, loader, sampler].join('\n');
const failures = [];

function requireToken(haystack, token, label = token) {
  if (!haystack.includes(token)) failures.push(`élément Volume3D absent : ${label}`);
}

const frameReadbackSource = [viewport, quality, panel, app, runtime, report, types, loader, sampler].join('\n');
for (const forbidden of ['mapAsync(', 'readPixels(', 'copyTextureToBuffer(', 'getImageData(']) {
  if (frameReadbackSource.includes(forbidden)) {
    failures.push(`readback applicatif direct interdit hors migration explicite : ${forbidden}`);
  }
}
for (const token of [
  'async captureFieldSnapshot()',
  'this.snapshotCaptureInProgress = true',
  'encoder.copyTextureToBuffer(',
  'await buffer.mapAsync(',
]) requireToken(engine, token, `readback ponctuel ${token}`);

for (const token of [
  'a5000018b4959053493463d3da197a41a141271e',
  'new THREE.WebGPURenderer({',
  'device: this.device',
  'trackTimestamp: this.capabilities.timestampQuery',
  'rendererDevice !== this.device',
  'new THREE.Storage3DTexture',
  'THREE.HalfFloatType',
  'THREE.RedFormat',
  'THREE.FloatType',
  'THREE.NearestFilter',
  'new THREE.VolumeNodeMaterial()',
  'flameFireRamp',
  'tslFn(([temperature, endColor, midColor, startColor]: TslNode[])',
  "{ name: 'endColor', type: 'vec3' }",
  'flamePhaseFunction',
  // Scattering must NOT use setLayout when closing over engine uniforms.
  'material.scatteringNode = tslFn',
  'material.scatteringEmissiveNode = tslFn',
  'material.flameSampleNode = tslFn',
  'SAFE_SPATIAL_JITTER',
  'stableNoise.mul(SAFE_SPATIAL_JITTER)',
  '0x6e5a44',
  'domainGrid.renderOrder = -1',
  'FIRE_TEMPERATURE_SOFT_KNEE',
  '.div(temperaturePositive.add(FIRE_TEMPERATURE_SOFT_KNEE))',
  'FIRE_FOOT_FLOOR_GAIN',
  '.mul(footGain).add(fuelFilm)',
  'vec3(density).mul(scatterFootGain)',
  'flameSootAlbedoNode(look, volumeSample.z, host.uSootStrength)',
  'FIRE_FOOT_INTENSITY_START',
  'FIRE_TONGUE_MEET',
  'max(crushed, shoulder)',
  'SMOKE_COLUMN_FLOOR_GAIN',
  'density.mul(smokeGain).add(film)',
  'flamePointLightLocalY',
  'FLOOR_FILM_BURN_ALBEDO',
  'new THREE.RenderPipeline(host.renderer)',
  'gaussianBlur(',
  'bloom(',
  'new DragControls([record.root]',
  'this.dragControls.transformGroup = true',
  'SIMULATION_STEP = 1 / 120',
  "setName('volume/advect-flame')",
  "setName('volume/finalize-flame')",
  "setName('volume/shred-flame')",
  "setName('volume/flame-expansion-rhs')",
  'host.uFlameShredding = uniform(0)',
  'host.uFlameActiveBox = uniform(0)',
  "view === 'flame'",
  "view === 'vorticity'",
  'host.uFlameSmoke = uniform(0)',
  'host.uFlameHeatTarget = uniform(0)',
  'host.uFlameHeatStrength = uniform(0)',
  'host.uFlameExpansion = uniform(0)',
  'MAX_SIMULATION_STEPS = 4',
  'CATCH_UP_HITCH_SECONDS = 1 / 48',
  'CATCH_UP_HITCH_SUBSTEPS = 2',
  'hybridSubstepCapForProfile(this.profile, MAX_SIMULATION_STEPS)',
  'this.profile.studioFloorFilm',
  'this.profile.environmentIbl',
  'allowsInteractionParticles',
  'floorStainPlateScale',
  'FLOOR_STAIN_ALBEDO_RESOLUTION',
  'puddleFuel',
  'igniteFloorFuel',
  'snapshotFloorStain',
  'visualFloorStain',
  'catchUpSubstepLimit(',
  'catchUpAccumulatorSeconds(',
  'GPU_TIMESTAMP_RESOLVE_INTERVAL_MS = 250',
  'DEFAULT_VOLUME_CAMERA',
  'VolumeCameraNavigator',
  'simulationQuality:',
  'record.emitPass.count = record.allocatedSampleCount',
  'emissionBatch.push(record.emitPass)',
  'interactionPending ? this.interactionResolvePass : this.resolveEmissionPass',
  'if (interactionPending) this.consumeInteractionCapsules()',
  'createInteractionParticlePoolModel()',
  'new THREE.InstancedMesh(geometry, material, pool.capacity)',
  'mesh.count = pool.count',
  'mesh.visible = pool.count > 0',
  'prepareInteractiveMaterials(',
  'await this.renderer.compileAsync(mesh, this.camera, this.scene)',
  'this.renderer.compute(this.interactionResolvePass, 0)',
  'this.updateInteractionParticles(',
  'controls.paused ? 0 : delta * Math.max(0, controls.simulationSpeed)',
  'tagTimestampedComputeGroup(',
  'GPU_COMPUTE_GROUP_IDS.simulation',
  'GPU_COMPUTE_GROUP_IDS.occupancy',
  'buildGpuPassProfileReport(',
  'aggregateGpuPassProfileSamples(',
  'this.renderer.compute(computeBatch)',
  'async prewarmRenderPipeline()',
  "await measureVolumeInitialization(this.quality, 'render-compile', () => this.renderer.compileAsync(this.renderScene ?? this.scene, this.camera))",
  'await this.device.queue.onSubmittedWorkDone()',
  'selectHybridGpuTimingSignal({',
  'computeP95Ms: percentile(this.gpuComputeSamples, 0.95)',
  'renderP95Ms: percentile(this.gpuRenderSamples, 0.95)',
  '{ resolutionScale: 0.85 }',
  'host.bloomPass.setResolutionScale(0.25)',
  'timeMilliseconds - this.lastPausedRenderTime < 1000 / 30',
  'Math.round(next.effectiveRaySteps * 0.5)',
  'quantizeHybridRenderScale(',
  'this.curlNoiseDirty',
  "setName('volume/clear-primary')",
  "setName('volume/clear-pressure')",
  "setName('volume/clear-emission-accumulator')",
  'reset({ rewindTimeline = true } = {})',
  'frameCpuP95Ms',
  'droppedSimulationSeconds',
  'overloadFrames',
  'estimatedWorkingSetMiB',
  'createDiagnosticOutputNode(host: VolumeRenderHost, view: VolumeDebugView, axis: VolumeSliceAxis, showGrid: boolean)',
  'select(diagnosticInside(collisionUVW)',
  'getDiagnosticUVW(host: VolumeRenderHost, axis: VolumeSliceAxis)',
  "view === 'density'",
  "view === 'temperature'",
  "view === 'age'",
  "view === 'velocity'",
  "view === 'pressure'",
  "view === 'divergence'",
  "view === 'solid'",
  "view === 'solid-surface'",
  "view === 'solid-interior'",
  "view === 'solid-distance'",
  "view === 'solid-normal'",
  "view === 'solid-aperture'",
  "this.solidApertureField.name = 'volume/solid-apertures-rgba8'",
  'sampleSharedPositiveFace',
  'sampleCollisionStencil',
  'this.solidApertureField.minFilter = THREE.LinearFilter',
  'screenUV',
  'resolveTimestampsAsync(THREE.TimestampQuery.COMPUTE)',
  'resolveTimestampsAsync(THREE.TimestampQuery.RENDER)',
  'this.gpuTimingGeneration',
  'generation !== this.gpuTimingGeneration',
  'gpuComputeP95Ms',
  'gpuRenderP95Ms',
  'async captureFrame(',
  'async captureHighQualityFrameBlob(',
  'async captureLookComparisonBlobPair(',
  'this.lookComparisonCaptureInProgress',
  "this.hybridPolicyOverride = 'capture'",
  'this.deterministicFrameCaptureInProgress = true',
  'this.uRenderFrameIndex.value = options.seed',
  'this.canvas.toBlob',
  'Math.exp(-delta * 4)',
  'async importEmitterFiles(this: VolumeEngineCoreHost, files: File[], options: VolumeImportEmitterOptions = {})',
  'addTeapotEmitter(',
  'addGroundFlameEmitter(',
  'createGroundFlameModel',
  'ground-flame',
  'RoomEnvironment',
  'PMREMGenerator',
  'this.scene.environment',
  'setEmitterSelection(this: VolumeEngineCoreHost, emitterId: string, selectedPrimitiveIds: string[])',
  'buildAreaWeightedSurfaceSamples(',
  'MAX_EMISSION_SURFACE_AREA = 256',
  'MAX_EMISSION_MOVEMENT_FACTOR = 16',
  'this.uVolumeWorldSize = uniform(this.volumeWorldSize.clone())',
  'this.uInverseCellSize = uniform(this.inverseCellSize.clone())',
  'this.uPressureDenominator = uniform(this.pressureDenominator)',
  'rightFlux.sub(leftFlux).mul(this.uInverseCellSize.x)',
  'coefficientRight = apertureRight.mul(this.uInverseCellSizeSquared.x)',
  'this.uCollisionMinimumFluidFraction',
  'this.domainPressureDirty',
  'this.domainBoundsHelper',
  'processEmitterTimeline(this: VolumeEngineCoreHost, controls: VolumeControls, nextTime: number)',
  'getEmitterLifecycleRuntime(this: VolumeEngineCoreHost, record: VolumeEmitterRecord)',
  'applyEmitterLifecycleRuntime(this: VolumeEngineCoreHost, record: VolumeEmitterRecord, runtime: EmitterLifecycleRuntime)',
  'encodeSimulationStep(this: VolumeEngineCoreHost, controls: VolumeControls): number',
  'attachVolumeSimulationStepOps(VolumeFireEngineImpl)',
  'beginIgnition(this.getEmitterLifecycleRuntime(record))',
]) requireToken(engine, token);

requireToken(
  lightingModel,
  'maximumTransmittance.lessThan(0.005)',
  'arrêt anticipé du raymarch opaque à 0,5 %',
);

const postKeyMatch = /rebuildPostProcessing[\s\S]*?const postKey = \[([\s\S]*?)\]\.join\('\|'\);/.exec(engine);
if (!postKeyMatch) {
  failures.push('clé structurelle du post-traitement introuvable');
} else {
  for (const parameter of ['bloomStrength', 'bloomRadius', 'bloomThreshold']) {
    if (postKeyMatch[1].includes(parameter)) {
      failures.push(`le slider ${parameter} ne doit pas reconstruire le graphe de post-traitement`);
    }
  }
}

for (const passName of [
  'volume/clear-primary',
  'volume/clear-pressure',
  'volume/clear-emission-accumulator',
  'volume/compute-curl-noise',
  'volume/advect-velocity',
  'volume/divergence-raw',
  'volume/divergence-finalize',
  'volume/jacobi-ab',
  'volume/jacobi-ba',
  'volume/project',
  'volume/advect-dye',
  'volume/maccormack-correct-dye',
  'volume/maccormack-commit-dye',
  'volume/vorticity-confine',
  'volume/vorticity-commit',
  'volume/emit-surface/',
  'volume/resolve-surface-emission',
  'volume/resolve-emission-with-local-vfx',
]) requireToken(engine, passName, `famille de passe ${passName}`);

for (const obsolete of ['volume/emit-teapot', 'teapotVerticesBuffer', 'activeEmitterRoot']) {
  if (engine.includes(obsolete)) failures.push(`ancien contrat Volume3D encore présent : ${obsolete}`);
}

for (const name of [
  'volume/velocity-a', 'volume/velocity-b', 'volume/dye-a', 'volume/dye-b',
  'volume/dye-maccormack',
  'volume/divergence', 'volume/pressure-a', 'volume/pressure-b', 'volume/curl-noise',
]) requireToken(engine, name, `texture ${name}`);

for (const token of [
  'new DisposableScope()',
  'assertVolumeProfileSupported(device.limits, profile)',
  'shouldPreferLowQuality',
  'onPreferLowQuality',
  'allowFallbackLowQuality',
  'adapterDescription: capabilities.adapterDescription',
  'Machine limitée détectée',
  'waitForPendingGpuTiming',
  'deviceToDestroy.destroy()',
  'Avertissement WebGPU (runtime conservé)',
  'engine.applyControls(controlsRef.current)',
  'engine.reset({ rewindTimeline: true })',
  'engine.captureHighQualityFrame(controlsRef.current)',
  'engine.importEmitterFiles(command.files, { assetId: command.assetId })',
  'engine.addTeapotEmitter({ select: true })',
  'engine.setEmitterSelection(command.emitterId, command.primitiveIds)',
  '}, [quality, notifyInitialization, notifyRendered])',
  '}, [captureToken])',
  '}, [emitterCommand])',
]) requireToken(viewport, token);

for (const token of [
  'VOLUME_STORAGE_TEXTURE_COUNT = 12',
  "VOLUME_SCALAR_STORAGE_FORMAT = 'r32float'",
  'VOLUME_SCALAR_BYTES_PER_VOXEL = 4',
  'COLLISION_FIELD_BYTES_PER_VOXEL = 12',
  'estimatedCollisionFieldMiB',
  'EMISSION_ACCUMULATOR_BYTES_PER_VOXEL = 8',
  'SURFACE_SAMPLE_BYTES = 32',
  'VOLUME_INTERACTIVE_QUALITY',
  'VOLUME_VALIDATION_QUALITY',
  'VOLUME_SURVIVAL_QUALITY',
  'Économe · survie',
  'LOW_RENDER',
  'studioFloorFilm',
  'environmentIbl',
  'interactionParticles',
  'shouldPreferLowQuality',
  'describesSoftwareWebGpuAdapter',
  '[40, 40, 80]',
  'Performance · 60 Hz',
  'Équilibré · qualité',
  'Référence · fidélité',
  'Cinéma · max',
  '[64, 64, 128]',
  '[80, 80, 160]',
  '[100, 100, 200]',
  '[128, 128, 256]',
  'maxTextureDimension3D',
  'defaultSurfaceSamples',
  'maxSurfaceSamples',
  'roleHint',
  'defaultDenoise',
  'defaultBloom',
  'defaultSharpen',
  'defaultSharpenAmount',
  'maxPixelRatio',
  'shadowMapSize',
  'shadowsEnabled',
  'cheapVolumeSampling',
  'INTERACTIVE_RENDER',
  'hybridSubstepCapForProfile',
]) requireToken(quality, token);

for (const token of [
  'Flamme',
  'VolumeSelectionInspector',
  'Allumer',
  'dialkit',
  'estimatedWorkingSetMiB',
  'Diagnostics du volume',
  'Densité de fumée',
  'Plan de coupe',
  'Gain diagnostique',
  'Budget GPU partagé',
  'Rapport JSON',
  'Capture PNG',
  'Importer GLB / GLTF…',
  'Ajouter la fixture 2 / 126 triangles',
  'Surfaces combustibles',
  'Débit par unité d’aire',
  'Domaine de simulation',
  'Ajuster à l’émetteur sélectionné',
  'Cellule monde',
  'Timeline d’allumage',
  'Solides et collisions',
  'Géométrie utilisée',
  'Fermeture des petits trous',
  'Filtre petites composantes',
]) requireToken(panel, token);

for (const token of [
  'maxTextureDimension3D', 'timestampQuery', 'shaderF16',
  'adapterVendor', 'adapterArchitecture', 'readAdapterInfo',
  "featureEnabled(adapter.features, 'timestamp-query')",
  "requiredFeatures: ['timestamp-query']", 'requiredFeatures: []',
  'advertises the feature but rejects the request',
  'capabilities: createCapabilitySnapshot(device, adapter)',
]) requireToken(runtime, token, `capability snapshot ${token}`);

for (const token of [
  'schemaVersion: 25',
  'version: FLAME_LAB_VERSION',
  "metrics.gpuTimingStatus !== 'active'",
  "metrics.gpuTimingStatus === 'active'",
  'perFrameGpuReadback: false',
  'memoryIsEstimated: true',
  'diagnosticSlice:',
  'sharedSurfaceSampleBuffer: true',
  'oneSharedAtomicAccumulator: true',
  'meshoptSupported: true',
  'dracoSupported: false',
  "pressureProjection: 'anisotropic finite differences using world-space cell metrics'",
  'interactiveDomainResizeIsNotConservative: true',
  'sourceGeometryMode: controls.collisionSourceMode',
  "algorithm: 'SHA-256 request key plus in-memory LRU'",
]) requireToken(report, token, `runtime report ${token}`);

for (const token of [
  "useState<BackendMode>('volume3d')", "actions.changeBackend('planar2d')", "actions.changeBackend('volume3d')",
  '<VolumeFireViewport', 'emitterCommand={state.emitterCommand}',
  'onEmitterInfo={actions.setEmitterScene}', 'captureToken={volumeCaptureToken}',
  'requestRegressionFixture', 'surface-emitter-regression.gltf',
  'fitVolumeDomainToEmitterBounds(boundsSize, boundsCenter)',
  'onDomainChange: workspaceScene.applyDomain', '<FlameViewport',
]) requireToken(app, token);

for (const token of [
  "export type VolumeDebugView =", "| 'density'", "| 'temperature'", "| 'pressure'", "| 'solid-surface'", "| 'solid-interior'", "| 'solid-normal'",
  "export type VolumeSliceAxis = 'xy' | 'xz' | 'yz'",
  'gpuTimingStatus: GpuTimingStatus',
  "export type VolumeEmitterSource = VolumeBuiltinEmitterShape | 'imported'",
  "export type VolumeBuiltinEmitterShape =",
  "| 'ground-flame'",
  "| 'sphere'",
  "| 'torus'",
  'export interface VolumeEmitterSceneInfo',
  'surfaceSampleCount: number', 'emissionAccumulatorMiB: number',
  'domainWorldSize: readonly [number, number, number]',
  'cellWorldSize: readonly [number, number, number]',
  'combinedEmitterBoundsSize: readonly [number, number, number]',
]) requireToken(types, token);

for (const token of [
  'GLTFLoader', 'MeshoptDecoder', 'parseAsync(data', 'Ressource réseau bloquée',
  'Ressource glTF locale introuvable', 'MAX_LOCAL_IMPORT_FILES = 256',
  'MAX_LOCAL_IMPORT_BYTES = 256 * 1024 * 1024',
]) requireToken(loader, token);

for (const token of [
  'inspectSurfaceEmitter', 'buildAreaWeightedSurfaceSamples', 'relativeMatrix',
  'Math.sqrt(random())', 'MAX_SURFACE_TRIANGLES = 500_000',
  'MAX_SURFACE_OBJECTS = 10_000', 'MAX_SURFACE_PRIMITIVES = 2_048',
]) requireToken(sampler, token);

const volumeOwnedSource = [engine, viewport, quality, panel, app, report, loader, sampler].join('\n');
if ((volumeOwnedSource.match(/requestDevice\s*\(/g) ?? []).length !== 0) {
  failures.push('Volume3D ne doit pas demander un second GPUDevice ; il doit réutiliser createGpuRuntime.');
}

if (engine.includes('sampleCollisionStencil(uvw)')) {
  failures.push('Volume3D doit reconstruire les apertures aux coordonnées physiques des faces de simulation.');
}
if (engine.includes('this.solidApertureField.minFilter = THREE.NearestFilter')) {
  failures.push('Volume3D ne doit pas appliquer un bloc nearest de cellule collision aux faces de simulation.');
}

if (failures.length > 0) {
  console.error('[volume:check] Échecs :');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('[volume:check] dual backend, 6 volumes RGBA16F + 6 scalaires r32float (pression/divergence/flamme), compute TSL, multi-émetteurs, domaine anisotrope, diagnostics et profiling confirmés.');
