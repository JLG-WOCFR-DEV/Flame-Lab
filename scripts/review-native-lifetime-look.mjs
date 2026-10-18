import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
import { VOLUME_QUALITY_PROFILES } from '../src/volume/quality.ts';
import { VOLUME_SCENE_SCHEMA_VERSION } from '../src/scene/sceneDocument.ts';

const arg = key => { const i = process.argv.indexOf('--' + key); assert(i >= 0 && process.argv[i + 1]); return process.argv[i + 1]; };
const folder = resolve(arg('folder')), expected = { buildId: arg('expected-build'), sourceSha256: arg('expected-source'), outputsSha256: arg('expected-outputs') };
for (const value of Object.values(expected)) assert.match(value, /^[a-f0-9]{64}$/);
const receipts = [];
const bytes = async path => { const data = await readFile(path); receipts.push({ path: relative(process.cwd(), path), bytes: data.length, sha256: sha256(data) }); return data; };
const json = async path => JSON.parse(await bytes(path));
const report = await json(join(folder, 'report.json'));
assert.equal(report.status, 'pass'); assert.deepEqual(report.errors, []);
for (const [key, value] of Object.entries(expected)) assert.equal(report[key], value);
for (const file of report.protocol) assert.equal(sha256(await readFile(file.path)), file.sha256);
assert.equal(report.scope.transientOptionsNotPersisted, true); assert.equal(report.scope.performanceBaseline, false);
assert.equal(report.scope.outputsAndShreddingDisabled, true); assert.equal(report.scope.maxPhaseOvershootSimSeconds, .6);
assert.deepEqual(report.cases.map(c => c.quality + '-' + c.recipe), ['safe-torche', 'safe-animated-jet', 'balanced-torche', 'balanced-animated-jet']);
let pairCount = 0, imageCount = 0;
const cells = [];
for (const c of report.cases) {
  const caseFolder = join(folder, c.quality + '-' + c.recipe);
  assert.deepEqual(await json(join(caseFolder, 'report.json')), c); assert.equal(c.status, 'pass');
  assert.equal(c.source.schemaVersion, VOLUME_SCENE_SCHEMA_VERSION); assert.equal(c.source.simulationTime, 0);
  assert.equal(c.source.quality, c.quality); const profile = VOLUME_QUALITY_PROFILES[c.quality];
  assert.equal(c.source.controls.raySteps, profile.defaultRaySteps); assert.equal(c.source.controls.renderScale, profile.defaultRenderScale);
  assert.equal(c.source.controls.pressureIterations, profile.defaultPressureIterations); assert.equal(c.source.controls.emissionReconstruction, false);
  const used = new Set();
  const pair = async shot => {
    assert(!used.has(shot.label)); used.add(shot.label);
    assert.deepEqual(await json(join(caseFolder, shot.label + '-receipt.json')), shot);
    assert.equal(shot.pair.identicalLooks, true); assert.equal(shot.pair.pixels.identical, true); assert.equal(shot.pair.pixels.maxAbs, 0);
    assert.equal(shot.document.simulationTime, shot.afterDocument.simulationTime);
    const images = [];
    for (const [index, image] of shot.images.entries()) {
      assert.match(image.file, /^[A-Za-z0-9_.-]+\.png$/);
      const data = await bytes(join(caseFolder, image.file)); assert.equal(data.length, image.bytes); assert.equal(sha256(data), image.sha256);
      assert.equal(image.sha256, index ? shot.pair.hashB : shot.pair.hashA);
      const png = utilsBundle.PNG.sync.read(data); assert.equal(sha256(png.data), image.pixelSha256);
      assert.deepEqual([png.width, png.height], [shot.pair.pixels.width, shot.pair.pixels.height]); images.push(png.data); imageCount++;
    }
    assert.equal(images.length, 2); assert.deepEqual(images[0], images[1]); pairCount++;
  };
  assert.deepEqual(c.held.map(s => s.label), ['current', 'transmittance', 'lifetime', 'opacity-low', 'brightness-low', 'lifetime-return', 'transmittance-return', 'current-return']);
  for (const shot of c.held) {
    assert.equal(shot.document.simulationTime, c.warm.simulationTime); assert(c.warm.simulationTime >= 3 && c.warm.simulationTime < 3.6);
    assert.equal(shot.optics.fieldAvailable, true); await pair(shot);
  }
  for (const [a, b] of [['current', 'current-return'], ['transmittance', 'transmittance-return'], ['lifetime', 'lifetime-return']]) {
    assert.equal(c.held.find(s => s.label === a).images[0].pixelSha256, c.held.find(s => s.label === b).images[0].pixelSha256);
  }
  assert.deepEqual(c.cycles.map(x => x.lifespan), [.5, 1, 2]);
  const silhouettes = [];
  for (const cycle of c.cycles) {
    assert.deepEqual(cycle.model, { enabled: true, lifespanSeconds: cycle.lifespan, smokePerSecond: 0, heatTarget: 0,
      heatStrengthPerSecond: 0, expansionPerSecond: 0, shreddingPerSecond: 0, activeBox: false });
    assert.equal(cycle.source.simulationTime, 0); assert.equal(cycle.source.controls.compositeMode, 'transmittance');
    assert.equal(cycle.phases.length, 6); assert.equal(cycle.witnesses.length, 2);
    for (const [index, phase] of cycle.phases.entries()) {
      const target = index < 3 ? [1, 3, 6][index] : cycle.cut.simulationTime + [1, 3, 6][index - 3];
      assert.equal(phase.target, target); assert.equal(phase.document.controls.emissionEnabled, index < 3);
      assert(phase.simulationTime >= target && phase.simulationTime < target + .6);
      assert.equal(phase.simulationTime, phase.document.simulationTime); assert.equal(phase.optics.active, true);
      await pair({ label: phase.label, pair: phase.pair, images: phase.images, document: phase.document,
        afterDocument: phase.afterDocument, optics: phase.optics, health: phase.health });
    }
    for (const witness of cycle.witnesses) {
      const phase = cycle.phases.find(p => p.label === witness.phase); assert(phase);
      await pair(witness.dark); await pair(witness.returned);
      assert.equal(witness.dark.document.simulationTime, phase.simulationTime);
      assert.equal(witness.returned.document.simulationTime, phase.simulationTime);
      assert.equal(witness.dark.optics.options.brightness, 0); assert.equal(witness.dark.optics.options.opacity, .9);
      assert.equal(witness.returned.images[0].pixelSha256, phase.images[0].pixelSha256);
      const lit = utilsBundle.PNG.sync.read(await readFile(join(caseFolder, phase.images[0].file)));
      const dark = utilsBundle.PNG.sync.read(await readFile(join(caseFolder, witness.dark.images[0].file)));
      let changedPixels = 0, peak = 0, sum = 0, minX = lit.width, minY = lit.height, maxX = -1, maxY = -1;
      for (let p = 0; p < lit.width * lit.height; p++) {
        let delta = 0;
        for (let channel = 0; channel < 3; channel++) {
          const value = Math.abs(lit.data[p * 4 + channel] - dark.data[p * 4 + channel]);
          delta = Math.max(delta, value); sum += value; peak = Math.max(peak, value);
        }
        if (delta >= 3) { const x = p % lit.width, y = Math.floor(p / lit.width); changedPixels++;
          minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
      }
      silhouettes.push({ lifespan: cycle.lifespan, phase: phase.phase, actualSimSeconds: phase.simulationTime,
        thresholdCodes8Bit: 3, changedPixels, peakDifference: peak, totalRgbDifference: sum,
        boundsPixels: changedPixels ? [minX, minY, maxX, maxY] : null,
        interpretation: 'visible post-tonemap difference from zero-radiance witness; not physical flame dimensions' });
    }
  }
  assert.equal(used.size, 38); assert.equal(c.rollbackState.active, false);
  assert.equal(c.finalDocument.controls.compositeMode, c.source.controls.compositeMode);
  assert.deepEqual(c.finalDocument.emitters, c.source.emitters);
  assert.equal(c.attestation.identity.buildId, expected.buildId); assert.equal(c.attestation.identity.sourceSha256, expected.sourceSha256);
  assert.deepEqual(c.attestation.renderer, c.attestation.identity); assert.equal(c.attestation.outputsSha256, expected.outputsSha256);
  cells.push({ quality: c.quality, recipe: c.recipe, aaPairs: used.size, silhouettes });
}
const review = { method: 'received-native-lifetime-held-and-cycle-review-v1', status: 'pass-receipts-only', ...expected,
  readerSha256: sha256(await readFile('scripts/review-native-lifetime-look.mjs')), pairCount, imageCount, cells, receipts,
  performanceBaseline: false, visualApproval: false, defaultPromotion: false,
  transientOptionsPersisted: false, exactCrossCaseTimes: false, physicalExtinction: false, windowsNvidia: false };
await writeFile(join(folder, 'review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, imageCount, pairCount, cells: cells.map(c => ({ quality: c.quality, recipe: c.recipe, silhouettes: c.silhouettes })) }));
