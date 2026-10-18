import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {evaluateSceneLightCampaign,evaluateSceneLightCost} from './lib/flame-scene-light-campaign.mjs';
// Frozen actual GPU report. Parsing it and rejecting corruptions are CPU tests,
// never a new shader execution or a new performance measurement.
const r=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/flame-scene-light-report.json.gz',import.meta.url))));
assert.equal(evaluateSceneLightCampaign(r).status,'pass');
for(const corrupt of [
 r=>r.errors.push('Shader failed'),r=>r.scenes[0].records[1].activationWarnings.push('New warning'),r=>r.sourceAfter.value='0'.repeat(64),r=>r.environment.capabilities.adapterIsFallback=true,
 r=>r.synthetic.records[0].result[0]+=1,r=>r.synthetic.records[1].partials[3]=63,r=>r.synthetic.records.pop(),
 r=>r.synthetic.lateDisableWins=false,r=>r.synthetic.domainInvalidated=false,r=>r.lateDispose.released=false,r=>r.scenes.pop(),
 r=>r.scenes[0].records[1].fields.dye='1'.repeat(64),r=>r.scenes[0].records[2].image.sha256='0'.repeat(64),
 r=>r.scenes[0].dynamic.cold.result[0]=1,r=>r.scenes[0].dynamic.cameraHold=false,r=>r.cleanup[0].disposed=false,
]){const bad=structuredClone(r);corrupt(bad);assert.throws(()=>evaluateSceneLightCampaign(bad));}
const benches=r.scenes.filter(s=>s.cost).map(s=>({bench:s.cost,quality:s.quality,expected:s.costOutcome}));assert.equal(benches.length,2);
for(const {bench,quality,expected}of benches)assert.deepEqual(evaluateSceneLightCost(bench,quality),expected);
for(const corrupt of [
 b=>b.markersDisposed=false,b=>b.pooledTimingUsed=true,b=>b.memoryAfter.textures++,
 b=>b.samples[0].frames[0].queueMarkersNs[1]='0',b=>b.samples[0].frames[0].renderCalls=1,
 b=>b.samples[0].frames[0].frameId=b.samples[0].frames[1].frameId,b=>b.samples[0].gpuMeanMs=.001,
 b=>b.samples[0].stateAfter.cacheDispatches=2,b=>b.samples[0].stateAfter.simulationTime+=.01,
 b=>b.samples[1].stateAfter.computeQueries.beforeResolve=0,
]){const bad=structuredClone(benches[0].bench);corrupt(bad);assert.throws(()=>evaluateSceneLightCost(bad,benches[0].quality));}
console.log('[flame-scene-light-campaign] PASS: frozen numerical/rollback/lifecycle/clock/queue evidence and 26 corruption guards; CPU only, no new GPU execution.');
