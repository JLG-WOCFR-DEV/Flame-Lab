import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'vite';
import { fingerprintRuntimeSource } from './build-provenance/identity.mjs';

const base = 'artifacts/video-realism-reference-2026-10-14';
const hash = b => createHash('sha256').update(b).digest('hex');
const evidence = JSON.parse(await readFile(base + '/report-v2.json', 'utf8'));
assert.equal(hash(await readFile(evidence.sourcePath)), evidence.sourceSha256);
assert.equal(new Set(evidence.frames.map(f => f.sha256)).size, 24);
for (const frame of evidence.frames) {
  assert.equal(hash(await readFile(frame.path)), frame.sha256);
  assert(Math.abs(frame.actualTimeSeconds - frame.requestedTimeSeconds) < .05);
}
const before = await fingerprintRuntimeSource(process.cwd());
const vite = await createServer({ root: process.cwd(), logLevel: 'silent', server: { middlewareMode: true } });
const cases = [];
await mkdir(base + '/staging-v2');
try {
  const { DEFAULT_VOLUME_CONTROLS: defaults } = await vite.ssrLoadModule('/src/components/volumeControlConfig.ts');
  const { createCandleMatchReferenceScene, CANDLE_MATCH_REFERENCE_CAMERA: camera, CANDLE_MATCH_REFERENCE_METHOD: method } =
    await vite.ssrLoadModule('/scripts/fixtures/candle-match-reference-scene-v2.ts');
  const { sanitizeVolumeSceneDocument } = await vite.ssrLoadModule('/src/scene/sceneDocument.ts');
  const { encodeVolumeSceneBundle, decodeVolumeSceneBundle } = await vite.ssrLoadModule('/src/scene/scenePersistence.ts');
  const { VOLUME_QUALITY_PROFILES } = await vite.ssrLoadModule('/src/volume/quality.ts');
  const { generateBlackbodyLut } = await vite.ssrLoadModule('/src/volume/blackbody.ts');
  const { applyFuelReaction } = await vite.ssrLoadModule('/src/interactions/fuelReactionModel.ts');
  for (const quality of ['safe', 'balanced']) {
    const snapshot = createCandleMatchReferenceScene(defaults, quality, '0.6.6-alpha.3');
    const clean = sanitizeVolumeSceneDocument(snapshot.document, defaults);
    assert.deepEqual(clean, snapshot.document, 'Scene must survive sanitization without hidden clamping');
    assert.equal(clean.emitters.length, 2); assert.equal(clean.emitters[1].lifecycle, 'off');
    assert.equal(clean.emitters[1].settings.surfaceEmissionRate, 0); assert.equal(clean.emitters[1].settings.temperature, 0);
    assert.equal(clean.controls.timelineEnabled, false); assert.equal(clean.controls.collisionsEnabled, false);
    assert.equal(clean.controls.turbulence, 0); assert.deepEqual(clean.controls.flowForces, []);
    const original = JSON.stringify(defaults);
    const independent = createCandleMatchReferenceScene(defaults, quality, '0.6.6-alpha.3');
    snapshot.document.emitters[0].settings.directionalSource.radius = 2;
    assert.equal(independent.document.emitters[0].settings.directionalSource.radius, .25);
    assert.equal(JSON.stringify(defaults), original);
    const blob = await encodeVolumeSceneBundle({ document: clean, assets: [] });
    const raw = Buffer.from(await blob.arrayBuffer());
    const decoded = await decodeVolumeSceneBundle(blob, defaults);
    assert.deepEqual(decoded.document, clean); assert.equal(decoded.assets.length, 0);
    assert.equal(decoded.fields, undefined);
    const path = base + '/staging-v2/candle-match-' + quality + '.flame-scene';
    await writeFile(path, raw, { flag: 'wx' });
    await writeFile(base + '/staging-v2/candle-match-' + quality + '.json', JSON.stringify(clean, null, 2) + '\n', { flag: 'wx' });
    const grid = VOLUME_QUALITY_PROFILES[quality].grid;
    const cell = [clean.controls.domainWidth, clean.controls.domainHeight, clean.controls.domainDepth].map((s, k) => s / grid[k]);
    cases.push({ quality, method, path, sha256: hash(raw), camera, grid,
      voxels: grid.reduce((a, b) => a * b), domain: [6, 6, 8], cellSizeWorld: cell,
      wickSourceDiameterInCells: cell.map(s => .5 / s),
      sourceParametersNotVisuallyQualified: true, nativeUi: false, gpuAllocated: false,
      contactIgnitionImplemented: false, blueEnvelopeImplemented: false });
  }
  const lut = generateBlackbodyLut(); let maxBlueToRed = 0;
  for (let i = 0; i < lut.length; i += 4) maxBlueToRed = Math.max(maxBlueToRed, lut[i + 2] / lut[i]);
  const cold = { density: 0, temperature: 0, age: 0, fuel: 1 };
  assert.deepEqual(applyFuelReaction(cold, 0, 1 / 120), cold);
  const neighborIgnited = applyFuelReaction(cold, .49, 1 / 120);
  assert(neighborIgnited.fuel < 1 && neighborIgnited.temperature > 0);
  const after = await fingerprintRuntimeSource(process.cwd()); assert.equal(after.value, before.value);
  const report = { method: 'candle-match-reference-cold-staging-and-existing-CPU-path-audit-v1', status: 'pass-CPU-staging-only',
    referenceSha256: evidence.sourceSha256, durationSeconds: evidence.durationSeconds, distinctReviewedFrames: 24,
    sourceBefore: before, sourceAfter: after, cases,
    existingCpuPath: { blackbodyRangeK: [800, 6500], maxBlueToRedLinear: maxBlueToRed,
      coldFuelUnchanged: true, neighborIgnitedAtModelTemperature: .49,
      neighborIgnited, materialHeatFromGasImplementedByThisLot: false,
      calibratedPhysics: false, CPUDoesNotCertifyGPU: true },
    runtimeModified: false, appLibraryImported: false, nativeVisualAcceptance: false,
    cameraStoredInSeparateRecipeReport: true, formatChanged: false, bundleVersion: 2, sceneVersion: 9,
    windowsNvidia: false };
  await writeFile(base + '/staging-v2/report.json', JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ status: report.status, cases: cases.length, maxBlueToRed, runtimeSource: after.value }));
} finally { await vite.close(); }
