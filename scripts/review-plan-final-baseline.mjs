/** Re-read the final production windows and retain absolute refusals explicitly. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fingerprintRuntimeSource } from './build-provenance/identity.mjs';
import { verifyCurrentDesktopBuild } from './build-provenance/preflight.mjs';

const root = resolve('artifacts/plan-codex-2026-10-16/5.1');
const read = async p => JSON.parse(await readFile(join(root, p), 'utf8'));
const before = await read('shared-load-before/report.json');
const after = await read('shared-load-after/report.json');
const current = await fingerprintRuntimeSource(process.cwd());
const build = await verifyCurrentDesktopBuild(process.cwd());
assert.equal(after.sourceSha256, current.value);
assert.equal(after.buildId, build.identity.buildId);
assert.equal(after.sourceSha256, build.identity.sourceSha256);
assert.equal(before.sourceSha256, 'fdc2dca1f620d2961a61bddab6533eacba84320fb596ba064acc40ffd5fbb442');
assert.equal(after.sourceSha256, '191b50ccf1bc0f15e80fcd7db44748e55d36d877f6351bfd4aa8129e158bd874');
assert.deepEqual(execFileSync('git', ['diff', '--name-only', '23e1fdc', '--', 'src', 'public'], { encoding: 'utf8' }).trim().split('\n'), ['src/volume/engine/volumeEmitterSceneOps.ts']);
assert.equal(before.result, 'NO-GO');
assert.equal(after.result, 'PASS');
assert.equal(after.observationOnly, false);
assert.equal((await read('native/visual-review.json')).result, 'NO-GO');
assert.equal((await read('native-final/report.json')).result, 'FAIL');
const rows = [];
const penetrationWarning = 'Pénétration de frontière : Le seuil reste provisoire jusqu’à la première baseline NVIDIA réelle.';
const smokeWarning = 'Fumée dans le solide : Cette métrique emploie la fraction solide heuristique et doit être calibrée sur GPU réel.';
const fpsWarning = 'Framerate médian : La performance dépend du profil, de la taille du canvas et du GPU.';
for (const report of [before, after]) {
  assert.equal(report.cases.length, 4);
  assert.equal(report.sharedMachine, true);
  assert.equal(report.windowsQualification, false);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.cases.map(c => c.quality + '/' + c.scene).sort(), ['balanced/default', 'balanced/welcome', 'safe/default', 'safe/welcome']);
  for (const c of report.cases) {
    assert.equal(c.attestation.identity.sourceSha256, report.sourceSha256);
    assert.equal(c.attestation.identity.buildId, report.buildId);
    assert.deepEqual(c.attestation.renderer, c.attestation.identity);
    const p = c.performance, s = p.endSnapshot;
    assert.deepEqual(p.viewport, [1280, 900, 1]);
    assert(p.durationMs >= 10000 && p.samples > 0 && p.mean > 0 && Number.isFinite(p.p95) && p.p95 > 0 && Number.isFinite(p.medianFps) && p.medianFps > 0);
    assert(Math.abs(p.simulatedSecondsPerRealSecond - (p.simulationEnd - p.simulationStart) / (p.durationMs / 1000)) < 1e-12);
    assert(p.simulatedSecondsPerRealSecond > 0);
    assert.equal(s.quality, c.quality);
    assert.deepEqual([s.canvasWidth, s.canvasHeight], [1279, 852]);
    assert.equal(s.estimatedWorkingSetMiB, c.quality === 'safe' ? 64.98984375 : 126.609375);
    assert.equal(s.gpuResources.coverage, 'three-managed');
    assert(s.gpuResources.totalMiB > 0);
    assert(s.effectiveRaySteps >= 8 && s.effectiveRaySteps <= s.raySteps);
    assert(s.effectiveRenderScale > 0 && s.effectiveRenderScale <= s.renderScale);
    const f = c.fixtureBaseline;
    assert.equal(f.fixture, 'teapot');
    assert.equal(f.outcome, 'conditional-go');
    const expectedWarnings = c.quality === 'balanced' && c.scene === 'welcome' ? [fpsWarning] : [penetrationWarning, fpsWarning];
    if (report === before && c.quality === 'safe' && c.scene === 'default') expectedWarnings.splice(1, 0, smokeWarning);
    assert.deepEqual(f.warnings, expectedWarnings);
    assert.deepEqual(f.errors, []); assert.deepEqual(f.runtimeIssues, []);
    assert.deepEqual([f.restoration.attempted, f.restoration.succeeded, f.restoration.preservedFieldsRequested], [true, true, true]);
    const authored = a => a.emitters.map(e => ({ id: e.id, settings: e.settings, transform: e.transform, material: e.material, lifecycle: e.lifecycle, envelope: e.envelope }));
    assert.deepEqual(authored(c.before), authored(c.after));
    const paths = ['measured-scene.png', 'fixture-baseline.png'];
    if (c.scene === 'welcome') {
      assert(c.timing.ignitionAfterFirstReadyMs >= 0 && c.timing.ignitionAfterFirstReadyMs <= 3000);
      paths.push('welcome-at-three-seconds.png');
    }
    for (const name of paths) {
      const bytes = await readFile(join(root, report === before ? 'shared-load-before' : 'shared-load-after', c.quality + '-' + c.scene, name));
      assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
      assert(bytes.length > 1000 && bytes.readUInt32BE(16) > 0 && bytes.readUInt32BE(20) > 0);
    }
    if (report === after) {
      const prior = before.cases.find(b => b.quality === c.quality && b.scene === c.scene).performance;
      const delta = 100 * (p.mean / prior.mean - 1);
      assert(Math.abs(delta - c.performanceAcceptance.meanChangePercent) < 1e-10);
      const absolute = p.medianFps >= 55 && p.p95 <= 20;
      assert.equal(c.performanceAcceptance.absolute, absolute);
      assert.equal(c.performanceAcceptance.accepted, true);
      if (c.quality === 'safe') assert(absolute || delta <= 10);
      rows.push({ quality: c.quality, scene: c.scene, medianFps: p.medianFps, p95Ms: p.p95, meanMs: p.mean, priorMeanMs: prior.mean, meanChangePercent: delta, clock: p.simulatedSecondsPerRealSecond, nominalMiB: s.estimatedWorkingSetMiB, threeManagedMiB: s.gpuResources.totalMiB, publishedAutoSteps: s.effectiveRaySteps, publishedAutoScale: s.effectiveRenderScale, absoluteTargetMet: absolute, fixtureWarnings: f.warnings, timing: c.timing ?? null });
    }
  }
}
const green = await read('source-disk/green/report.json');
assert.equal(green.result, 'PASS');
assert.equal(green.source.value, current.value); assert.equal(green.sourceAfter.value, current.value);
assert.equal(green.cases.length, 3);
for (const c of green.cases) assert.deepEqual(c.baseline.groundMaterials, [{ visible: true, opacity: 0, colorWrite: false, depthWrite: false }]);
const legacy = await read('source-disk/legacy/report.json');
assert.equal(legacy.result, 'PASS'); assert.equal(legacy.source.value, current.value); assert.equal(legacy.legacy.length, 6);
for (const c of legacy.legacy) { assert.equal(c.aa.hashA, c.expected); assert.equal(c.aa.hashB, c.expected); assert.equal(c.aa.pixels.maxAbs, 0); }
for (const p of ['source-disk/sources/report.json', 'source-disk/native/report.json']) { const r = await read(p); assert.equal(r.result, 'PASS'); assert.equal(r.source.value, current.value); assert.deepEqual(r.errors, []); }
const result = { result: 'PASS_RELATIVE_GUARD', runtimeSourceSha256: current.value, buildId: after.buildId, referenceBuildId: before.buildId, absoluteSafeTargetMet: rows.filter(r => r.quality === 'safe').every(r => r.absoluteTargetMet), sharedMachine: true, isolatedCausalCost: false, windowsQualification: false, fixtureOutcome: 'conditional-go', rows, historicalExactPairs: 6, scope: 'Current default and welcome desktop scenes; Auto budgets published at window end, not quantized pass resolution. Absolute and fixed-budget refusals retained. Memory is nominal and Three-managed estimates, not physical VRAM.' };
await mkdir(root, { recursive: true });
await writeFile(join(root, 'final-review.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
