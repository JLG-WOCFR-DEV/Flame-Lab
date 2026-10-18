import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { createFloorStainModel, snapshotFloorStain } from '../src/interactions/floorStainModel.ts';
import { advanceFloorStain } from '../src/interactions/floorStainFront.ts';
import { packFloorFilmEmission } from '../src/interactions/floorFilmEmission.ts';
import { FLOOR_FILM_SOURCE_METHOD, sanitizeFloorFilmSource, seedFloorFilmSource,
  igniteFloorFilmSource, stopFloorFilmSource, floorFilmSourceState, floorFilmSourceObservation } from '../src/interactions/floorFilmSource.ts';
import { volumeInteractionOps } from '../src/volume/engine/volumeInteractionOps.ts';

const source = { method: FLOOR_FILM_SOURCE_METHOD, centerXZ: [0, 0], radiiXZ: [1.35, 1.35],
  fuelAmount: 1, ignitionOffset: [-0.7, 0], ignitionRadius: 0.24 };
const domain = { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };
const clean = sanitizeFloorFilmSource(source);
assert.deepEqual(clean, source); assert.notEqual(clean.centerXZ, source.centerXZ);
for (const patch of [{ method: 'future-v2' }, { fuelAmount: NaN }, { fuelAmount: 2 },
  { radiiXZ: [0, 1] }, { centerXZ: [0, Infinity] }, { ignitionOffset: [.9, .9] },
  { ignitionRadius: -1 }, { radiiXZ: [1, 2, 3] }]) {
  assert.throws(() => sanitizeFloorFilmSource({ ...source, ...patch }));
}
const summaries = [];
for (const resolution of [128, 256]) {
  const model = createFloorStainModel(resolution);
  const mask = new Uint8Array(model.fuel.length);
  assert.ok(seedFloorFilmSource(model, source, domain) > 0);
  assert.equal(seedFloorFilmSource(model, source, domain), 0, 'explicit repeated preparation is idempotent');
  assert.equal(floorFilmSourceState(model, source, domain), 'cold');
  assert.equal(floorFilmSourceObservation(model, source, domain).stockFraction, 1);
  assert.equal(packFloorFilmEmission(model, mask), false, 'the ready scene cannot seed a gas flame');
  const stock = model.fuel.slice();
  assert.ok(igniteFloorFilmSource(model, source, domain) > 0);
  assert.deepEqual(model.fuel, stock, 'paused ignition adds local heat without spending or adding stock');
  for (let i = 0; i < model.heat.length; i++) if (model.heat[i] > 0) {
    const x = domain.minX + i % resolution / (resolution - 1) * 10;
    const z = domain.minZ + Math.floor(i / resolution) / (resolution - 1) * 10;
    assert.ok(Math.hypot(x + .945, z) <= source.ignitionRadius + 1e-6, 'initial heat stays in the prescribed local radius');
  }
  const at = (x, z = 0) => Math.round((x + 5) / 10 * (resolution - 1))
    + Math.round((z + 5) / 10 * (resolution - 1)) * resolution;
  assert.equal(mask[at(.65)], 0);
  let remoteArrival = null, lastEmission = null;
  for (let step = 1; step <= 120 * 12; step++) {
    advanceFloorStain(model, 1 / 120, domain);
    const active = packFloorFilmEmission(model, mask);
    if (active) lastEmission = step / 120;
    if (mask[at(.65)] && remoteArrival === null) remoteArrival = step / 120;
  }
  assert.ok(remoteArrival > .5 && remoteArrival < 4, 'the opposite side receives heat through the front, not the initial igniter');
  assert.ok(lastEmission < 8, 'the finite prepared source ends before its safety timeline cutoff');
  assert.equal(packFloorFilmEmission(model, mask), false, 'no continual surface source or replenishment');
  assert.ok(model.fuel[at(-.945)] < .08, 'the first hot region spends its stock');
  assert.ok(floorFilmSourceObservation(model, source, domain).stockFraction < .1);
  summaries.push({ resolution, remoteArrival, lastEmission });
}

// Reserve uses the shared raw field, never gas, geometry, heat, water or a hidden refill.
const reserveModel = createFloorStainModel(128);
const halfSource = { ...source, fuelAmount: .5 };
seedFloorFilmSource(reserveModel, halfSource, domain);
assert.equal(floorFilmSourceObservation(reserveModel, halfSource, domain).stockFraction, 1);
reserveModel.fuel.forEach((value, i) => { reserveModel.fuel[i] = value * .5; });
reserveModel.heat.fill(4); reserveModel.water.fill(1);
assert.equal(floorFilmSourceObservation(reserveModel, halfSource, domain).stockFraction, .5);
assert.equal(floorFilmSourceObservation(reserveModel, halfSource, domain).state, 'cold');
reserveModel.fuel.fill(1);
assert.equal(floorFilmSourceObservation(reserveModel, halfSource, domain).stockFraction, 1, 'overlap or manual deposit cannot exceed the displayed reference');
assert.equal(floorFilmSourceObservation(reserveModel, { ...source, centerXZ:[100,100] }, domain).stockFraction, 0);

const host = { interactiveMaterialsEnabled: true, floorStain: createFloorStainModel(128),
  floorStainTexture: { needsUpdate: false }, domainMinimum: { x: -5, z: -5 }, domainMaximum: { x: 5, z: 5 },
  emitters: new Map([['arbitrary-source-id', { settings: { floorFilmSource: source }, lifecycle: 'off', envelope: 0 }]]) };
