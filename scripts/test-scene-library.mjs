import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import * as THREE from 'three/webgpu';
import { loadLocalGltfFiles } from '../src/volume/LocalGltfAssetLoader.ts';
import { inspectSurfaceEmitter, buildAreaWeightedSurfaceSamples, buildSelectedSurfaceTriangleSoup } from '../src/volume/SurfaceEmitterSampler.ts';
import { stripTypeScriptTypes } from 'node:module';
import { SCENE_LIBRARY, createSceneLibrarySnapshot, activeSceneLibraryEntry, sceneLibraryPhase, verifySceneLibraryAsset, reusableSceneLibraryAsset } from '../src/workbench/sceneLibrary.ts';
import { SCENE_LIBRARY_ASSETS } from '../src/workbench/sceneLibraryAssets.ts';
import { encodeVolumeSceneBundle, decodeVolumeSceneBundle } from '../src/scene/scenePersistence.ts';
import { sanitizeVolumeSceneDocument } from '../src/scene/sceneDocument.ts';
import { resolveSceneLibraryPreparation, floorFilmIgnitionPlacement } from '../src/workbench/sceneLibraryPreparation.ts';

globalThis.ProgressEvent ??= class { constructor(type, options) { Object.assign(this, { type }, options); } };
// Load the real control config without opening sockets or touching Vite's live cache.
const configSource = await readFile(new URL('../src/components/volumeControlConfig.ts', import.meta.url), 'utf8');
const configCode = stripTypeScriptTypes(configSource.replace("'../volume/domain'",
  JSON.stringify(new URL('../src/volume/domain.ts', import.meta.url).href)));
