import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, writeFile, copyFile, lstat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { sha256, fingerprintRuntimeSource, verifyBuildManifest } from './build-provenance/identity.mjs';

const root = process.cwd(), base = resolve('artifacts/native-lifetime-look-2026-10-13');
const destination = join(base, 'evidence-scoped-r1');
assert.equal(await lstat(destination).then(() => true, () => false), false, 'Archive already exists');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const manifest = await json(resolve('dist/flame-lab-build.json'));
await verifyBuildManifest(root, resolve('dist'), manifest.recipe);
assert.equal(manifest.identity.buildId, '5213833f2c6ee6a7743ae39590bb6e2806e0135865bf69ae0a95d468a013b085');
for (const [file, id] of [['full-r3-wait.json', 'tmp_4bff264e'], ['cost-r1-wait.json', 'tmp_658d3220'], ['paused-light-build-wait.json', 'tmp_6b8c0024']]) {
  const terminal = await json(join(base, 'operations', file));
  assert.equal(terminal.id, id); assert.equal(terminal.exitCode, 0);
}
const look = await json(join(base, 'full-r3/review.json'));
const cost = await json(join(base, 'cost-r1/review.json'));
assert.equal(look.status, 'pass-receipts-only'); assert.equal(cost.status, 'pass-measured-no-promotion');
assert.equal(look.imageCount, 304); assert.equal(look.pairCount, 152); assert.equal(cost.windowCount, 24);
for (const review of [look, cost]) {
  assert.equal(review.buildId, manifest.identity.buildId);
  assert.equal(review.sourceSha256, manifest.source.value);
  assert.equal(review.outputsSha256, manifest.outputs.value);
  for (const receipt of review.receipts) assert.equal(sha256(await readFile(resolve(receipt.path))), receipt.sha256, receipt.path);
}
for (const [folder, collector, reader] of [['full-r3', 'run-native-lifetime-look.mjs', 'review-native-lifetime-look.mjs'], ['cost-r1', 'run-native-lifetime-cost.mjs', 'review-native-lifetime-cost.mjs']]) {
  const report = await json(join(base, folder, 'report.json')), review = await json(join(base, folder, 'review.json'));
  assert.equal(report.status, 'pass');
  for (const file of report.protocol) assert.equal(sha256(await readFile(file.path)), file.sha256);
  assert(report.protocol.some(f => f.path === 'scripts/' + collector));
  assert.equal(review.readerSha256, sha256(await readFile('scripts/' + reader)));
}
const status = await json(resolve('project-status.json'));
assert.equal(status.currentRuntimeBuildEvidence, 'validation.nativePausedLightingBuild20261013');
assert.equal(status.validation.nativePausedLightingBuild20261013.buildId, manifest.identity.buildId);
assert.equal(status.validation.nativePausedLightingBuild20261013.nativeDefaultPerformanceMatrixQualified, false);
assert.equal(status.validation.nativeLifetimeLook20261013.receivedPng, 304);
const checks = await json(join(base, 'operations/final-checks-wait.json'));
assert.equal(checks.exitCode, 0);
await mkdir(destination);
const files = [];
async function copy(source, path) {
  const info = await lstat(source); assert(!info.isSymbolicLink());
  if (info.isDirectory()) {
    for (const name of (await readdir(source)).sort()) {
      if (path === 'operations' && ['archive-result.json', 'archive-wait.json'].includes(name)) continue;
      await copy(join(source, name), join(path, name));
    }
    return;
  }
  assert(info.isFile());
  const data = await readFile(source), target = join(destination, path);
  await mkdir(dirname(target), { recursive: true }); await copyFile(source, target);
  assert.equal(sha256(await readFile(target)), sha256(data));
  files.push({ path, bytes: data.length, sha256: sha256(data) });
}
for (const target of manifest.source.targets) await copy(resolve(target), join('runtime', target));
await copy(resolve('dist'), 'dist');
assert.equal((await fingerprintRuntimeSource(join(destination, 'runtime'))).value, manifest.source.value);
await verifyBuildManifest(join(destination, 'runtime'), join(destination, 'dist'), manifest.recipe);
await copy(join(base, 'full-r3'), 'accepted-look-receipts');
await copy(join(base, 'cost-r1'), 'accepted-cost-receipts');
await copy(join(base, 'visual-review'), 'derived-visual-review');
await copy(join(base, 'operations'), 'operations');
for (const name of ['pilot-r1', 'pilot-protocol-r1', 'full-r1', 'full-r2', 'before-paused-light-fix', 'protocol-before-commit-fence']) {
  await copy(join(base, name), join('prior-observations-and-protocols', name));
}
for (const path of ['README.md', 'AGENTS.md', 'project-status.json', 'MANIFEST.sha256',
  'docs/CALIBRATION_VIE_FLAMME_ET_PAUSE_R1_2026_10_13.md', 'docs/ROADMAP_ACTIVE.md',
  'docs/HANDOFF_GROK.md', 'docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md',
  'scripts/run-native-lifetime-look.mjs', 'scripts/review-native-lifetime-look.mjs',
  'scripts/run-native-lifetime-cost.mjs', 'scripts/review-native-lifetime-cost.mjs',
  'scripts/lib/native-source-session.mjs', 'scripts/test-volume-paused-lighting.mjs',
  'scripts/archive-native-lifetime-look.mjs']) {
  await copy(resolve(path), join('documents-and-protocols', path));
}
files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
for (const file of files) assert.equal(sha256(await readFile(join(destination, file.path))), file.sha256);
const index = { method: 'native-lifetime-paused-lighting-evidence-v1', status: 'pass-scoped',
  generatedAt: new Date().toISOString(), buildId: manifest.identity.buildId,
  sourceSha256: manifest.source.value, outputsSha256: manifest.outputs.value,
  receivedPng: 304, exactAaPairs: 152, costWindows: 24, rafIntervals: cost.intervalCount,
  visualApproval: false, normalSpeedMotionApproval: false, generalPerformanceBaseline: false,
  physicalExtinction: false, windowsNvidia: false, wholeSolverStateParity: false,
  runtimeAndOutputsVerified: true, standalonePackage: false, snapshotBeforeFinalArchiveReceipt: true, files };
const data = JSON.stringify(index, null, 2) + '\n';
await writeFile(join(destination, 'INDEX.json'), data);
const receipt = { status: 'pass-scoped', folder: 'artifacts/native-lifetime-look-2026-10-13/evidence-scoped-r1',
  indexSha256: sha256(data), filesVerified: files.length, buildId: manifest.identity.buildId,
  sourceSha256: manifest.source.value, outputsSha256: manifest.outputs.value,
  receivedPng: 304, exactAaPairs: 152, costWindows: 24, rafIntervals: cost.intervalCount,
  standalonePackage: false, visualApproval: false, generalPerformanceBaseline: false };
await writeFile(join(base, 'operations/archive-result.json'), JSON.stringify(receipt, null, 2) + '\n');
console.log(JSON.stringify(receipt));
