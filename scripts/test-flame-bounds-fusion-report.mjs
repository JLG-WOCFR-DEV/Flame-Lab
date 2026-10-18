import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {sha256} from './build-provenance/identity.mjs';
import {evaluateBoundsFusionReport} from './lib/flame-bounds-fusion-report.mjs';
const bytes=gunzipSync(await readFile(new URL('./fixtures/flame-bounds-fusion-report.json.gz',import.meta.url)));
assert.equal(sha256(bytes),'88e560cdff034edb91122a54108540400cd06bbc4e14621f677f4c69f280ba35');
const report=JSON.parse(bytes),outcome=evaluateBoundsFusionReport(report);
assert.equal(outcome.status,'no-go');assert.equal(outcome.parity,true);
assert.equal(outcome.summaries.length,3);assert.equal(outcome.summaries[2].accepted,false);
const mutations=[r=>r.errors.push('shader'),r=>r.phases.pop(),r=>r.sourceAfter.value='0'.repeat(64),r=>r.thresholds.maxFullRatio=10,r=>r.phases[0].report.cases[0].transport.boxed='0'.repeat(64),r=>r.phases[0].report.cases[0].fused[0]++,r=>r.phases[2].report.cases[0].states[0].fields.dyeA='0'.repeat(64),r=>r.phases[4].report.cases[2].samples[0].wallMs=NaN];
for(const mutate of mutations){const r=structuredClone(report);mutate(r);assert.equal(evaluateBoundsFusionReport(r).status,'invalid');}
const forged=structuredClone(report);forged.outcome={status:'pass'};assert.equal(evaluateBoundsFusionReport(forged).status,'no-go','stored verdict never overrides raw timings');
console.log('[r4a-report] frozen received GPU evidence and nine corruption/forged-verdict refusals PASS; no fresh GPU timing');