for (const name of ['getFloorFilmDomain', 'prepareAuthoredFloorFilms', 'igniteAuthoredFloorFilm',
  'stopAuthoredFloorFilm', 'observeAuthoredFloorFilm']) host[name] = volumeInteractionOps[name];
host.prepareAuthoredFloorFilms();
const record = host.emitters.values().next().value;
assert.equal(host.observeAuthoredFloorFilm(record), 'cold');
const vite = await createServer({ root: new URL('..', import.meta.url).pathname,
  appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
try {
  const { volumeEmitterSceneOps: ops } = await vite.ssrLoadModule('/src/volume/engine/volumeEmitterSceneOps.ts');
  const { emitterSourcePresentation } = await vite.ssrLoadModule('/src/workbench/emitterSourcePresentation.ts');
  const present = () => emitterSourcePresentation({ ...record, allocatedSampleCount: 128,
    floorFilmSourceState: host.observeAuthoredFloorFilm(record), timelineIgniteTriggered: record.lifecycle !== 'off' });
  assert.equal(present().label, 'Stock froid');
  ops.applyEmitterLifecycleRuntime.call(host, record, { state: 'igniting', envelope: 0 });
  assert.equal(host.observeAuthoredFloorFilm(record), 'active');
  assert.equal(present().label, 'Front actif');
  const once = host.floorStain.heat.slice();
  ops.applyEmitterLifecycleRuntime.call(host, record, { state: 'igniting', envelope: .5 });
  assert.deepEqual(host.floorStain.heat, once, 'lifecycle advance cannot reapply the igniter at each step');
  const fuelBeforeStop = host.floorStain.fuel.slice();
  ops.applyEmitterLifecycleRuntime.call(host, record, { state: 'extinguishing', envelope: .5 });
  assert.deepEqual(host.floorStain.fuel, fuelBeforeStop, 'stopping prescribed heat retains remaining stock');
  assert.equal(host.observeAuthoredFloorFilm(record), 'cold');
  assert.equal(present().label, 'Front arrêté', 'UI cannot follow a still-positive timeline envelope after the front stops');
  assert.equal(present().ignitionUnavailable, true, 're-preparation is explicit after stopping the finite source');
  assert.equal(host.floorStain.heat.some((h) => h > 0), false);
  host.interactiveMaterialsEnabled = false;
  assert.equal(host.observeAuthoredFloorFilm(record), 'unavailable');
  const before = host.floorStain.fuel.slice(); host.prepareAuthoredFloorFilms();
  assert.deepEqual(host.floorStain.fuel, before, 'rollback cannot seed film');
  host.interactiveMaterialsEnabled = true;

  // Execute the actual async restore method against a CPU-only renderer host.
  const { VolumeFireEngine } = await vite.ssrLoadModule('/src/volume/VolumeFireEngine.ts');
  const { DEFAULT_VOLUME_CONTROLS } = await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
  const { createSceneLibrarySnapshot, sceneLibraryEntry } = await vite.ssrLoadModule('/src/workbench/sceneLibrary.ts');
  const snapshot = createSceneLibrarySnapshot(sceneLibraryEntry('nappe'), DEFAULT_VOLUME_CONTROLS, 'safe',
    { id: 'fixture-only', files: [] }, 'test');
  const document = { ...snapshot.document, emitters: [{ ...snapshot.document.emitters[0], source: 'box', assetId: null }] };
  const restoreHost = { ...host, controlsSnapshot: DEFAULT_VOLUME_CONTROLS,
    renderer: { async computeAsync() {} },
    assertAlive() {}, resetSceneInteractionFeedback() {}, clearEmitterScene() { this.emitters.clear(); },
    applyDomainControls() {}, createPrimitiveModel() { return {}; },
    createEmitterRecord(options) { this.emitters.set(options.id, options); },
    repackEmitterSamples() {}, updateAllEmitterUniforms() {}, rebuildDragControls() {}, applyControls() {},
    markCollisionDirty() {}, updateTemporalUniforms() {}, emitEmitterInfo() {},
    async restoreFieldSnapshot() {}, getEmitterSceneInfo() { return { emitters: [...this.emitters.values()] }; },
  };
  await VolumeFireEngine.prototype.restoreSceneSessionSnapshot.call(restoreHost, { document, assets: [] }, { announce: false });
  assert.equal(floorFilmSourceState(restoreHost.floorStain, source, domain), 'cold', 'a cold logical restore prepares the stock');
  igniteFloorFilmSource(restoreHost.floorStain, source, domain);
  for (let step = 0; step < 120; step++) advanceFloorStain(restoreHost.floorStain, 1 / 120, domain);
  const film = snapshotFloorStain(restoreHost.floorStain);
  await VolumeFireEngine.prototype.restoreSceneSessionSnapshot.call(restoreHost,
    { document: { ...document, simulationTime: 1 }, assets: [], visualFloorStain: film }, { announce: false });
  assert.deepEqual(restoreHost.floorStain.fuel, film.fuel, 'session/profile restore does not replenish the finite stock');
  await VolumeFireEngine.prototype.restoreSceneSessionSnapshot.call(restoreHost,
    { document: { ...document, simulationTime: 1 }, assets: [] }, { announce: false });
  assert.equal(restoreHost.floorStain.fuel.some((f) => f > 0), false, 'missing resumed film cannot silently replenish its initial stock');
} finally { await vite.close(); }
console.log(JSON.stringify({ method: FLOOR_FILM_SOURCE_METHOD, result: 'PASS', summaries,
  claim: 'CPU authored stock, lifecycle and real restore ordering; browser and physical qualification separate' }));
