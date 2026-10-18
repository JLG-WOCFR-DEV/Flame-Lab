import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256 } from './build-provenance/identity.mjs';

const base = 'artifacts/scene-dye-transport-2026-10-13';
const expected = {
  buildId: 'ace9d2ca63cdf232077475907c9fc409163116d604020b2b0f96f7989011287d',
  sourceSha256: '633404a3722e7f4554eebe67f707a8f9795f2caf10ec63bf9aee4c6969b79e5f',
  outputsSha256: 'e9536c517fb255db33b8c2fecbe5a5acf7a30048624a7e56e6267bc647667aa1',
};
const motion = new Map(), cost = new Map(), evidence = [];
for (const [kind, folders, status, reader] of [
  ['motion', ['native-motion-pilot-r1', 'native-motion-torch-r1', 'native-motion-balanced-jet-r1'],
    'pass-receipts-only', 'scripts/review-native-dye-motion.mjs'],
  ['cost', ['native-cost-pilot-r1', 'native-cost-torch-r1', 'native-cost-balanced-jet-r1'],
    'pass-measured-no-promotion', 'scripts/review-native-dye-cost.mjs'],
]) {
  for (const folder of folders) {
    const path = join(base, folder, 'review.json'), bytes = await readFile(path), review = JSON.parse(bytes);
    assert.equal(review.status, status);
    for (const [key, value] of Object.entries(expected)) assert.equal(review[key], value);
    assert.equal(review.readerSha256, sha256(await readFile(reader)));
    for (const receipt of review.receipts) {
      const bytes = await readFile(receipt.path);
      assert.equal(bytes.length, receipt.bytes); assert.equal(sha256(bytes), receipt.sha256);
    }
    for (const cell of review.cells) {
      const key = cell.quality + '-' + cell.recipe, map = kind === 'motion' ? motion : cost;
      assert(!map.has(key)); map.set(key, { folder, cell });
    }
    evidence.push({ path, bytes: bytes.length, sha256: sha256(bytes) });
  }
}
const coverage = ['safe-torche', 'safe-animated-jet', 'balanced-torche', 'balanced-animated-jet'];
assert.deepEqual([...motion.keys()].sort(), [...coverage].sort());
assert.deepEqual([...cost.keys()].sort(), [...coverage].sort());
const cells = coverage.map(key => {
  const m = motion.get(key), c = cost.get(key);
  assert.equal(m.cell.cycles.length, 4); assert.equal(m.cell.png, 24); assert.equal(c.cell.windows, 21);
  return { key, quality: m.cell.quality, recipe: m.cell.recipe,
    motionFolder: join(base, m.folder), costFolder: join(base, c.folder),
    cycles: m.cell.cycles, costBrackets: c.cell.brackets, costChecks: c.cell.checks,
    costSummaries: c.cell.summaries, safeBudgetPass: c.cell.safeBudgetPass };
});
const intervalCount = cells.reduce((sum, c) => sum + Object.values(c.costSummaries)
  .reduce((n, s) => n + s.intervals, 0), 0);
const review = { method: 'verified-native-existing-dye-matrix-coverage-v1',
  status: 'pass-scoped-native-receipts-and-measured-cost', completedAt: new Date().toISOString(),
  ...expected, readerSha256: sha256(await readFile(import.meta.filename)), evidence, cells,
  counts: { nativeCells: 4, cycles: 16, videos: 4, png: 96, aaPairs: 48, returns: 16,
    costWindows: 84, rafIntervals: intervalCount,
    traceSamples: cells.reduce((n, c) => n + c.cycles.reduce((s, v) => s + v.traceSamples, 0), 0),
    conformingSafeWindows: cells.filter(c => c.quality === 'safe')
      .reduce((n, c) => n + c.costChecks.filter(v => v.safeBudgetPass).length, 0) },
  scope: { evolvingFieldsNotIdenticalAcrossVariants: true, exclusiveMachine: false,
    rawGpuPayloadsRetained: false, wholeGpuStateQualified: false,
    temporalSmoothnessApproved: false, causalGpuCostQualified: false,
    generalNativeOptionMatrixQualified: false, physicalQualification: false,
    defaultPromotion: false, windowsNvidia: false } };
await writeFile(join(base, 'native-matrix-review.json'), JSON.stringify(review, null, 2) + '\n');
console.log(JSON.stringify({ status: review.status, counts: review.counts }));
