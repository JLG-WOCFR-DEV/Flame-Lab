import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve, relative } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256 } from './build-provenance/identity.mjs';
import { VOLUME_QUALITY_PROFILES } from '../src/volume/quality.ts';
import { VOLUME_SCENE_SCHEMA_VERSION } from '../src/scene/sceneDocument.ts';

const arg = key => {
  const i = process.argv.indexOf('--' + key);
  assert(i >= 0 && process.argv[i + 1], `Missing --${key}`);
  return process.argv[i + 1];
};
const folder = resolve(arg('folder'));
const expected = { buildId: arg('expected-build'), sourceSha256: arg('expected-source'), outputsSha256: arg('expected-outputs') };
for (const value of Object.values(expected)) assert.match(value, /^[a-f0-9]{64}$/);
const receipts = [];
async function bytes(path) {
  const value = await readFile(path);
  receipts.push({ path: relative(process.cwd(), path), bytes: value.length, sha256: sha256(value) });
  return value;
}
async function json(path) { return JSON.parse(await bytes(path)); }
const report = await json(join(folder, 'report.json'));
assert.equal(report.status, 'pass');
assert.deepEqual(report.errors, []);
for (const [key, value] of Object.entries(expected)) assert.equal(report[key], value);
assert.equal(report.protocolSha256, sha256(await readFile('scripts/run-native-source-cycle.mjs')));
assert.equal(report.scope.performanceBaseline, false);
assert.equal(report.scope.exactCrossCaseTimes, false);
assert.equal(report.scope.maxPhaseOvershootSimSeconds, .6);
assert.equal(report.scope.hudMetricsWallCadenceMs, 500);
const expectedCases = ['safe-torche', 'safe-animated-jet', 'balanced-torche', 'balanced-animated-jet'];
assert.deepEqual(report.cases.map(c => c.quality + '-' + c.recipe), expectedCases);
let imageCount = 0, pairCount = 0, videoCount = 0;
const cells = [];
for (const c of report.cases) {
  const caseFolder = join(folder, c.quality + '-' + c.recipe);
  assert.deepEqual(await json(join(caseFolder, 'report.json')), c);
  assert.equal(c.status, 'pass');
  assert.equal(c.source.schemaVersion, VOLUME_SCENE_SCHEMA_VERSION);
  assert.equal(c.source.simulationTime, 0);
  assert.equal(c.source.controls.emissionEnabled, true);
  assert.equal(c.source.controls.emissionReconstruction, false);
  assert.equal(c.source.controls.qualityPolicy, 'fixed');
  const profile = VOLUME_QUALITY_PROFILES[c.quality];
  assert.deepEqual(c.initialHealth.grid, [...profile.grid]);
  assert.equal(c.initialHealth.adapter.isFallback, false);
  assert.equal(c.source.controls.raySteps, profile.defaultRaySteps);
  assert.equal(c.source.controls.renderScale, profile.defaultRenderScale);
  assert.equal(c.source.controls.pressureIterations, profile.defaultPressureIterations);
  const uniqueFiles = new Set();
  async function image(meta, dimensions) {
    assert.match(meta.file, /^[A-Za-z0-9_.-]+\.png$/);
    assert(!uniqueFiles.has(meta.file), `Duplicate received image ${meta.file}`);
    uniqueFiles.add(meta.file);
    const value = await bytes(join(caseFolder, meta.file));
    assert.equal(value.length, meta.bytes);
    assert.equal(sha256(value), meta.sha256);
    const png = utilsBundle.PNG.sync.read(value);
    assert.deepEqual([png.width, png.height], dimensions);
    assert.equal(sha256(png.data), meta.pixelSha256);
    imageCount++;
    return png;
  }
  async function pair(label, shot) {
    assert.deepEqual(await json(join(caseFolder, label + '-receipt.json')), shot);
    assert.equal(shot.pair.mode, 'aa');
    assert.equal(shot.pair.identicalLooks, true);
    assert.equal(shot.pair.pixels.identical, true);
    assert.equal(shot.pair.pixels.maxAbs, 0);
    const dimensions = [shot.pair.pixels.width, shot.pair.pixels.height];
    assert.equal(shot.images.length, 2);
    const [a, b] = await Promise.all(shot.images.map(meta => image(meta, dimensions)));
    assert.deepEqual(a.data, b.data, 'Received A/A pixels differ');
    assert.equal(shot.images[0].sha256, shot.pair.hashA);
    assert.equal(shot.images[1].sha256, shot.pair.hashB);
    pairCount++;
  }
  assert.equal(c.phases.length, 22);
  for (let i = 0; i < 13; i++) {
    const p = c.phases[i];
    assert.equal(p.target, i * .5);
    assert.equal(p.emissionEnabled, true);
    assert(p.simulationTime >= p.target && p.simulationTime < p.target + .6);
    await pair('source-' + String(p.target).replace('.', 'p'), { pair: p.pair, images: p.images, health: p.health });
  }
  assert.equal(c.detail.length, 2);
  for (const d of c.detail) {
    assert.equal(d.document.simulationTime, c.steadyDocument.simulationTime);
    assert.equal(d.document.controls.emissionReconstruction, d.enabled);
    await pair(d.mode, { pair: d.pair, images: d.images, health: d.health });
  }
  assert.equal(c.detail[0].mode, 'linear');
  assert.equal(c.detail[0].enabled, true);
  assert.equal(c.detail[1].mode, 'rollback');
  assert.equal(c.detail[1].enabled, false);
  assert.equal(c.detail[1].images[0].pixelSha256, c.phases[12].images[0].pixelSha256);
  await pair('after-camera-return', c.afterCameraReturn);
  assert.equal(c.views.length, 6);
  for (const [i, view] of c.views.entries()) {
    assert.equal(view.id, ['a', 'b', 'c'][Math.floor(i / 2)]);
    assert.equal(view.plate, i % 2 ? 'light' : 'dark');
    assert.equal(view.color, i % 2 ? '#e7e4db' : '#050508');
    assert.equal(view.download.state, 'completed');
    assert.equal(view.download.bytes, view.bytes);
    assert.equal(view.download.suggestedFile, view.artifact.fileName);
    assert.equal(view.file, view.download.file);
    await image(view, [1280, 720]);
    if (i % 2) assert.notEqual(view.pixelSha256, c.views[i - 1].pixelSha256, 'Light and dark plates must differ');
  }
  assert.equal(c.cut.simulationTime, c.steadyDocument.simulationTime);
  assert.equal(c.cut.controls.emissionEnabled, false);
  assert.deepEqual(c.cut.emitters, c.steadyDocument.emitters);
  for (const [i, delta] of [.5, 1, 2, 3, 4, 5, 6, 8, 10].entries()) {
    const p = c.phases[13 + i];
    assert.equal(p.phase, 'residual');
    assert.equal(p.deltaAfterCut, delta);
    assert.equal(p.target, c.cut.simulationTime + delta);
    assert.equal(p.emissionEnabled, false);
    assert(p.simulationTime >= p.target && p.simulationTime < p.target + .6);
    await pair('residual-' + delta, { pair: p.pair, images: p.images, health: p.health });
  }
  assert.equal(c.continuous.startHealth.simulatedSeconds, 0);
  assert.equal(c.continuous.cutMetrics.emissionEnabled, false);
  assert(c.continuous.cutHealth.simulatedSeconds >= 6);
  assert(c.continuous.endHealth.simulatedSeconds >= c.continuous.cutHealth.simulatedSeconds + 10);
  assert.equal(c.finalDocument.controls.emissionReconstruction, false);
  assert.equal(c.finalDocument.controls.emissionEnabled, false);
  assert.equal(c.finalDocument.controls.paused, true);
  assert.equal(c.continuous.endHealth.deviceLost, false);
  const video = await bytes(join(caseFolder, c.video.file));
  assert.equal(video.length, c.video.bytes);
  assert.equal(sha256(video), c.video.sha256);
  videoCount++;
  assert.equal(c.attestation.identity.buildId, expected.buildId);
  assert.deepEqual(c.attestation.renderer, c.attestation.identity);
  assert.equal(c.attestation.identity.sourceSha256, expected.sourceSha256);
  assert.equal(c.attestation.outputsSha256, expected.outputsSha256);
  cells.push({ quality: c.quality, recipe: c.recipe, phases: c.phases.length,
    actualCutSimSeconds: c.cut.simulationTime, linearImageChanged: c.linearImageChanged, receivedImages: uniqueFiles.size });
}
const review = { status: 'pass-receipts-only', method: 'received-native-source-cycle-review-v1', ...expected,
  readerSha256: sha256(await readFile('scripts/review-native-source-cycle.mjs')), cells,
  imageCount, pairCount, videoCount, receipts,
  visualApproval: false, performanceBaseline: false, physicalExtinction: false, windowsNvidia: false };
await writeFile(join(folder, 'review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, imageCount, pairCount, videoCount, cells }));
