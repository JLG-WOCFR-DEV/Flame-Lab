import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, writeFile, copyFile, lstat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { sha256, fingerprintRuntimeSource, verifyBuildManifest } from './build-provenance/identity.mjs';

const root = process.cwd(), base = resolve('artifacts/native-source-cycle-2026-10-13');
const destination = join(base, 'evidence-scoped-r1');
assert.equal(await lstat(destination).then(() => true, () => false), false, 'Archive already exists');
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const manifest = await json(resolve('dist/flame-lab-build.json'));
await verifyBuildManifest(root, resolve('dist'), manifest.recipe);
const terminal = await json(join(base, 'operations/full-r3-wait.json'));
assert.equal(terminal.id, 'tmp_61df078d');
assert.equal(terminal.exitCode, 0);
const report = await json(join(base, 'full-r3/report.json'));
const review = await json(join(base, 'full-r3/review.json'));
assert.equal(report.status, 'pass');
assert.equal(review.status, 'pass-receipts-only');
assert.equal(review.buildId, manifest.identity.buildId);
assert.equal(review.sourceSha256, manifest.source.value);
assert.equal(review.outputsSha256, manifest.outputs.value);
assert.equal(review.imageCount, 224);
assert.equal(review.pairCount, 100);
assert.equal(review.videoCount, 4);
assert.equal(report.protocolSha256, sha256(await readFile('scripts/run-native-source-cycle.mjs')));
assert.equal(review.readerSha256, sha256(await readFile('scripts/review-native-source-cycle.mjs')));
for (const receipt of review.receipts) assert.equal(sha256(await readFile(resolve(receipt.path))), receipt.sha256, receipt.path);
const status = await json(resolve('project-status.json'));
assert.equal(status.currentRuntimeBuildEvidence, 'validation.nativeLookCameraBuild20261013');
assert.equal(status.validation.nativeLookCameraBuild20261013.buildId, manifest.identity.buildId);
assert.equal(status.validation.nativeLookCameraBuild20261013.nativeDefaultPerformanceMatrixQualified, false);
assert.equal(status.validation.nativeSourceCycle20261013.receivedPng, 224);
await mkdir(destination);
const files = [];
async function copy(source, path) {
  const info = await lstat(source);
  assert(!info.isSymbolicLink());
  if (info.isDirectory()) {
    for (const name of (await readdir(source)).sort()) await copy(join(source, name), join(path, name));
    return;
  }
  assert(info.isFile());
  const data = await readFile(source), target = join(destination, path);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(source, target);
  assert.equal(sha256(await readFile(target)), sha256(data));
  files.push({ path, bytes: data.length, sha256: sha256(data) });
}
for (const target of manifest.source.targets) await copy(resolve(target), join('runtime', target));
await copy(resolve('dist'), 'dist');
assert.equal((await fingerprintRuntimeSource(join(destination, 'runtime'))).value, manifest.source.value);
await verifyBuildManifest(join(destination, 'runtime'), join(destination, 'dist'), manifest.recipe);
await copy(join(base, 'full-r3'), 'accepted-receipts');
await copy(join(base, 'visual-review'), 'derived-visual-review');
await copy(join(base, 'operations'), 'operations');
for (const name of ['pilot-r1', 'pilot-r2', 'pilot-r3', 'pilot-r4', 'full-r1', 'full-r2',
  'failed-protocol-r1', 'failed-protocol-r2', 'failed-protocol-r3', 'failed-protocol-r4', 'failed-protocol-full-r1', 'failed-protocol-full-r2']) {
  await copy(join(base, name), join('failed-observations-and-protocols', name));
}
for (const path of ['README.md', 'AGENTS.md', 'project-status.json', 'MANIFEST.sha256',
  'docs/GEL_CAMERA_ET_CYCLE_VISUEL_R1_2026_10_13.md', 'docs/ROADMAP_ACTIVE.md',
  'docs/HANDOFF_GROK.md', 'docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md',
  'scripts/run-native-source-cycle.mjs', 'scripts/review-native-source-cycle.mjs',
  'scripts/test-look-domain-camera.mjs', 'scripts/archive-native-source-cycle.mjs']) {
  await copy(resolve(path), join('documents-and-protocols', path));
}
files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
for (const file of files) assert.equal(sha256(await readFile(join(destination, file.path))), file.sha256);
const index = { method: 'native-look-camera-and-source-cycle-evidence-v1', status: 'pass-scoped',
  generatedAt: new Date().toISOString(), buildId: manifest.identity.buildId,
  sourceSha256: manifest.source.value, outputsSha256: manifest.outputs.value,
  receivedPng: 224, exactAaPairs: 100, qaVideos: 4,
  visualApproval: false, performanceBaseline: false, physicalExtinction: false, windowsNvidia: false,
  runtimeAndOutputsVerified: true, standalonePackage: false, snapshotBeforeFinalArchiveReceipt: true, files };
const data = JSON.stringify(index, null, 2) + '\n';
await writeFile(join(destination, 'INDEX.json'), data);
const receipt = { status: 'pass-scoped', folder: 'artifacts/native-source-cycle-2026-10-13/evidence-scoped-r1',
  indexSha256: sha256(data), filesVerified: files.length, buildId: manifest.identity.buildId,
  sourceSha256: manifest.source.value, receivedPng: 224, exactAaPairs: 100, qaVideos: 4,
  standalonePackage: false, visualApproval: false, performanceBaseline: false };
await writeFile(join(base, 'operations/archive-result.json'), JSON.stringify(receipt, null, 2) + '\n');
console.log(JSON.stringify(receipt));
