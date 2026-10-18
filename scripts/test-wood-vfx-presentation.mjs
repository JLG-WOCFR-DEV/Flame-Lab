import assert from 'node:assert/strict';
import { createServer } from 'vite';
import * as THREE from 'three/webgpu';
import { createWoodVfxState, stepWoodVfx, snapshotWoodVfx } from '../src/interactions/woodVfxSource.ts';
import { createSurfaceMaterialAuthorState } from '../src/interactions/materialPresets.ts';

const vite = await createServer({ root: new URL('..', import.meta.url).pathname, appType: 'custom',
  logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const { WoodVfxPresentation } = await vite.ssrLoadModule('/src/volume/woodVfxPresentation.ts');
  const ops = await vite.ssrLoadModule('/src/volume/woodVfxSourceOps.ts');
  const { volumeEmitterSceneOps } = await vite.ssrLoadModule('/src/volume/engine/volumeEmitterSceneOps.ts');
  const { sanitizeVolumeSceneDocument } = await vite.ssrLoadModule('/src/scene/sceneDocument.ts');
  const { encodeVolumeSceneBundle, decodeVolumeSceneBundle } = await vite.ssrLoadModule('/src/scene/scenePersistence.ts');
  const { withoutVolumeFieldSnapshot } = await vite.ssrLoadModule('/src/hooks/volumeSceneWorkspaceModel.ts');
  const { DEFAULT_VOLUME_CONTROLS } = await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
  const { createSceneLibrarySnapshot, sceneLibraryEntry } = await vite.ssrLoadModule('/src/workbench/sceneLibrary.ts');
  const source = sceneLibraryEntry('bois').woodVfxSource;
  const material = createSurfaceMaterialAuthorState('wood-v1');
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const originalPositions = geometry.attributes.position.array.slice();
  const base = new THREE.MeshStandardMaterial({ color: 0x86502b, roughness: .6, emissive: 0x101010, emissiveIntensity: .4 });
  const mesh = new THREE.Mesh(geometry, base), sibling = new THREE.Mesh(geometry, base);
  const root = new THREE.Group(); root.add(mesh, sibling);
  const record = { id: 'wood', root, material, settings: { woodVfxSource: source },
    catalog: { primitives: [0, 1].map(i => ({ mesh, info: { id: `log${i}`, groupIndex: i } })) },
    selectedPrimitiveIds: ['log0', 'log1'], lifecycle: 'burning' };
  const host = { emitters: new Map([['wood', record]]), interactiveMaterialsEnabled: true,
    controlsSnapshot: { emissionEnabled: true }, simulationTime: 0, updateEmitterUniforms() {}, updateAllEmitterUniforms() {},
    assertAlive() {}, bumpEmitterSceneRevision() {}, emitEmitterInfo() {}, getEmitterSceneInfo() { return {}; } };
  ops.syncWoodVfxSources(host);
  assert.ok(host.woodVfxPresentation instanceof WoodVfxPresentation);
  const cloneGeometry = mesh.geometry, clones = mesh.material.slice(-2);
  assert(cloneGeometry.groups.every(group=>mesh.material[group.materialIndex??0]),'Every unselected face keeps a valid material after singleton-to-array remapping');
  root.updateMatrixWorld(true);
  const faceRay=new THREE.Raycaster(new THREE.Vector3(0,3,0),new THREE.Vector3(0,-1,0));
  assert.doesNotThrow(()=>faceRay.intersectObject(mesh,false),'Raycasting an unselected cap/face cannot dereference an undefined material');
  assert.notEqual(cloneGeometry, geometry, 'Group material remapping never mutates shared geometry');
  assert.deepEqual(cloneGeometry.attributes.position.array, originalPositions);
  assert.equal(sibling.geometry, geometry); assert.equal(sibling.material, base);
  assert.equal(mesh.material[0], base, 'Non-selected faces retain their original material');
  assert.deepEqual(clones[0].color.toArray(), base.color.toArray(), 'Cold presentation retains the original wood');
  let materialDisposals = 0, geometryDisposals = 0, originalDisposals = 0;
  for (const clone of clones) clone.addEventListener('dispose', () => materialDisposals++);
  cloneGeometry.addEventListener('dispose', () => geometryDisposals++);
  base.addEventListener('dispose', () => originalDisposals++);
  geometry.addEventListener('dispose', () => originalDisposals++);
  for (let step = 0; step < 120 * 2; step++) ops.advanceWoodVfxSources(host, 1 / 120);
  assert.ok(clones[0].color.r < base.color.r && clones[0].roughness > base.roughness);
  assert.ok(clones[0].emissiveIntensity > 0 && clones[0].color.r < clones[1].color.r);
  const liveLog = record.woodVfxState.logs[0], priorLog = { ...liveLog };
  liveLog.char = 1; liveLog.heat = 0; host.woodVfxPresentation.update();
  assert.equal(clones[0].emissiveIntensity, 0, 'Fully cooled char cannot retain the author’s initial emission');
  Object.assign(liveLog, priorLog); host.woodVfxPresentation.update();
  assert.deepEqual(mesh.geometry.attributes.position.array, originalPositions, 'No erosion, movement or collision rebuild');
  const saved = ops.captureWoodVfxSources(host);
  const beforePausedStop = snapshotWoodVfx(record.woodVfxState);
  volumeEmitterSceneOps.applyEmitterLifecycleRuntime.call(host, record, { state: 'extinguishing', envelope: 1 });
  assert.equal(record.woodVfxState.stopped, true);
  assert.ok(record.woodVfxState.gains.every(gain => gain === 0));
  assert.deepEqual(record.woodVfxState.logs, beforePausedStop.logs, 'A paused user stop spends neither fuel nor heat');
  assert.equal(record.woodVfxState.clock, beforePausedStop.clock);
  record.woodVfxState.stopped = false; record.lifecycle = 'burning';
  const checkpoint = saved[0].state;
  const session = { document: {}, assets: [], woodVfx: saved, fields: {} };
  assert.equal(withoutVolumeFieldSnapshot(session).woodVfx, saved, 'Discarding gas fields retains the finite wood checkpoint');
  const spentBeforeRestore = snapshotWoodVfx(record.woodVfxState);
  host.simulationTime = 2;
  ops.restoreWoodVfxSources(host, session);
  assert.deepEqual(snapshotWoodVfx(record.woodVfxState), spentBeforeRestore);
  assert.notEqual(record.woodVfxState.logs, checkpoint.logs);
  assert.equal(materialDisposals, 2); assert.equal(geometryDisposals, 1); assert.equal(originalDisposals, 0);
  ops.restoreWoodVfxSources(host, { ...session, woodVfx: undefined });
  assert.equal(record.woodVfxState, null, 'A resumed document without checkpoint cannot refill its fuel');
  assert.equal(mesh.geometry, geometry); assert.equal(mesh.material, base);
  host.simulationTime = 0;
  ops.restoreWoodVfxSources(host, { ...session, woodVfx: undefined });
  assert.equal(ops.woodVfxObservation(record).woodVfxPhase, 'cold');
  record.selectedPrimitiveIds = ['log0'];
  ops.syncWoodVfxSources(host);
  assert.equal(record.woodVfxState, null, 'Structural changes invalidate stock until explicit re-preparation');
  ops.resetWoodVfxSources(host);
  assert.equal(record.woodVfxState.logs.length, 1);
  volumeEmitterSceneOps.updateEmitterMaterial.call(host, 'wood', createSurfaceMaterialAuthorState('non-combustible-v1'));
  assert.equal(record.woodVfxState, null, 'The actual author-material setter cannot leave a stale combustible source active');
  assert.equal(mesh.material, base);
  record.material = material;
  ops.resetWoodVfxSources(host);
  host.interactiveMaterialsEnabled = false;
  ops.syncWoodVfxSources(host);
  assert.equal(record.woodVfxState, null); assert.equal(host.woodVfxPresentation, null);
  assert.equal(mesh.material, base); assert.equal(mesh.geometry, geometry);

  // Actual uniform update: per-log gains feed existing surface atomics only.
  record.woodVfxState = createWoodVfxState(source, ['log0'], material);
  stepWoodVfx(record.woodVfxState, source, true, 1 / 120);
  Object.assign(record, { envelope: 1, allocatedSampleCount: 128, sampleOffset: 0, speed: 0,
    info: { selectedArea: 1 }, slot: 0, worldCenter: new THREE.Vector3(), velocity: new THREE.Vector3(), radius: 1 });
  Object.assign(record.settings, { smokeDensity: 5, temperature: 10, surfaceEmissionRate: 1, windStrength: 0, motionBoost: 0 });
  record.uMatrix = { value: new THREE.Matrix4() }; record.uWoodEmissionGains = { value: new THREE.Vector4() };
  record.uWoodDoseScale = { value: 1 };
  for (const key of ['uSampleOffset','uSampleCount','uDensity','uTemperature','uArea','uEmissionRate','uEnvelope','uSpeed','uMotionBoost']) record[key] = { value: 0 };
  const slot = { centerRadius: { value: new THREE.Vector4() }, velocityStrength: { value: new THREE.Vector4() },
    emissionInject: { value: new THREE.Vector3(1, 1, 1) }, activity: { value: 0 } };
  host.emitterWindSlots = [slot]; host.interactiveMaterialsEnabled = true;
  volumeEmitterSceneOps.updateEmitterUniforms.call(host, record);
  assert.equal(record.uEnvelope.value, 1);
  assert.equal(record.uWoodDoseScale.value, 1024);
  assert.deepEqual(record.uWoodEmissionGains.value.toArray(), [...record.woodVfxState.gains]);
  assert.deepEqual(slot.emissionInject.value.toArray(), [0, 0, 0], 'No uniform whole-foyer seed bypasses the staggered logs');
  host.interactiveMaterialsEnabled = false;
  volumeEmitterSceneOps.updateEmitterUniforms.call(host, record);
  assert.equal(record.uEnvelope.value, 0); assert.equal(slot.activity.value, 0);
  delete record.settings.woodVfxSource;
  volumeEmitterSceneOps.updateEmitterUniforms.call(host, record);
  assert.deepEqual(record.uWoodEmissionGains.value.toArray(), [1, 1, 1, 1], 'Legacy sources retain unit gain');
  assert.equal(record.uWoodDoseScale.value, 1);
  assert.deepEqual(slot.emissionInject.value.toArray(), [5, 10, 1]);

  const authored = createSceneLibrarySnapshot(sceneLibraryEntry('bois'), DEFAULT_VOLUME_CONTROLS, 'safe', { id: 'unused', files: [] }, 'test');
  authored.document.emitters[0].source = 'box'; authored.document.emitters[0].assetId = null; authored.assets = [];
  authored.woodVfx = saved;
  const bundle = await encodeVolumeSceneBundle(authored);
  const decoded = await decodeVolumeSceneBundle(bundle, DEFAULT_VOLUME_CONTROLS);
  assert.equal(decoded.document.schemaVersion, 11);
  assert.deepEqual(decoded.document.emitters[0].settings.woodVfxSource, source);
  assert.equal(decoded.woodVfx, undefined, 'Transient CPU checkpoints do not silently change the portable bundle');
  for (let version = 1; version <= 5; version++) {
    const old = sanitizeVolumeSceneDocument({ ...authored.document, schemaVersion: version }, DEFAULT_VOLUME_CONTROLS);
    assert.equal(old.emitters[0].settings.woodVfxSource, undefined, 'Historical versions ignore the future reserved wood key');
  }
  const filmScene = createSceneLibrarySnapshot(sceneLibraryEntry('nappe'), DEFAULT_VOLUME_CONTROLS, 'safe', { id: 'unused', files: [] }, 'test');
  const oldFilm = structuredClone(filmScene.document);
  oldFilm.schemaVersion = 5; oldFilm.emitters[0].settings.woodVfxSource = source;
  const migratedFilm = sanitizeVolumeSceneDocument(oldFilm, DEFAULT_VOLUME_CONTROLS);
  assert.deepEqual(migratedFilm.emitters[0].settings.floorFilmSource, filmScene.document.emitters[0].settings.floorFilmSource);
  assert.equal(migratedFilm.emitters[0].settings.woodVfxSource, undefined);
  const ambiguous = structuredClone(authored.document);
  ambiguous.emitters[0].settings.floorFilmSource = filmScene.document.emitters[0].settings.floorFilmSource;
  assert.throws(() => sanitizeVolumeSceneDocument(ambiguous, DEFAULT_VOLUME_CONTROLS));
  const corrupt = structuredClone(authored.document);
  corrupt.emitters[0].settings.woodVfxSource.burnSeconds = -1;
  assert.throws(() => sanitizeVolumeSceneDocument(corrupt, DEFAULT_VOLUME_CONTROLS));
  await assert.rejects(() => encodeVolumeSceneBundle({ ...authored, document: corrupt }));
  const bytes = new Uint8Array(await bundle.arrayBuffer());
  // Bundle manifest contains the author block; invalid version is rejected before asset allocation.
  const text = new TextDecoder().decode(bytes), at = text.indexOf('finite-wood-vfx-source-v1');
  assert.ok(at > 0); bytes[at + 'finite-wood-vfx-source-v'.length] = 50;
  await assert.rejects(() => decodeVolumeSceneBundle(new Blob([bytes]), DEFAULT_VOLUME_CONTROLS));
  host.woodVfxPresentation?.dispose(); base.dispose(); geometry.dispose();
  console.log('Wood VFX presentation, uniform routing, finite session restore, schema 6 migration and corrupt bundle rejection PASS. No WebGPU qualification.');
} finally { await vite.close(); }
