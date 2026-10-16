import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { createServer } from 'vite';
const vite = await createServer({ root: new URL('..', import.meta.url).pathname,
  appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const { volumeEmitterSceneOps: ops } = await vite.ssrLoadModule('/src/volume/engine/volumeEmitterSceneOps.ts');
  const { flamePointLightLocalY, FLAME_POINT_LIGHT_MIN_LOCAL_Y, FLAME_POINT_LIGHT_METHOD } = await vite.ssrLoadModule('/src/volume/flamePointLight.ts');
  assert.equal(FLAME_POINT_LIGHT_METHOD, 'floor-clearance-v1');
  assert.equal(flamePointLightLocalY(0), FLAME_POINT_LIGHT_MIN_LOCAL_Y);
  assert.equal(flamePointLightLocalY(Number.NaN), FLAME_POINT_LIGHT_MIN_LOCAL_Y);
  assert.ok(flamePointLightLocalY(2.4) > FLAME_POINT_LIGHT_MIN_LOCAL_Y);
  const make = (id, source) => {
    const root = new THREE.Group();
    const material = new THREE.MeshStandardMaterial();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1,1,1), material);
    root.add(mesh); ops.attachEmitterWireframe.call({}, mesh);
    return { id, catalog: { source }, root, mesh, material };
  };
  const ground = make('ground', 'ground-flame');
  const object = make('object', 'imported');
  const host = { controlsSnapshot: { showEmitterMeshes: true, showEmitterWireframe: false },
    selectedEmitterId: 'ground', emitters: new Map([['ground', ground], ['object', object]]) };
  ops.syncEmitterPresentation.call(host);
  assert.equal(ground.mesh.visible, true, 'The invisible source must remain available to interaction picking');
  assert.equal(ground.material.colorWrite, false, 'No opaque source disk');
  assert.equal(ground.material.depthWrite, false, 'No invisible depth occluder');
  assert.equal(object.mesh.visible, true);
  assert.equal(object.material.colorWrite, true, 'Imported objects remain visible');
  host.controlsSnapshot.showEmitterWireframe = true;
  ops.syncEmitterPresentation.call(host);
  assert.equal(ground.mesh.getObjectByName('emitter-wireframe').visible, true);
  host.selectedEmitterId = 'object'; ops.syncEmitterPresentation.call(host);
  assert.equal(ground.mesh.getObjectByName('emitter-wireframe').visible, false);
  host.controlsSnapshot.showEmitterMeshes = false;
  ops.syncEmitterPresentation.call(host);
  assert.equal(object.material.colorWrite, false);
  host.controlsSnapshot.showEmitterMeshes = true;
  host.controlsSnapshot.showEmitterWireframe = false;
  ops.syncEmitterPresentation.call(host);
  assert.equal(object.material.colorWrite, true, 'Object visibility can be restored');
  const { inspectSurfaceEmitter, buildAreaWeightedSurfaceSamples } = await vite.ssrLoadModule('/src/volume/SurfaceEmitterSampler.ts');
  const root = new THREE.Group();
  const fuel = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1)); fuel.position.set(1, 1, 0); fuel.name = 'Fuel'; root.add(fuel);
  const decor = new THREE.Mesh(new THREE.BoxGeometry(20, 0.1, 20)); decor.name = 'Decor'; root.add(decor);
  const catalog = inspectSurfaceEmitter(root, { source: 'imported', name: 'Local source' });
  const selection = catalog.primitives.filter((p) => p.info.meshName === 'Fuel').map((p) => p.info.id);
  const selected = buildAreaWeightedSurfaceSamples(catalog, selection, 16, 42);
  const record = { root, catalog, localCenter: new THREE.Vector3(), localSize: new THREE.Vector3(), worldCenter: new THREE.Vector3(),
    worldBounds: new THREE.Box3(), worldBoundsSize: new THREE.Vector3(), worldBoundsCenter: new THREE.Vector3(),
    emissionLocalBounds: new THREE.Box3(new THREE.Vector3(...selected.boundsMinimum), new THREE.Vector3(...selected.boundsMaximum)),
    emissionWorldBounds: new THREE.Box3(), emissionWorldCenter: new THREE.Vector3(), emissionWorldSize: new THREE.Vector3(),
    pointLight: new THREE.PointLight(), matrixWorldCache: new Float32Array(16), spatialMetadataReady: false,
    slot: 0, allocatedSampleCount: 16, sampleOffset: 0, envelope: 1, speed: 0, velocity: new THREE.Vector3(),
    settings: { smokeDensity: 4, temperature: 7, surfaceEmissionRate: 1, motionBoost: 0, windStrength: 0 }, info: { selectedArea: selected.selectedArea },
    uMatrix: { value: new THREE.Matrix4() } };
  for (const key of ['uSampleOffset', 'uSampleCount', 'uDensity', 'uTemperature', 'uArea', 'uEmissionRate', 'uEnvelope', 'uSpeed', 'uMotionBoost']) record[key] = { value: 0 };
  const slot = { centerRadius: { value: new THREE.Vector4() }, velocityStrength: { value: new THREE.Vector4() },
    emissionInject: { value: new THREE.Vector3() }, activity: { value: 0 } };
  const sourceHost = { controlsSnapshot: { emissionEnabled: true }, emitterWindSlots: [slot] };
  ops.updateEmitterSpatialMetadata.call(sourceHost, record);
  ops.updateEmitterUniforms.call(sourceHost, record);
  assert.equal(record.worldBoundsSize.x, 20, 'Framing retains the whole decor');
  assert.deepEqual(slot.centerRadius.value.toArray(), [1, 1, 0, 1], 'Only selected fuel sets the fallback source extent');
  assert.deepEqual(record.pointLight.position.toArray(), [1, flamePointLightLocalY(1), 0], 'The fire light follows selected fuel with its existing floor clearance');
  record.settings.floorFilmSource = { method: 'finite-floor-film-source-v1' };
  ops.updateEmitterUniforms.call(sourceHost, record);
  assert.equal(slot.activity.value, 0, 'finite film disables the whole-source volume seed');
  assert.equal(record.uEnvelope.value, 0, 'finite film disables the surface shader envelope');
  delete record.settings.floorFilmSource;
  let wholeObjectScans = 0; const originalScan = record.worldBounds.setFromObject.bind(record.worldBounds);
  record.worldBounds.setFromObject = (...args) => { wholeObjectScans++; return originalScan(...args); };
  ops.updateEmitterSpatialMetadata.call(sourceHost, record);
  assert.equal(wholeObjectScans, 0, 'A static pose reuses bounds without scanning triangles or objects');
  root.position.set(2, 3, 4); root.scale.set(2, 1, 3); root.rotation.z = Math.PI / 2;
  ops.updateEmitterSpatialMetadata.call(sourceHost, record);
  const expected = record.emissionLocalBounds.clone().applyMatrix4(root.matrixWorld);
  assert.deepEqual(record.emissionWorldCenter.toArray(), expected.getCenter(new THREE.Vector3()).toArray());
  assert.deepEqual(record.emissionWorldSize.toArray(), expected.getSize(new THREE.Vector3()).toArray());
  record.emissionLocalBounds.makeEmpty(); record.allocatedSampleCount = 0;
  ops.updateEmitterSpatialMetadata.call(sourceHost, record, { force: true });
  ops.updateEmitterUniforms.call(sourceHost, record);
  assert.equal(slot.activity.value, 0, 'An empty selection cannot seed a plume');
  assert.equal(record.uEnvelope.value, 0);
  root.traverse((node) => { node.geometry?.dispose(); node.material?.dispose(); }); record.pointLight.dispose();
  for (const record of [ground,object]) record.root.traverse((node) => { node.geometry?.dispose(); node.material?.dispose(); });
  console.log('[emitter-presentation] ground picking, imported objects, selected source bounds, pose cache and empty selection verified.');
} finally { await vite.close(); }
