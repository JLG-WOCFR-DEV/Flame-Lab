import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {evaluateMotionDiagnosis, evaluateMotionFields, evaluateMotionCost} from './lib/flame-motion-campaign.mjs';

// Received GPU reports, frozen after the campaign. These are CPU guard tests;
// they neither execute shaders nor generate a new performance qualification.
const read = name => JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/flame-motion-${name}-report.json.gz`, import.meta.url))));
const diagnosis = read('diagnosis'), cost = read('cost');
assert.equal(evaluateMotionDiagnosis(diagnosis).status, 'pass');
assert.equal(diagnosis.cases.length, 4);
for (const c of diagnosis.cases) assert.deepEqual(evaluateMotionFields(c), c.fieldOutcome);
const diagnosisCorruptions = [
 r => r.errors.push('Shader failed'),
 r => r.sourceAfter.value = '0'.repeat(64),
 r => r.sourceBefore.value = r.sourceAfter.value = 'not-a-hash',
 r => r.environment.capabilities.adapterIsFallback = true,
 r => r.interpretation.perFrameReadback = true,
 r => r.cases[0].grid[0] = 2.5,
 r => r.cases[0].diagnosis.records.pop(),
 r => r.cases[0].diagnosis.sourceExcluded = false,
 r => r.cases[0].diagnosis.boundaryLift = 2,
 r => r.cases[0].diagnosis.restoration.restored = false,
 r => r.cases[0].diagnosis.restoration.after.velocityA = '0'.repeat(64),
 r => r.cases[0].diagnosis.restoration.savedFieldCount = 6,
 r => r.cases[0].diagnosis.pressure[0].rhsSha256 = '0'.repeat(64),
 r => r.cases[0].diagnosis.pressure[0].initialPressureSha256 = '0'.repeat(64),
 r => r.cases[0].diagnosis.pressure[0].residual.matchesSolidOperator = true,
 r => r.cases[0].diagnosis.records[0].velocity.decodedBytes--,
 r => r.cases[0].diagnosis.records[0].metrics.roi.enstrophyProxy = NaN,
 r => r.cases[0].render.after.velocityA = '0'.repeat(64),
 r => r.cases[0].runs[1].records[0].dye.sha256 = '0'.repeat(64),
 r => r.cases[0].runs[1].records[2].dispatches++,
 r => r.cases[0].runs[0].records[2].time += .01,
 r => r.cases[0].runs[0].records[3].emitting = true,
 r => r.cases[0].runs[0].records[0].metrics.negativeDensity = 1,
 r => r.cleanup[0].deviceDestroyed = false,
];
for (const corrupt of diagnosisCorruptions) {
 const bad = structuredClone(diagnosis); corrupt(bad);
 assert.throws(() => evaluateMotionDiagnosis(bad));
}
assert.equal(cost.status, 'pass');
assert.deepEqual(cost.errors, []);
assert.equal(cost.sourceBefore.value, cost.sourceAfter.value);
assert.equal(cost.cases.length, 4);
for (const c of cost.cases) assert.deepEqual(evaluateMotionCost(c.bench, c.quality), c.outcome);
const costCorruptions = [
 b => b.markersDisposed = false,
 b => b.pooledTimingUsed = true,
 b => b.sourceCutPathsPrewarmedAt4s = false,
 b => b.samples[0].frames[0].queueMarkersNs[1] = '0',
 b => b.samples[0].frames[0].renderCalls = 1,
 b => b.samples[0].frames[0].frameId = b.samples[0].frames[1].frameId,
 b => b.samples[0].gpuMeanMs = .001,
 b => b.samples[0].stateAfter.time += .01,
 b => b.samples[0].stateAfter.metrics.maxCourant = Infinity,
 b => b.samples[0].stateAfter.errors.push('Device lost'),
 b => b.samples[0].stateAfter.dispatches++,
 b => b.samples[2].stateAfter.fields.velocity = '0'.repeat(64),
];
for (const corrupt of costCorruptions) {
 const bad = structuredClone(cost.cases[0].bench); corrupt(bad);
 assert.throws(() => evaluateMotionCost(bad, 'safe'));
}
const unstable = structuredClone(cost.cases[0].bench);
unstable.memoryAfter.textures++;
assert.equal(evaluateMotionCost(unstable, 'safe').status, 'no-go');
assert.equal(evaluateMotionCost(unstable, 'safe').resourcesStable, false);
console.log(`[flame-motion-campaign] PASS: frozen four-case evidence and ${diagnosisCorruptions.length + costCorruptions.length + 1} corruption guards; CPU only.`);
