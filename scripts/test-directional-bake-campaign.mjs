import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {evaluateDirectionalBakeCampaign} from './lib/directional-bake-campaign.mjs';
const data=JSON.parse(gunzipSync(readFileSync(new URL('./fixtures/directional-bake-report.json.gz',import.meta.url))));
for(const scope of ['full','long']){
 const report=data[scope],review=data[scope+'Review'];assert.equal(evaluateDirectionalBakeCampaign(report,scope).status,'pass');assert.equal(review.outcome.status,'pass');assert.equal(review.cases.length,report.cases.length);
 for(const c of review.cases){assert(c.rollbackPixelsExact);assert.equal(c.frames.length,scope==='long'?24:2);assert(c.fieldStats.every(f=>f.invalid===0));assert(new Set(c.frames.map(f=>f.pixelsSha256)).size>1);assert(c.frames.every(f=>f.nonzero>0&&f.partial>0&&f.transparent>0));}
 const changes=[r=>r.cases.pop(),r=>r.sourceAfter.value='0'.repeat(64),r=>r.interpretation.perFrameReadbacks=true,r=>r.cases[0].futureAfterBake.fields.velocityA='0'.repeat(64),r=>r.cases[0].sourceProvenance.document.simulationTime=.1,r=>r.cases[0].sourceProvenance.document.emitters[0].settings.directionalSource.method='future',r=>r.cases[0].actualCaptureTimes[0]+=.0083,r=>r.cases[0].cases[0].receipt.released=false,r=>r.cases[0].allocatedTextures.pop(),r=>r.cleanup[0].checkpointReleased=false];
 for(const change of changes){const bad=structuredClone(report);change(bad);assert.throws(()=>evaluateDirectionalBakeCampaign(bad,scope));}
}
console.log('[directional-bake-campaign] 20 frozen five-profile checkpoints + 4 long sequences and 20 corruption refusals PASS; CPU evidence guard only, no shader rerun');
