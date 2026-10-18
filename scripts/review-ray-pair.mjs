import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, basename } from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { sha256, fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const folder = process.argv[2], bytes = await readFile(join(folder, 'report.json')), r = JSON.parse(bytes);
assert.equal(r.status, 'received-review-pending'); assert.deepEqual(r.errors, []);
const source = '633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f';
assert.equal(r.sourceBefore.value, source); assert.equal(r.sourceAfter.value, source); assert.equal((await fingerprintRuntimeSource(process.cwd())).value, source);
for (const p of r.protocol) assert.equal(sha256(await readFile(p.path)), p.sha256);
const refBytes = await readFile(r.reference.path); assert.equal(sha256(refBytes), r.reference.sha256);
const prior = JSON.parse(refBytes).cases.find(c => c.quality === 'safe' && c.recipe === 'animated-jet');
const gauss = [.5 - Math.sqrt(3) / 6, .5 + Math.sqrt(3) / 6];
const weight = (sigma, distance) => sigma === 0 ? distance : -Math.expm1(-sigma * distance) / sigma;
const close = (a, b, bound) => assert(Number.isFinite(a) && Math.abs(a - b) <= bound, `${a} vs ${b}, bound ${bound}`);
const analytic = (field, sigma) => { if (field === 'constant') return weight(sigma, 2);
  const n = 8192, h = 2 / n; let sum = 0;
  for (let i = 0; i <= n; i++) { const s = i * h; sum += (1 + (1 - s) ** 2) * Math.exp(-sigma * s) * (i === 0 || i === n ? 1 : i % 2 ? 4 : 2); }
  return sum * h / 3; };
assert.equal(r.numeric.records.length, 18); let maxDiscreteError = 0; const numerical = [];
for (const p of r.numeric.records) {
  const sites = p.mode === 'gauss-pair4' ? gauss : [.25, .75], ds = .25; let value = 0;
  for (let i = 0; i < 8; i++) {
    const sample = p.mode === 'midpoint8' ? (i + .5) * ds : (Math.floor(i / 2) + sites[i % 2]) * .5;
    const j = p.field === 'constant' ? 1 : 1 + (1 - sample) ** 2;
    value += j * weight(p.sigma, ds) * Math.exp(-p.sigma * i * ds);
  }
  const expected = [value * .02, value * .01, value * .005, -Math.expm1(-p.sigma * 2)];
  assert.deepEqual(p.shots[0], p.shots[1]);
  for (const shot of p.shots) for (let a = 0; a < 4; a++) { const error = Math.abs(shot[a] - expected[a]);
    maxDiscreteError = Math.max(maxDiscreteError, error); close(shot[a], expected[a], .000003); }
  const trueIntegral = analytic(p.field, p.sigma) * .02;
  numerical.push({ field: p.field, sigma: p.sigma, mode: p.mode, actualRed: p.shots[0][0], analyticRed: trueIntegral,
    analyticError: Math.abs(p.shots[0][0] - trueIntegral) });
}
const poly = numerical.filter(p => p.field === 'quadratic' && p.sigma === 0);
assert(poly.find(p => p.mode === 'gauss-pair4').analyticError < poly.find(p => p.mode === 'midpoint8').analyticError / 20);
assert.deepEqual(r.numeric.cleanup, { targetDisposed: 1, materialDisposed: 1, geometryDisposed: 1 });
const s = r.result; assert.deepEqual(s.fieldHashesBefore, s.fieldHashesAfter); assert.deepEqual(s.fieldHashesBefore, prior.series[0].fieldHashesBefore);
assert.equal(Object.keys(s.fieldHashesBefore).length, 7); assert.deepEqual(s.camera, prior.prepared.camera); close(s.clock, 3, 1e-8);
for (const v of Object.values(s.status)) assert.equal(v, true); assert.deepEqual(s.errors, []);
assert.deepEqual(s.records.map(p => p.mode), ['original', 'double', 'matched-double', 'midpoint-pair', 'gauss-pair', 'return']);
let pngCount = 0, aaPairs = 0; const names = new Set();
for (const p of s.records) {
  const steps = p.mode.includes('double') ? 80 : 40;
  assert.equal(p.requestedSteps, steps); assert.equal(p.effectiveSteps, steps); assert.equal(p.materialSteps, steps);
  assert.equal(p.maxSamples, p.mode.endsWith('-pair') ? steps * 2 : steps); assert.equal(p.optics.active, true);
  assert.deepEqual(p.targets, { scene: [879, 779], volume: [369, 327] });
  for (const shot of p.shots) { const m = shot.png; assert.equal(basename(m.file), m.file); assert(!names.has(m.file)); names.add(m.file);
    const b = await readFile(join(folder, m.file)), png = utilsBundle.PNG.sync.read(b); assert.equal(b.length, m.bytes);
    assert.equal(sha256(b), m.sha256); assert.equal(sha256(png.data), m.pixelSha256); assert.deepEqual([png.width, png.height], [879, 779]);
    assert(shot.calls >= 3); pngCount++; }
  assert(p.shots[1].frame > p.shots[0].frame); assert.equal(p.shots[0].png.pixelSha256, p.shots[1].png.pixelSha256); aaPairs++;
}
assert.equal(s.records[0].shots[0].png.pixelSha256, s.records[5].shots[0].png.pixelSha256);
assert.equal(s.records[0].shots[0].png.pixelSha256, prior.series[0].records.find(p => p.mode === 'original' && p.rayBudget === 40).shots[0].png.pixelSha256);
for (const c of r.cleanup) assert.deepEqual(c, { disposed: true, timestampDrained: true, deviceDestroyed: true });
const review = { method: 'received-ray-two-site-half-segment-pilot-review-v1', status: 'pass-scoped-shader-numeric-and-receipt',
  sourceSha256: source, reportSha256: sha256(bytes), readerSha256: sha256(await readFile(import.meta.filename)),
  counts: { numericCases: 18, numericAaPairs: 18, pngCount, aaPairs, returnPairs: 1, referencePairs: 1, fieldPairs: 7 },
  maxDiscreteError, numerical, scope: { ...r.scope, independentCpuTransferReference: true, shaderFloatPixelsReceived: true,
    exactVariableMediumGaussClaimed: false, actualPerRaySampleCountsObserved: false } };
await writeFile(join(folder, 'review.json'), JSON.stringify(review, null, 2) + '\n'); console.log(JSON.stringify({ status: review.status, counts: review.counts, maxDiscreteError, numerical }));