const { DEFAULT_VOLUME_CONTROLS } = await import(`data:text/javascript;base64,${Buffer.from(configCode).toString('base64')}`);
for (const entry of SCENE_LIBRARY) {
  const meta = SCENE_LIBRARY_ASSETS[entry.id];
  const bytes = await readFile(new URL(`../public/scene-library/${meta.fileName}`, import.meta.url));
  assert.equal(bytes.length, meta.bytes);
  assert.ok(bytes.length < 256_000, 'bounded asset load');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), meta.sha256);
  await verifySceneLibraryAsset(entry.id, Uint8Array.from(bytes).buffer);
  const corrupt = Uint8Array.from(bytes); corrupt[corrupt.length - 1] ^= 1;
  await assert.rejects(verifySceneLibraryAsset(entry.id, corrupt.buffer), /checksum/);
  await assert.rejects(verifySceneLibraryAsset(entry.id, corrupt.slice(0, -1).buffer), /incomplet/);
  const file = new File([bytes], meta.fileName, { type: 'model/gltf+json' });
  const loaded = await loadLocalGltfFiles([file]);
  const container = new THREE.Group(); container.add(loaded.root);
  const catalog = inspectSurfaceEmitter(container, { source: 'imported', name: entry.label, fileNames: loaded.fileNames });
  const triangleCount = catalog.primitives.reduce((sum, p) => sum + p.info.triangleCount, 0);
  assert.equal(triangleCount, meta.triangles);
  assert.ok(triangleCount < 2_000, 'bounded scenery triangle budget');
  const selected = catalog.primitives.filter((p) => meta.selectedPrimitiveIds.includes(p.info.id));
  assert.equal(selected.length, meta.selectedPrimitiveIds.length, 'every intended surface resolves through the actual local loader');
  assert.ok(selected.length > 0);
  assert.equal(selected.some((p) => /Mur|Sol|Socle|Fenetre|Dalle|Bidon/.test(p.info.meshName)), false, 'decor never emits');
  const samples = buildAreaWeightedSurfaceSamples(catalog, [...meta.selectedPrimitiveIds], 128, 42);
  assert.equal(samples.sampleCount, 128);
  assert.ok([...samples.positions].every(Number.isFinite));
  const selectedSoup = buildSelectedSurfaceTriangleSoup(catalog, meta.selectedPrimitiveIds, new THREE.Matrix4(), 2_000);
  assert.ok(samples.boundsMinimum, 'Selected emission bounds must exclude the surrounding scenery');
  assert.deepEqual(samples.boundsMinimum, selectedSoup.boundsMinimum);
  assert.deepEqual(samples.boundsMaximum, selectedSoup.boundsMaximum);
  const decorBounds = new THREE.Box3().setFromObject(container);
  assert.ok(samples.boundsMaximum[0] - samples.boundsMinimum[0] < decorBounds.max.x - decorBounds.min.x);
  const snapshot = createSceneLibrarySnapshot(entry, DEFAULT_VOLUME_CONTROLS, 'safe', { id: `asset-${entry.id}`, files: [file] }, 'test');
  assert.equal(snapshot.document.controls.blackbodyTemperatureK, entry.id === 'nappe' ? 2600 : entry.id === 'bois' ? 4500 : 3800,
    'Each guided scene uses its reviewed colour look');
  if(entry.id==='bois'){
    const low=createSceneLibrarySnapshot(entry,DEFAULT_VOLUME_CONTROLS,'low',snapshot.assets[0],'test');
    assert.equal(low.document.controls.bloom,false,'An Economy wood scene keeps bloom disabled.');
    assert.equal(snapshot.document.controls.bloom,true);
  }
  if (entry.id === 'nappe') {
    const legacyLook = createSceneLibrarySnapshot({ ...entry,
      look: { ...entry.look, blackbodyTemperatureK: 3800 } }, DEFAULT_VOLUME_CONTROLS,
    'safe', snapshot.assets[0], 'test');
    const { blackbodyTemperatureK: reviewedPeak, ...reviewedControls } = snapshot.document.controls;
    const { blackbodyTemperatureK: legacyPeak, ...legacyControls } = legacyLook.document.controls;
    assert.equal(reviewedPeak, 2600); assert.equal(legacyPeak, 3800);
    assert.deepEqual(reviewedControls, legacyControls, 'Only the colour look changes, including unchanged radiance/exposure and budgets');
    assert.deepEqual(snapshot.document.emitters, legacyLook.document.emitters,
      'Temperature, source, stock and timeline retain their original recipe');
  }
  if (entry.id === 'nappe') {
    const prepared = resolveSceneLibraryPreparation(entry, { floorFilmSource: { ...entry.floorFilmSource,
      radiiXZ:[2,.9], fuelAmount:.55, ignitionOffset:[0,0], ignitionRadius:.35 } });
    assert.notEqual(prepared.floorFilmSource, entry.floorFilmSource);
    assert.equal(floorFilmIgnitionPlacement(prepared.floorFilmSource),'center');
    assert.equal(floorFilmIgnitionPlacement(entry.floorFilmSource),'edge');
    assert.equal(floorFilmIgnitionPlacement({ ...entry.floorFilmSource, ignitionOffset:[.2,.3] }),'custom');
    const custom = createSceneLibrarySnapshot(prepared, DEFAULT_VOLUME_CONTROLS, 'safe', snapshot.assets[0], 'test');
    assert.equal(custom.document.simulationTime, 0);
    assert.equal(custom.document.controls.paused, true);
    assert.deepEqual(custom.document.emitters[0].settings.floorFilmSource, prepared.floorFilmSource);
    const customRestored = await decodeVolumeSceneBundle(await encodeVolumeSceneBundle(custom), DEFAULT_VOLUME_CONTROLS);
    assert.deepEqual(customRestored.document.emitters[0].settings.floorFilmSource, prepared.floorFilmSource);
    assert.equal(customRestored.document.controls.blackbodyTemperatureK, 2600,
      'A prepared variant and its portable bundle retain the reviewed colour look');
    assert.equal(await reusableSceneLibraryAsset('nappe',custom),custom.assets[0], 'prepared variants reuse the exact immutable decor');
    assert.throws(() => resolveSceneLibraryPreparation(entry,{ floorFilmSource:{...entry.floorFilmSource,fuelAmount:NaN} }));
    assert.throws(() => resolveSceneLibraryPreparation(entry,{ floorFilmSource:{...entry.floorFilmSource,ignitionOffset:[.9,.9]} }));
  } else assert.throws(() => resolveSceneLibraryPreparation(entry,{ floorFilmSource:SCENE_LIBRARY[0].floorFilmSource }));
  assert.equal(await reusableSceneLibraryAsset(entry.id, snapshot), snapshot.assets[0], 'Reprepare can reuse exact verified files');
  const changedAsset = { ...snapshot, assets: [{ ...snapshot.assets[0], files: [new File([corrupt], meta.fileName)] }] };
  assert.equal(await reusableSceneLibraryAsset(entry.id, changedAsset), null, 'A same-name changed asset cannot be reused or overwritten');
  assert.equal(snapshot.fields, undefined);
  assert.equal(snapshot.document.controls.paused, true);
  assert.equal(snapshot.document.controls.collisionsEnabled, entry.id === 'piece');
  assert.equal(snapshot.document.realism.requested, 'visual-vfx-v1');
  const emitter = snapshot.document.emitters[0];
  assert.equal(emitter.lifecycle, 'off'); assert.equal(emitter.envelope, 0);
  assert.equal(emitter.transform.position[1], 0.8, 'scenery starts on the fluid-domain floor');
  assert.equal(emitter.settings.extinguishAt, entry.duration);
  assert.ok(emitter.settings.igniteAt < emitter.settings.extinguishAt);
  const sanitized = sanitizeVolumeSceneDocument(snapshot.document, DEFAULT_VOLUME_CONTROLS);
  assert.deepEqual(sanitized.emitters, snapshot.document.emitters, 'existing schema retains the recipe');
  const bundle = await encodeVolumeSceneBundle(snapshot);
  const restored = await decodeVolumeSceneBundle(bundle, DEFAULT_VOLUME_CONTROLS);
  assert.deepEqual(restored.document.emitters, snapshot.document.emitters);
  assert.equal(restored.document.controls.blackbodyTemperatureK, snapshot.document.controls.blackbodyTemperatureK);
  assert.equal(await restored.assets[0].files[0].text(), await file.text(), 'bundled scenery is portable');
  assert.equal(restored.document.controls.collisionsEnabled, snapshot.document.controls.collisionsEnabled);
  if (entry.id === 'piece') {
    assert.equal(restored.document.controls.collisionShellThickness, 0);
    assert.equal(restored.document.controls.collisionSmallCellStabilization, 'clamp');
    const oldBytes = await readFile(new URL('../public/scene-library/piece-v1.gltf', import.meta.url));
    const oldFile = new File([oldBytes], 'piece-v1.gltf');
    const oldEmitter = { ...snapshot.document.emitters[0], id: 'scene-piece-v1', assetId: 'old-room',
      selectedPrimitiveIds: snapshot.document.emitters[0].selectedPrimitiveIds.map(id => id.replaceAll('v2', 'v1')) };
    const oldSnapshot = { ...snapshot, document: { ...snapshot.document,
      controls: { ...snapshot.document.controls, collisionsEnabled: false },
      selectedEmitterId: oldEmitter.id, emitters: [oldEmitter] }, assets: [{ id: 'old-room', files: [oldFile] }] };
    const oldRestored = await decodeVolumeSceneBundle(await encodeVolumeSceneBundle(oldSnapshot), DEFAULT_VOLUME_CONTROLS);
    assert.deepEqual(oldRestored.document.emitters, oldSnapshot.document.emitters);
    assert.equal(await oldRestored.assets[0].files[0].text(), await oldFile.text(), 'old room assets/primitive IDs stay immutable through a bundle roundtrip');
    assert.equal(await reusableSceneLibraryAsset('piece', oldRestored), null, 'reprepare upgrades with a new asset, never overwrites v1');
  }
  const info = { ...emitter, model: { source: 'imported', fileNames: [file.name] } };
  const scene = { emitters: [info], timelineTime: 0 };
  assert.equal(activeSceneLibraryEntry(scene), entry);
  assert.equal(sceneLibraryPhase(scene, entry), 'ready');
  if(entry.floorFilmSource){info.floorFilmSourceState='active';assert.equal(sceneLibraryPhase(scene,entry),'burning');info.floorFilmSourceState='spent';assert.equal(sceneLibraryPhase(scene,entry),'finished');info.floorFilmSourceState='cold';}

  info.lifecycle = 'igniting'; info.woodVfxPhase = 'burning'; assert.equal(sceneLibraryPhase(scene, entry), 'igniting');
  info.lifecycle = 'burning'; info.floorFilmSourceState = 'active'; assert.equal(sceneLibraryPhase(scene, entry), 'burning');
  info.lifecycle = 'extinguishing'; info.floorFilmSourceState = 'cold'; info.woodVfxPhase = 'embers';
  assert.equal(sceneLibraryPhase(scene, entry), entry.floorFilmSource ? 'finished' : entry.woodVfxSource ? 'embers' : 'decay');
  if (entry.floorFilmSource) {
    assert.equal(emitter.settings.floorFilmSource.method, 'finite-floor-film-source-v1');
    assert.notEqual(emitter.settings.floorFilmSource, entry.floorFilmSource, 'Recipe author block is copied');
    const world = new THREE.Matrix4().compose(new THREE.Vector3(...emitter.transform.position),
      new THREE.Quaternion(...emitter.transform.quaternion), new THREE.Vector3(...emitter.transform.scale));
    container.scale.multiplyScalar(2.4 / meta.largestDimension); container.updateMatrixWorld(true);
    const actualBounds = new THREE.Box3(new THREE.Vector3(...selectedSoup.boundsMinimum),
      new THREE.Vector3(...selectedSoup.boundsMaximum));
    const normalized = new THREE.Matrix4().makeScale(2.4 / meta.largestDimension, 2.4 / meta.largestDimension, 2.4 / meta.largestDimension);
    actualBounds.applyMatrix4(normalized).applyMatrix4(world);
    assert.ok(Math.abs(actualBounds.max.x - actualBounds.min.x - entry.floorFilmSource.radiiXZ[0] * 2) < 1e-5,
      'The finite stock width matches the selected Nappe surface, rather than the whole decor');
  }
  info.lifecycle = 'off'; info.timelineIgniteTriggered = true; info.woodVfxPhase = 'spent';
  assert.equal(sceneLibraryPhase(scene, entry), 'finished');
  info.model.fileNames = ['other.gltf']; assert.equal(activeSceneLibraryEntry(scene), null);
}
console.log('Scene library: actual glTF selections, cost bounds, cold state, guide lifecycle and portable bundle round-trips PASS.');
