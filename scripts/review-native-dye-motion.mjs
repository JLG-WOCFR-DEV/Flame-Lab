import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
import { VOLUME_QUALITY_PROFILES } from '../src/volume/quality.ts';
const arg = k => { const i = process.argv.indexOf('--' + k); assert(i >= 0 && process.argv[i + 1]); return process.argv[i + 1]; };
const folder = resolve(arg('folder')), expected = { buildId: arg('expected-build'), sourceSha256: arg('expected-source'), outputsSha256: arg('expected-outputs') };
const receipts = [], bytes = async path => { const data = await readFile(path); receipts.push({ path: relative(process.cwd(), path), bytes: data.length, sha256: sha256(data) }); return data; };
const json = async path => JSON.parse(await bytes(path));
const r = await json(join(folder, 'report.json'));
assert.equal(r.method, 'native-existing-dye-paths-continuous-motion-v1'); assert.equal(r.status, 'pass-receipts'); assert.deepEqual(r.errors, []);
for (const [key, value] of Object.entries(expected)) { assert.match(value, /^[a-f0-9]{64}$/); assert.equal(r[key], value); }
assert.equal(sha256(await bytes(resolve(r.layoutEvidence.path))), r.layoutEvidence.sha256);
const layout = await json(resolve(r.layoutEvidence.path)); assert.equal(layout.status, 'pass-scoped'); assert.equal(layout.buildId, expected.buildId);
const qualities = (process.argv.includes('--qualities') ? arg('qualities') : 'safe').split(',');
const recipes = (process.argv.includes('--recipes') ? arg('recipes') : 'animated-jet').split(',');
assert(qualities.every(q => ['safe','balanced'].includes(q)) && new Set(qualities).size === qualities.length);
assert(recipes.every(v => ['torche','animated-jet'].includes(v)) && new Set(recipes).size === recipes.length);
const expectedCanvas = quality => layout.cases.find(c => c.quality === quality).widths.find(w => w.width === 1280).states[0].canvas;
const stable = await json(resolve('artifacts/native-option-motion-2026-10-13/transport-layout-r2/review.json')); assert.equal(stable.status, 'pass-scoped');
for (const [key, value] of Object.entries(expected)) assert.equal(stable[key], value);
for (const quality of ['safe', 'balanced']) assert.deepEqual(expectedCanvas(quality), stable.shapes[quality]['1280'].canvas);
for (const p of r.protocol) assert.equal(sha256(await readFile(p.path)), p.sha256);
assert.equal(r.scope.simulationSpeed, 1); assert.equal(r.scope.videoNotRetimed, true); assert.equal(r.scope.continuousVideoNotCostEvidence, true);
assert.equal(r.scope.perFrameVolumeReadback, false); assert.equal(r.scope.visualApproval, false);
assert.deepEqual(r.cases.map(c => c.quality + '-' + c.recipe), qualities.flatMap(q => recipes.map(v => q + '-' + v)));
let imageCount = 0, pairCount = 0, traceSamples = 0; const cells = [];
for (const c of r.cases) {
  const dir = join(folder, c.quality + '-' + c.recipe); assert.deepEqual(await json(join(dir, 'report.json')), c); assert.equal(c.status, 'pass-receipts');
  assert.equal(c.attestation.identity.buildId, expected.buildId); assert.equal(c.attestation.identity.sourceSha256, expected.sourceSha256);
  assert.equal(c.attestation.outputsSha256, expected.outputsSha256); assert.deepEqual(c.attestation.renderer, c.attestation.identity);
  const profile = VOLUME_QUALITY_PROFILES[c.quality];
  assert.equal(c.source.simulationTime, 0); assert.equal(c.source.schemaVersion, 9); assert.equal(c.source.controls.emissionReconstruction, false);
  assert.equal(c.source.controls.raySteps, profile.defaultRaySteps); assert.equal(c.source.controls.renderScale, profile.defaultRenderScale);
  assert.equal(c.source.controls.pressureIterations, profile.defaultPressureIterations); assert.equal(c.source.controls.simulationSpeed, 1);
  assert.deepEqual(c.shape.canvas, expectedCanvas(c.quality));
  assert.equal(c.shape.dpr, 1); assert.equal(c.shape.drawerHidden, true); assert.equal(c.shape.drawerOpen, 'false');
  assert.deepEqual(c.cycles.map(x => x.mode), ['sl-off', 'mc-off', 'sl-life', 'mc-life']); const unique = new Set(), cycles = [];
  for (const cycle of c.cycles) {
    const life = cycle.mode.endsWith('-life'), linear = false, scheme = cycle.mode.startsWith('mc-') ? 'maccormack' : 'semi-lagrangian';
    assert.equal(cycle.variant.scheme, scheme);
    assert.deepEqual(cycle.variant.model, { enabled: life, lifespanSeconds: 1, smokePerSecond: 0, heatTarget: 0,
      heatStrengthPerSecond: 0, expansionPerSecond: 0, shreddingPerSecond: 0, activeBox: false });
    assert.deepEqual(cycle.variant.optics, { enabled: life, opacity: .9, brightness: 4, reconstruction: 'linear', depthMode: 'historical' });
    assert.equal(cycle.variant.emissionReconstruction, linear); assert.equal(cycle.cold.simulationTime, 0);
    assert.deepEqual(cycle.cold.controls, { ...c.source.controls, paused: true, emissionEnabled: true, emissionReconstruction: linear, advectionScheme: scheme });
    assert.deepEqual(cycle.shapeBefore, c.shape); assert.deepEqual(cycle.shapeAfter, c.shape);
    assert.deepEqual(cycle.cameraAfter, cycle.camera); assert.equal(cycle.camera.kind, 'volume3d');
    assert.deepEqual(cycle.observation.dimensionChanges, []); assert.equal(cycle.observation.health.deviceLost, false);
    assert(cycle.cutRequested.simulatedSeconds >= 6 && cycle.cutRequested.simulatedSeconds < 6.6);
    assert(cycle.observation.health.simulatedSeconds >= cycle.cutRequested.simulatedSeconds + 10);
    assert(cycle.finalDocument.simulationTime >= cycle.observation.health.simulatedSeconds);
    assert.deepEqual(cycle.finalDocument.controls, { ...cycle.cold.controls, paused: true, emissionEnabled: false });
    assert.deepEqual(cycle.finalDocument.emitters, cycle.cold.emitters);
    const trace = cycle.observation.trace; assert(trace.length >= 100 && trace.length < 6000);
    assert.equal(trace[0].phase, 'source'); assert.equal(trace[0].simulatedSeconds, 0); assert.equal(trace.at(-1).phase, 'end');
    let previousWall = -1, previousSim = -1, phaseIndex = 0, cutOffSeen = false;
    for (const point of trace) {
      assert(Number.isFinite(point.wallSeconds) && point.wallSeconds >= previousWall); assert(point.simulatedSeconds >= previousSim);
      const index = ['source', 'cut', 'end'].indexOf(point.phase); assert(index >= phaseIndex); assert(index >= 0); phaseIndex = index;
      assert.equal(point.quality, c.quality); assert.equal(point.deviceLost, false);
      if (point.phase === 'source') assert.equal(point.emissionEnabled, true);
      else { if (!point.emissionEnabled) cutOffSeen = true; if (cutOffSeen) assert.equal(point.emissionEnabled, false); }
      if (!life) assert.equal(point.opticsActive, false);
      previousWall = point.wallSeconds; previousSim = point.simulatedSeconds;
    }
    assert(cutOffSeen); assert(trace.some(p => p.phase === 'cut'));
    assert.equal(trace.at(-1).opticsActive, life); assert(cycle.observation.wallSeconds >= trace.at(-1).wallSeconds);
    traceSamples += trace.length;
    assert(cycle.warm.simulationTime >= 3 && cycle.warm.simulationTime < 3.6);
    assert.deepEqual(cycle.held.map(h => h.label), ['original', 'alternate', 'return'].map(k => cycle.mode + '-held-' + k));
    const decoded = [];
    for (const [i, h] of cycle.held.entries()) {
      assert.deepEqual(await json(join(dir, h.label + '-receipt.json')), h);
      assert.equal(h.before.simulationTime, cycle.warm.simulationTime); assert.equal(h.after.simulationTime, cycle.warm.simulationTime);
      assert.deepEqual(h.after.controls, h.before.controls); assert.equal(h.before.controls.paused, true); assert.equal(h.before.controls.emissionEnabled, true);
      assert.deepEqual(h.before.controls, { ...cycle.warm.controls, emissionReconstruction: false });
      assert.equal(h.optics.options.enabled, i === 1 ? !life : life); assert.equal(h.optics.active, life && i !== 1); assert.equal(h.pair.mode, 'aa'); assert.equal(h.pair.pixels.identical, true); assert.equal(h.pair.pixels.maxAbs, 0);
      const images = [];
      for (const [side, meta] of h.images.entries()) {
        assert.match(meta.file, /^[a-zA-Z0-9_.-]+\.png$/); assert(!unique.has(meta.file)); unique.add(meta.file);
        const data = await bytes(join(dir, meta.file)); assert.equal(data.length, meta.bytes); assert.equal(sha256(data), meta.sha256);
        assert.equal(meta.sha256, side ? h.pair.hashB : h.pair.hashA); const png = utilsBundle.PNG.sync.read(data);
        assert.deepEqual([png.width, png.height], c.shape.canvas.slice(0, 2)); assert.equal(sha256(png.data), meta.pixelSha256);
        images.push(png.data); imageCount++;
      }
      assert.equal(images.length, 2); assert.deepEqual(images[0], images[1]); decoded.push(images[0]); pairCount++;
    }
    assert.deepEqual(decoded[0], decoded[2]); assert.equal(cycle.heldImageChanged, !decoded[0].equals(decoded[1]));
    cycles.push({ mode: cycle.mode, traceSamples: trace.length, wallSeconds: cycle.observation.wallSeconds,
      sampledSimulatedSeconds: cycle.observation.health.simulatedSeconds, finalSavedSimulatedSeconds: cycle.finalDocument.simulationTime,
      cutRequested: cycle.cutRequested, heldImageChanged: cycle.heldImageChanged, exactRollback: true });
  }
  assert.equal(c.video.file, 'native-observation.webm'); const v = await bytes(join(dir, c.video.file)); assert.equal(v.length, c.video.bytes);
  assert.equal(sha256(v), c.video.sha256); assert.equal(c.video.normalWallSpeed, true); assert.equal(c.video.costEvidence, false);
  cells.push({ quality: c.quality, recipe: c.recipe, cycles, png: unique.size });
}
assert.equal(imageCount, r.cases.length * 24); assert.equal(pairCount, r.cases.length * 12);
const review = { method: 'received-native-existing-dye-paths-motion-review-v1', status: 'pass-receipts-only', ...expected,
  readerSha256: sha256(await readFile('scripts/review-native-dye-motion.mjs')), cells, imageCount, pairCount, videos: r.cases.length, cycles: r.cases.length * 4,
  traceSamples, receipts, visualApproval: false, temporalSmoothnessApproved: false, performanceBaseline: false, physicalExtinction: false, windowsNvidia: false };
await writeFile(join(folder, 'review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, imageCount, pairCount, videos: r.cases.length, cycles: r.cases.length * 4, traceSamples, cells }));
