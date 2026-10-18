import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'vite';
import * as THREE from 'three/webgpu';

globalThis.ProgressEvent ??= class { constructor(type, options) { Object.assign(this, { type }, options); } };
const vite = await createServer({ root: process.cwd(), appType: 'custom', logLevel: 'silent',
  server: { middlewareMode: true, hmr: false } });
try {
  const load = path => vite.ssrLoadModule(`/src/${path}`);
  const { loadLocalGltfFiles } = await load('volume/LocalGltfAssetLoader.ts');
  const { inspectSurfaceEmitter, buildSelectedSurfaceTriangleSoup, buildAreaWeightedSurfaceSamples } = await load('volume/SurfaceEmitterSampler.ts');
  const { volumeEmitterSceneOps: ops } = await load('volume/engine/volumeEmitterSceneOps.ts');
  const { voxelizeTriangleSoup } = await load('volume/solidVoxelizer.ts');
  const { VOLUME_QUALITY_PROFILES } = await load('volume/quality.ts');
  const { SURFACE_SAMPLE_SEED } = await load('volume/volumeEngineConstants.ts');
  const { SCENE_LIBRARY_ASSETS } = await load('workbench/sceneLibraryAssets.ts');
  const { sceneLibraryEntry, createSceneLibrarySnapshot, activeSceneLibraryEntry, sceneLibraryPhase } = await load('workbench/sceneLibrary.ts');
  const { DEFAULT_VOLUME_CONTROLS } = await load('components/volumeControlConfig.ts');
  const { sanitizeVolumeDomain } = await load('volume/domain.ts');
  const { VolumeFireEngine } = await load('volume/VolumeFireEngine.ts');
  const meta = SCENE_LIBRARY_ASSETS.piece, bytes = await readFile(new URL(`../public/scene-library/${meta.fileName}`, import.meta.url));
  const file = new File([bytes], meta.fileName), loaded = await loadLocalGltfFiles([file]);
  const root = ops.normalizeImportedEmitter.call({ getImportedEmitterTargetSize: () => 2.4 }, loaded.root, 'Room fixture');
  const catalog = inspectSurfaceEmitter(root, { source: 'imported', name: 'Room fixture', fileNames: [file.name] });
  // Keep the historical collision fixture at its qualified geometry and domain.
  // New recipe framing has its own loader/voxel checks in test-recipe-world-size.
  const liveEntry = sceneLibraryEntry('piece');
  const fixtureEntry = { ...liveEntry, referenceScale: 1, look: { ...liveEntry.look, domainHeight: 8 } };
  const snapshot = createSceneLibrarySnapshot(fixtureEntry, DEFAULT_VOLUME_CONTROLS, 'safe', { id: 'room', files: [file] }, 'test');
  const stale = createSceneLibrarySnapshot(fixtureEntry, { ...DEFAULT_VOLUME_CONTROLS,
    collisionPushOut: 0, collisionDistanceBand: 48, collisionShellThickness: 4,
    collisionClosingIterations: 2, collisionMinimumFluidFraction: .35,
    collisionSmallCellStabilization: 'redistribute-rhs' }, 'safe', snapshot.assets[0], 'test');
  for (const key of ['collisionPushOut','collisionSlip','collisionDistanceBand','collisionShellThickness',
    'collisionClosingIterations','collisionMinimumFluidFraction','collisionSmallCellStabilization'])
    assert.equal(stale.document.controls[key], snapshot.document.controls[key], `preparation restores its qualified ${key} instead of inheriting earlier diagnostics`);
  const afterLow = createSceneLibrarySnapshot(fixtureEntry, { ...DEFAULT_VOLUME_CONTROLS,
    surfaceSampleCount: 512 }, 'safe', snapshot.assets[0], 'test');
  assert.equal(afterLow.document.emitters[0].settings.surfaceSampleCount, 2048,
    'repreparing the room restores its requested source budget after earlier low-profile defaults');
  const transform = snapshot.document.emitters[0].transform;
  root.position.fromArray(transform.position); root.scale.fromArray(transform.scale); root.updateMatrixWorld(true);
  const domain = sanitizeVolumeDomain(snapshot.document.controls);
  const minimum = new THREE.Vector3(domain.centerX - domain.width / 2, domain.centerY - domain.height / 2, domain.centerZ - domain.depth / 2);
  const maximum = new THREE.Vector3(domain.centerX + domain.width / 2, domain.centerY + domain.height / 2, domain.centerZ + domain.depth / 2);
  VolumeFireEngine.prototype.clampEmitterRecordToDomain.call({ domainBounds: new THREE.Box3(minimum, maximum),
    domainMinimum: minimum, domainMaximum: maximum, domainCorrection: new THREE.Vector3(),
    updateEmitterSpatialMetadata() {}, updateEmitterUniforms() {} }, { root, worldBounds: new THREE.Box3() });
  const ids = catalog.primitives.map(p => p.info.id);
  const soup = () => buildSelectedSurfaceTriangleSoup(catalog, ids, root.matrixWorld, 512).positions;
  const triangles = soup();
  const cut = catalog.primitives.filter(p => /_coupe/.test(p.info.meshName));
  assert.equal(cut.length, 4); assert.equal(meta.triangles, 216);
  assert.equal(cut.some(p => snapshot.document.emitters[0].selectedPrimitiveIds.includes(p.info.id)), false);
  const host = { controlsSnapshot: snapshot.document.controls, emitters: new Map([['room', { root, catalog }]]) };
  for (const show of [true, false, true, true]) {
    host.controlsSnapshot = { ...snapshot.document.controls, showEmitterMeshes: show, showEmitterWireframe: !show };
    ops.syncEmitterPresentation.call(host);
    assert.deepEqual(soup(), triangles, 'cutaway/objects/wireframe visibility never changes collision extraction');
    for (const p of cut) {
      assert.equal(p.mesh.material.opacity, 0); assert.equal(p.mesh.material.depthWrite, false);
    }
  }
  // Repeated show/hide also preserves ordinary authored translucent materials.
  const glass = new THREE.MeshStandardMaterial({ opacity: .35, transparent: true, depthWrite: false });
  const glassMesh = new THREE.Mesh(new THREE.BoxGeometry(), glass); root.add(glassMesh);
  for (const show of [true, false, true]) {
    host.controlsSnapshot.showEmitterMeshes = show; ops.syncEmitterPresentation.call(host);
  }
  assert.equal(glass.opacity, .35); assert.equal(glass.transparent, true); assert.equal(glass.depthWrite, false);
  const { WoodVfxPresentation } = await load('volume/woodVfxPresentation.ts');
  host.controlsSnapshot.showEmitterMeshes = false; ops.syncEmitterPresentation.call(host);
  const woodPresentation = new WoodVfxPresentation();
  const tone = woodPresentation.tone(glass, {}, false);
  assert.ok(tone, 'exercise the real wood presentation clone while its author material is hidden');
  const { setEmitterMaterialVisible } = await load('volume/emitterMaterialVisibility.ts');
  setEmitterMaterialVisible(tone.material, true);
  assert.equal(tone.material.opacity, .35); assert.equal(tone.material.depthWrite, false);
  tone.material.dispose(); woodPresentation.dispose();
  glassMesh.removeFromParent(); glassMesh.geometry.dispose(); glass.dispose();
  const request = { triangles, worldMinimum: minimum.toArray(), worldMaximum: maximum.toArray(),
    fillMode: 'closed', shellThickness: 0, closingIterations: 0, minimumComponentVoxels: 0,
    distanceBand: 12, faceApertureMode: 'sdf', maxCandidateTests: 250_000 };
  const results = [];
  function at(result, dims, point) {
    const cell = point.map((p, i) => Math.floor((p - request.worldMinimum[i])
      / (request.worldMaximum[i] - request.worldMinimum[i]) * dims[i]));
    return ((cell[2] * dims[1] + cell[1]) * dims[0] + cell[0]) * 4;
  }
  for (const quality of ['low', 'safe', 'balanced']) {
    const dimensions = VOLUME_QUALITY_PROFILES[quality].collisionGrid;
    const result = voxelizeTriangleSoup({ ...request, dimensions });
    const occupancy = point => result.packedField[at(result, dimensions, point)];
    assert.equal(occupancy([0, 2.4, 0]), 0, `${quality}: interior remains fluid`);
    assert.equal(occupancy([0, 4, 0]), 255, `${quality}: invisible ceiling remains solid`);
    assert.equal(occupancy([-3, 2.4, 0]), 255, `${quality}: left wall is solid`);
    assert.equal(occupancy([0, 2.4, -2.2]), 255, `${quality}: back wall is solid`);
    assert.equal(occupancy([-1.2, 2.4, 2.2]), 255, `${quality}: invisible facade remains solid`);
    assert.equal(occupancy([1.5, 2, 2.2]), 0, `${quality}: door is open`);
    assert.equal(occupancy([3, 2.7, 0]), 0, `${quality}: window is open`);
    assert.ok(result.metrics.candidateTests < 250_000);
    const source = buildAreaWeightedSurfaceSamples(catalog, snapshot.document.emitters[0].selectedPrimitiveIds, 2048, SURFACE_SAMPLE_SEED);
    const meanFluid = offset => {
      let total = 0;
      for (let i = 0; i < source.sampleCount; i++) {
        const point = new THREE.Vector3().fromArray(source.positions, i * 4).applyMatrix4(root.matrixWorld);
        const normal = new THREE.Vector3().fromArray(source.normals, i * 4).transformDirection(root.matrixWorld);
        point.addScaledVector(normal, offset);
        const c = point.toArray().map((p, axis) => (p - request.worldMinimum[axis])
          / (request.worldMaximum[axis] - request.worldMinimum[axis]) * dimensions[axis] - .5);
        let alpha = 0;
        for (let z = 0; z < 2; z++) for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
          const bits = [x, y, z];
          const coord = c.map((v, axis) => Math.max(0, Math.min(dimensions[axis] - 1, Math.floor(v) + bits[axis])));
          const weight = c.reduce((w, v, axis) => w * (bits[axis] ? v - Math.floor(v) : 1 - (v - Math.floor(v))), 1);
          alpha += weight * result.packedField[((coord[2] * dimensions[1] + coord[1]) * dimensions[0] + coord[0]) * 4 + 3] / 255;
        }
        total += 1 - alpha;
      }
      return total / source.sampleCount;
    };
    const previousMeanFluid = meanFluid(.12), recipeMeanFluid = meanFluid(snapshot.document.controls.surfaceNormalOffset);
    assert.ok(recipeMeanFluid > previousMeanFluid + .1,
      `${quality}: recipe surface points occupy more fluid than the old offset (CPU trilinear geometry probe, without jitter)`);
    results.push({ quality, dimensions, triangles: result.metrics.triangleCount,
      candidateTests: result.metrics.candidateTests, solidVoxels: result.metrics.solidVoxelCount,
      sourceMeanFluidAtDefaultOffset: previousMeanFluid, sourceMeanFluidAtRecipeOffset: recipeMeanFluid });
  }
  // A sealed room demonstrates the flood-fill failure mode; it must not be
  // confused with a valid recipe simply because its walls appear complete.
  const seals = new THREE.Group();
  for (const [size, pos] of [[[.16, 2.1, 2.2], [3, 2.07, 0]], [[1.2, 2.2, .16], [1.5, 1.22, 2.2]]]) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size)); mesh.position.set(pos[0], pos[1] + .8, pos[2]); seals.add(mesh);
  }
  const sealCatalog = inspectSurfaceEmitter(seals, { source: 'imported', name: 'Seals' });
  const sealSoup = buildSelectedSurfaceTriangleSoup(sealCatalog, sealCatalog.primitives.map(p => p.info.id), new THREE.Matrix4(), 512).positions;
  const sealed = voxelizeTriangleSoup({ ...request, dimensions: VOLUME_QUALITY_PROFILES.safe.collisionGrid,
    triangles: Float32Array.from([...triangles, ...sealSoup]) });
  assert.equal(sealed.packedField[at(sealed, VOLUME_QUALITY_PROFILES.safe.collisionGrid, [0, 2.4, 0])], 255,
    'closed flood-fill fills a fully sealed room: changing openings needs a different qualified fixture');
  const legacyBytes = await readFile(new URL('../public/scene-library/piece-v1.gltf', import.meta.url));
  assert.equal(createHash('sha256').update(legacyBytes).digest('hex'), '3c50133eeaa7177469a081ea7750460e06c1d1a0a6b99b93fe5cd9b46464c2bb');
  const oldEmitter = { id: 'scene-piece-v1', model: { source: 'imported', fileNames: ['piece-v1.gltf'] }, lifecycle: 'off', timelineIgniteTriggered: false };
  const legacy = activeSceneLibraryEntry({ emitters: [oldEmitter] });
  assert.equal(legacy.assetVersion, 1); assert.match(legacy.limitation, /sans plafond/);
  assert.equal(sceneLibraryPhase({ emitters: [oldEmitter] }, legacy), 'ready');

  // Exercise the real restore method with a pending boundary build, rather
  // than merely checking its source text or mocking the wrapper's behavior.
  let release, published = false, builds = 0;
  const pending = new Promise(resolve => { release = resolve; });
  const restoreHost = {
    controlsSnapshot: DEFAULT_VOLUME_CONTROLS, emitters: new Map(), emitterOrder: [],
    renderer: { computeAsync: async () => {} },
    assertAlive() {}, resetSceneInteractionFeedback() {}, clearEmitterScene() {}, applyDomainControls() {},
    repackEmitterSamples() {}, updateAllEmitterUniforms() {}, rebuildDragControls() {},
    applyControls(controls) { this.controlsSnapshot = controls; }, markCollisionDirty() { this.collisionStatus = 'dirty'; },
    restoreFieldSnapshot: async () => ({ mode: 'reset' }), updateTemporalUniforms() {},
    getEmitterSceneInfo: () => ({ emitters: [] }), emitEmitterInfo() { published = true; },
    async rebuildCollisionField() { builds++; await pending; this.collisionStatus = 'ready'; return {}; },
  };
  const empty = { ...snapshot, document: { ...snapshot.document, emitters: [], selectedEmitterId: null } };
  const restore = VolumeFireEngine.prototype.restoreSceneSessionSnapshot.call(restoreHost, empty, { announce: false });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(restoreHost.sceneRestoreDepth, 1, 'the real restore holds the simulation guard while waiting');
  assert.equal(builds, 1); assert.equal(published, false, 'no ready scene before collision build completes');
  release(); await restore; assert.equal(published, true);
  assert.equal(restoreHost.sceneRestoreDepth, 0);
  restoreHost.rebuildCollisionField = async () => null;
  await assert.rejects(VolumeFireEngine.prototype.restoreSceneSessionSnapshot.call(restoreHost, empty), /collision n’est pas prêt/);
  assert.equal(restoreHost.sceneRestoreDepth, 0, 'a failed build releases the guard in finally');
  empty.document.controls = { ...empty.document.controls, collisionsEnabled: false }; builds = 0;
  restoreHost.rebuildCollisionField = async () => { builds++; };
  await VolumeFireEngine.prototype.restoreSceneSessionSnapshot.call(restoreHost, empty, { announce: false });
  assert.equal(builds, 0, 'collision-off rollback retains the existing restore path');
  assert.equal(restoreHost.sceneRestoreDepth, 0);
  console.log('[room-confinement] PASS:', JSON.stringify(results), 'cutaway parity, author alpha, legacy asset, sealed-room guard and restore readiness. CPU geometry only; native GPU proof separate.');
  for (const group of [root, seals]) group.traverse(node => { node.geometry?.dispose(); node.material?.dispose(); });
} finally { await vite.close(); }
