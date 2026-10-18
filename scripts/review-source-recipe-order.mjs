/** Independent reader for portable sources and explicit runtime receipts. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
import { SOURCE_RECIPES, sourceRecipeEmitterId } from '../src/workbench/sourceRecipes.ts';
import { VOLUME_QUALITY_PROFILES } from '../src/volume/quality.ts';
const root = resolve('artifacts/plan-codex-2026-10-16/3.1/source-order');
const json = async p => JSON.parse(await readFile(join(root, p), 'utf8'));
const source = await fingerprintRuntimeSource(process.cwd()), native = await json('green/report.json'), heights = await json('heights/report.json'), legacy = await json('legacy/report.json');
for (const r of [native, heights, legacy]) {
  assert.equal(r.result, 'PASS'); assert.deepEqual(r.errors, []);
  assert.equal(r.source.value, source.value); assert.equal(r.sourceAfter.value, source.value);
}
const before = await json('refusals/before/report.json'), beforePerf = await json('refusals/before-perf/report.json');
assert.equal(before.result, 'FAIL'); assert.equal(beforePerf.result, 'FAIL');
assert.equal(before.source.value, beforePerf.source.value); assert.notEqual(before.source.value, source.value);
const files = [];
for (const entry of SOURCE_RECIPES) {
  const r = native.cases.find(r => r.id === entry.id && r.quality === 'safe'); assert(r.afterPlume && r.afterCandle && r.nativeImport && r.history);
  const bytes = await readFile(join(root, 'green', entry.id, 'flame-lab.config.json')), config = JSON.parse(bytes);
  const bundle = await readFile(join(root, 'green', entry.id, 'scene.flame-scene'));
  const header = JSON.parse(bundle.subarray(16, 16 + bundle.readUInt32LE(12)));
  assert.equal(config.schemaVersion, 1); assert.equal(config.bundle.schemaVersion, 2); assert.equal(bundle.readUInt32LE(8), 2);
  assert.equal(sha256(bytes), r.jsonSha256); assert.equal(sha256(bundle), r.bundleSha256); assert.equal(sha256(bundle), config.bundle.sha256);
  assert.deepEqual(header.scene.controls, r.baselineControls); assert.equal(header.scene.simulationTime, 0);
  assert.equal(header.scene.emitters[0].id, sourceRecipeEmitterId(entry.id)); assert.equal(header.scene.emitters[0].source, 'sphere');
  assert.equal(header.scene.controls.miniatureDomain, false); assert.equal(header.scene.controls.volumeEmissionGain, 1);
  files.push({ id: entry.id, jsonSha256: r.jsonSha256, bundleSha256: r.bundleSha256 });
}
assert.equal(native.cases.length, 6);
for (const r of native.cases.filter(r => r.quality !== 'safe')) {
  const p = VOLUME_QUALITY_PROFILES[r.quality]; assert.equal(r.budgetPolicy, 'fixed');
  assert.equal(r.controls.raySteps, p.defaultRaySteps); assert.equal(r.controls.renderScale, p.defaultRenderScale);
  assert.equal(r.renderBudget.steps, p.defaultRaySteps); assert.equal(r.renderBudget.scale, p.defaultRenderScale);
}
const oldBytes = await readFile(join(root, 'refusals/before/legacy-source/scene.flame-scene'));
assert.equal(sha256(oldBytes), before.baselineExport.bundleSha256); assert.equal(sha256(oldBytes), native.legacySource.bundleSha256);
assert(native.legacySource.controlsUnchanged && native.legacySource.emittersUnchanged);
assert.equal(legacy.legacy.length, 6); for (const r of legacy.legacy) { assert(r.aa.pixels.identical); assert.equal(r.aa.hashA, r.expected); }
const h = await json('heights/review.json'); assert.equal(h.result, 'PASS'); assert.equal(h.valuesRead, 16777216); assert.equal(h.scenes.length, 4);
for (const r of [beforePerf, native]) { assert.deepEqual(r.performanceContext.canvas, [1279, 852]); assert.equal(r.performanceContext.steps, 40); assert.equal(r.performanceContext.scale, .42); }
const p = native.sourcePerformance, b = beforePerf.sourcePerformance;
assert(p.medianFps >= 55 && p.p95 <= 20 || p.mean <= b.mean * 1.1);
assert.equal(heights.performanceContext.raySteps, 40); assert.equal(heights.performanceContext.renderScale, .42);
const result = { result: 'PASS', beforeSourceSha256: before.source.value, sourceSha256: source.value, files,
  historyPairs: 4, profileCases: 6, historicalAa: 6, oldSourceFileUnchanged: true, halfValuesRead: h.valuesRead,
  beforePerformance: b, performance: p, meanChangePercent: (p.mean / b.mean - 1) * 100,
  heights: h.scenes.map(({ id, metric, meanTip, meanWithinTarget, topBelowDiagnosticRed }) => ({ id, metric, meanTip, meanWithinTarget, topBelowDiagnosticRed })),
  scope: 'New source recipes independent of preceding card, portable files and fixed-policy budgets verified. Source heights recorded for next framing step; no visual, physical or Windows GO.' };
await writeFile(join(root, 'review.json'), JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result));
