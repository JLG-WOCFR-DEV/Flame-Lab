/** Independent portable-file and runtime receipt reader, not a visual GO. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
import { VOLUME_QUALITY_PROFILES } from '../src/volume/quality.ts';
const root = resolve(process.env.FLAME_QA_OUTPUT ?? 'artifacts/plan-codex-2026-10-16/3.1/scene-order');
const json = async p => JSON.parse(await readFile(join(root, p), 'utf8'));
const source = await fingerprintRuntimeSource(process.cwd());
const native = await json('green/report.json'), legacy = await json('legacy/report.json'), heights = await json('heights/report.json');
for (const r of [native, legacy, heights]) {
  assert.equal(r.result, 'PASS'); assert.deepEqual(r.errors, []);
  assert.equal(r.source.value, source.value); assert.equal(r.sourceAfter.value, source.value);
}
const files = [];
for (const r of native.cases.filter(c => c.quality === 'safe')) {
  assert(r.afterPlume && r.afterCandle && r.history && r.nativeImport);
  const configBytes = await readFile(join(root, 'green', r.id, 'flame-lab.config.json'));
  const bundle = await readFile(join(root, 'green', r.id, 'scene.flame-scene'));
  const config = JSON.parse(configBytes), header = JSON.parse(bundle.subarray(16, 16 + bundle.readUInt32LE(12)));
  assert.equal(config.schemaVersion, 1); assert.equal(bundle.readUInt32LE(8), 2); assert.equal(config.bundle.schemaVersion, 2);
  assert.equal(sha256(configBytes), r.jsonSha256); assert.equal(sha256(bundle), r.bundleSha256); assert.equal(sha256(bundle), config.bundle.sha256);
  assert.deepEqual(header.scene.controls, r.baselineControls);
  assert.equal(header.scene.simulationTime, 0); assert.equal(header.scene.controls.miniatureDomain, false);
  files.push({ id: r.id, jsonSha256: r.jsonSha256, bundleSha256: r.bundleSha256 });
}
assert.equal(files.length, 3); assert.equal(native.cases.length, 5);
for (const r of native.cases.filter(c => c.quality !== 'safe')) {
  const p = VOLUME_QUALITY_PROFILES[r.quality];
  assert(r.afterCandle); assert.equal(r.controls.raySteps, p.defaultRaySteps); assert.equal(r.controls.renderScale, p.defaultRenderScale);
}
assert.equal(legacy.legacy.length, 6);
for (const r of legacy.legacy) { assert(r.aa.pixels.identical); assert.equal(r.aa.hashA, r.expected); }
const h = await json('heights/review.json'); assert.equal(h.result, 'PASS'); assert.equal(h.scenes.length, 9);
assert.equal(h.valuesRead, 37748736); assert(h.scenes.every(s => s.topBelowDiagnosticRed));
const p = heights.performance, context = heights.performanceContext;
assert(p.medianFps >= 55 && p.intervalP95Ms <= 20);
assert.equal(context.raySteps, 40); assert.equal(context.renderScale, .42); assert.deepEqual(context.canvas, [1279, 852]);
const result = { result: 'PASS', sourceSha256: source.value, files, historyPairs: 3, historicalAa: 6, qualityChecks: 5,
  performance: p, context, halfValuesRead: h.valuesRead,
  heights: h.scenes.map(({ id, meanTip, meanWithinTarget }) => ({ id, meanTip, meanWithinTarget })),
  scope: 'New guided scenes start independently of prior cards; cold files, history and prior renders verified. Heights recorded, not globally approved; no causal cost or Windows claim.' };
await writeFile(join(root, 'review.json'), JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result));
