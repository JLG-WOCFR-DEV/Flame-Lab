import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, writeFile, copyFile, lstat } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { sha256, fingerprintRuntimeSource, verifyBuildManifest } from './build-provenance/identity.mjs';

const root = process.cwd(), base = resolve('artifacts/native-full-viewport-cost-2026-10-13');
const destination = join(base, 'evidence-scoped-r1');
assert.equal(await lstat(destination).then(() => true, () => false), false, 'Archive already exists');
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const m = await json(resolve('dist/flame-lab-build.json'));
await verifyBuildManifest(root, resolve('dist'), m.recipe);
assert.equal(m.identity.buildId, 'eb368a0fff65c2ef02ad5f288b952ec1c849baadd448c806241509abd02c9569');
for (const name of ['before-wait.json', 'pilot-r2-wait.json', 'continuation-wait.json', 'reader-wait.json', 'final-checks-wait.json']) {
  const terminal = await json(join(base, 'operations', name)); assert.equal(terminal.exitCode, 0, name);
}
assert.equal((await json(join(base, 'operations/full-wait.json'))).exitCode, 1);
const review = await json(join(base, 'full-r1/review.json'));
assert.equal(review.status, 'pass-measured-no-promotion'); assert.equal(review.partialPriorCampaignFailureRetained, true); assert.equal(review.windowCount, 60);
assert.equal(review.buildId, m.identity.buildId); assert.equal(review.sourceSha256, m.source.value);
assert.equal(review.outputsSha256, m.outputs.value); assert.equal(review.generalPerformanceBaseline, false);
assert.equal(review.readerSha256, sha256(await readFile('scripts/review-native-full-viewport-cost.mjs')));
for (const receipt of review.receipts) assert.equal(sha256(await readFile(resolve(receipt.path))), receipt.sha256, receipt.path);
const status = await json(resolve('project-status.json'));
assert.equal(status.currentRuntimeBuildEvidence, 'validation.lookDomainStateBuild20261013');
assert.equal(status.validation.nativeFullViewportCost20261013.rafIntervals, review.intervalCount);
assert.equal(status.validation.nativeFullViewportCost20261013.generalPerformanceBaseline, false);
await mkdir(destination); const files = [];
async function copy(source, path) {
  const info = await lstat(source); assert(!info.isSymbolicLink());
  if (info.isDirectory()) {
    for (const name of (await readdir(source)).sort()) {
      if (path === 'operations' && ['archive-wait.json', 'archive-result.json'].includes(name)) continue;
      await copy(join(source, name), join(path, name));
    }
    return;
  }
  assert(info.isFile()); const data = await readFile(source), target = join(destination, path);
  await mkdir(dirname(target), { recursive: true }); await copyFile(source, target);
  assert.equal(sha256(await readFile(target)), sha256(data));
  files.push({ path, bytes: data.length, sha256: sha256(data) });
}
for (const target of m.source.targets) await copy(resolve(target), join('runtime', target));
await copy(resolve('dist'), 'dist');
assert.equal((await fingerprintRuntimeSource(join(destination, 'runtime'))).value, m.source.value);
await verifyBuildManifest(join(destination, 'runtime'), join(destination, 'dist'), m.recipe);
await copy(join(base, 'full-r1'), 'campaign-receipts/full-r1-partial-and-failure');
await copy(join(base, 'full-r2-balanced'), 'campaign-receipts/full-r2-balanced');
await copy(join(base, 'pilot.json'), 'prior-observations/pilot.json');
await copy(join(base, 'operations'), 'operations');
for (const path of ['README.md', 'AGENTS.md', 'project-status.json', 'MANIFEST.sha256', 'docs/ROADMAP_ACTIVE.md', 'docs/HANDOFF_GROK.md',
  'docs/BILAN_ET_ROADMAP_FIREPRO_HOUDINI_2026_10_12.md', 'docs/COUT_PLEIN_VIEWPORT_R0B_R1_R2_2026_10_13.md',
  'docs/EXECUTION_ROADMAP_IA_2026_10_10.md', 'scripts/run-native-full-viewport-cost.mjs',
  'scripts/review-native-full-viewport-cost.mjs', 'scripts/lib/native-source-session.mjs', 'scripts/archive-native-full-viewport-cost.mjs']) {
  await copy(resolve(path), join('documents-and-protocols', path));
}
files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
for (const f of files) assert.equal(sha256(await readFile(join(destination, f.path))), f.sha256);
const index = { method: 'native-full-viewport-cost-evidence-v1', status: 'pass-scoped-measurement', generatedAt: new Date().toISOString(),
  buildId: m.identity.buildId, sourceSha256: m.source.value, outputsSha256: m.outputs.value,
  windows: review.windowCount, rafIntervals: review.intervalCount,
  canvasBufferPixels: { safe: [879, 782], balanced: [879, 779] }, recorderDrawerClosed: true, exclusiveMachineWorkload: false,
  generalPerformanceBaseline: false, visualApproval: false, defaultPromotion: false, windowsNvidia: false,
  runtimeAndOutputsVerified: true, standalonePackage: false, snapshotBeforeFinalArchiveReceipt: true, files };
const data = JSON.stringify(index, null, 2) + '\n'; await writeFile(join(destination, 'INDEX.json'), data);
const receipt = { status: index.status, folder: 'artifacts/native-full-viewport-cost-2026-10-13/evidence-scoped-r1',
  indexSha256: sha256(data), filesVerified: files.length, buildId: m.identity.buildId,
  sourceSha256: m.source.value, outputsSha256: m.outputs.value, windows: review.windowCount, rafIntervals: review.intervalCount,
  standalonePackage: false, generalPerformanceBaseline: false, defaultPromotion: false };
await writeFile(join(base, 'operations/archive-result.json'), JSON.stringify(receipt, null, 2) + '\n'); console.log(JSON.stringify(receipt));
