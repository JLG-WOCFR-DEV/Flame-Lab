/** Actual import normalization plus document transform, not transform alone. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three/webgpu';
import { createServer } from 'vite';
globalThis.ProgressEvent ??= class { constructor(type, options) { Object.assign(this, { type }, options); } };
const vite = await createServer({ root: process.cwd(), appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const load = path => vite.ssrLoadModule(`/src/${path}`);
  const { DEFAULT_VOLUME_CONTROLS, VOLUME_PRESETS } = await load('components/volumeControlConfig.ts');
  const { VolumeFireEngine } = await load('volume/VolumeFireEngine.ts');
  const { volumeEmitterSceneOps: ops } = await load('volume/engine/volumeEmitterSceneOps.ts');
  const { loadLocalGltfFiles } = await load('volume/LocalGltfAssetLoader.ts');
  const { SCENE_LIBRARY, createSceneLibrarySnapshot } = await load('workbench/sceneLibrary.ts');
  const { SCENE_LIBRARY_ASSETS } = await load('workbench/sceneLibraryAssets.ts');
  const { sanitizeVolumeDomain } = await load('volume/domain.ts');
  const { EFFECT_LIBRARY, resolveEffectLibraryControls } = await load('workbench/effectLibrary.ts');
  const { createEffectRecipeScene } = await load('workbench/effectRecipeScene.ts');
  const { inspectSurfaceEmitter, buildSelectedSurfaceTriangleSoup } = await load('volume/SurfaceEmitterSampler.ts');
  const { voxelizeTriangleSoup } = await load('volume/solidVoxelizer.ts');
  const { VOLUME_QUALITY_PROFILES } = await load('volume/quality.ts');
  const model = async snapshot => {
    const d = sanitizeVolumeDomain(snapshot.document.controls), host = { volumeWorldSize: new THREE.Vector3(d.width, d.height, d.depth) };
    host.getImportedEmitterTargetSize = () => VolumeFireEngine.prototype.getImportedEmitterTargetSize.call(host);
    const loaded = await loadLocalGltfFiles(snapshot.assets[0].files);
    const root = ops.normalizeImportedEmitter.call(host, loaded.root, 'Size fixture');
    const t = snapshot.document.emitters[0].transform;
    root.position.fromArray(t.position); root.quaternion.fromArray(t.quaternion); root.scale.fromArray(t.scale); root.updateMatrixWorld(true);
    const minimum = new THREE.Vector3(d.centerX - d.width / 2, d.centerY - d.height / 2, d.centerZ - d.depth / 2);
    const maximum = new THREE.Vector3(d.centerX + d.width / 2, d.centerY + d.height / 2, d.centerZ + d.depth / 2);
    VolumeFireEngine.prototype.clampEmitterRecordToDomain.call({ domainBounds: new THREE.Box3(minimum, maximum),
      domainMinimum: minimum, domainMaximum: maximum, domainCorrection: new THREE.Vector3(),
      updateEmitterSpatialMetadata() {}, updateEmitterUniforms() {} }, { root, worldBounds: new THREE.Box3() });
    return { root, raw: loaded.root, minimum, maximum, size: new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3()).toArray() };
  };
  const close = (a, b) => a.forEach((x, i) => assert(Math.abs(x - b[i]) < 1e-8, `${a} != ${b}`));
  for (const entry of SCENE_LIBRARY) {
    const meta = SCENE_LIBRARY_ASSETS[entry.id], asset = { id: 'size-test', files: [new File([await readFile(`public/scene-library/${meta.fileName}`)], meta.fileName)] };
    const current = createSceneLibrarySnapshot(entry, DEFAULT_VOLUME_CONTROLS, 'safe', asset, 'test');
    const previous = createSceneLibrarySnapshot({ ...entry, referenceScale: 1, look: { ...entry.look, domainHeight: 8 } }, DEFAULT_VOLUME_CONTROLS, 'safe', asset, 'test');
    assert.equal(current.document.controls.domainHeight, 6);
    const a = await model(current), b = await model(previous);
    close(a.size, b.size.map(x => x * (entry.referenceScale ?? 1)));
    assert.deepEqual(current.document.emitters[0].settings, previous.document.emitters[0].settings);
    if (entry.floorFilmSource) {
      const catalog = inspectSurfaceEmitter(a.root, { source: 'imported', name: entry.label, fileNames: [meta.fileName] });
      const soup = buildSelectedSurfaceTriangleSoup(catalog, current.document.emitters[0].selectedPrimitiveIds, a.root.matrixWorld, 2000).positions;
      let low = Infinity, high = -Infinity;
      for (let i = 0; i < soup.length; i += 3) { low = Math.min(low, soup[i]); high = Math.max(high, soup[i]); }
      assert(Math.abs(high - low - entry.floorFilmSource.radiiXZ[0] * 2) < 1e-5,
        'The finite stock width matches the actual selected Nappe surface, rather than the whole decor');
    }
    if (entry.id === 'piece') {
      const catalog = inspectSurfaceEmitter(a.root, { source: 'imported', name: 'Current room' });
      const triangles = buildSelectedSurfaceTriangleSoup(catalog, catalog.primitives.map(p => p.info.id), a.root.matrixWorld, 512).positions;
      const map = new THREE.Matrix4().multiplyMatrices(a.raw.matrixWorld, b.raw.matrixWorld.clone().invert());
      for (const quality of ['low', 'safe', 'balanced']) {
        const dimensions = VOLUME_QUALITY_PROFILES[quality].collisionGrid;
        const result = voxelizeTriangleSoup({ triangles, dimensions, worldMinimum: a.minimum.toArray(), worldMaximum: a.maximum.toArray(),
          fillMode: 'closed', shellThickness: 0, closingIterations: 0, minimumComponentVoxels: 0,
          distanceBand: 12, faceApertureMode: 'sdf', maxCandidateTests: 250000 });
        const occupancy = point => {
          const v = new THREE.Vector3(...point).applyMatrix4(map).toArray();
          const cell = v.map((x, i) => Math.floor((x - a.minimum.getComponent(i)) / (a.maximum.getComponent(i) - a.minimum.getComponent(i)) * dimensions[i]));
          return result.packedField[((cell[2] * dimensions[1] + cell[1]) * dimensions[0] + cell[0]) * 4];
        };
        for (const [name, point, expected] of [
          ['interior', [0, 2.4, 0], 0], ['ceiling', [0, 4, 0], 255],
          ['left wall', [-3, 2.4, 0], 255], ['back wall', [0, 2.4, -2.2], 255],
          ['cutaway facade', [-1.2, 2.4, 2.2], 255], ['door', [1.5, 2, 2.2], 0], ['window', [3, 2.7, 0], 0],
        ]) assert.equal(occupancy(point), expected, `${quality}: current scaled ${name}`);
        assert(result.metrics.candidateTests < 250000);
      }
    }
  }
  const foyer = EFFECT_LIBRARY.find(e => e.id === 'foyer'), meta = SCENE_LIBRARY_ASSETS.bois;
  const asset = { id: 'foyer-size', files: [new File([await readFile(`public/scene-library/${meta.fileName}`)], meta.fileName)] };
  const controls = resolveEffectLibraryControls(foyer, { default: DEFAULT_VOLUME_CONTROLS, torche: VOLUME_PRESETS.Torche, fumee: VOLUME_PRESETS.Fumée });
  const actual = (await model(createEffectRecipeScene(foyer, controls, 'safe', asset, 'test'))).size;
  // This card's adopted frame is intentionally smaller than the guided wood
  // scene. Its retained logical scale alone never proved equal world sizes.
  assert(Math.abs(actual[0] - 3.6000001430511475) < 1e-8);
  console.log('[recipe-world-size] guided dimensions match authored scale (room1.05), source settings unchanged; adopted Foyer width3.6 verified through actual loader.');
} finally { await vite.close(); }
