import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {evaluateFlameDepthCampaign} from './lib/flame-depth-campaign.mjs';
import {summarizeRenderQueueWindow} from './lib/render-queue-window.mjs';
// Retained reports validate guards on CPU. This is never a new GPU execution.
const original=JSON.parse(await readFile(new URL('./fixtures/flame-depth-report.json',import.meta.url),'utf8'));
assert.equal(evaluateFlameDepthCampaign(original).status,'pass');
for(const corrupt of [
 r=>{r.method='held-field-opaque-depth-campaign-v1';},
 r=>{r.sourceAfter.value='0'.repeat(64);},
 r=>{r.environment.capabilities.adapterIsFallback=true;},
 r=>{r.errors.push('Shader failed');},
 r=>{r.cleanup.disposed=false;},
 r=>{r.fixture.domain.center[1]+=1;},
 r=>{r.fractions[0].gpu+=.05;},
 r=>{r.records.pop();},
 r=>{r.records[2].centerMean=0;},
 r=>{r.records[2].rayDirection[2]=0;},
 r=>{r.records[2].camera.fov=60;},
 r=>{r.records[2].visibleLength=10;},
 r=>{r.records[2].optical.options.depthMode='historical';},
 r=>{r.attenuationFieldsAfter.dye='1'.repeat(64);},
 r=>{r.final.fields.flame='1'.repeat(64);},
 r=>{r.emission[1].centerMean=20;},
 r=>{r.records[2].image.sha256='missing';},
]){const report=structuredClone(original);corrupt(report);assert.equal(evaluateFlameDepthCampaign(report).status,'fail');}
// Raw queue windows retained from the earlier protocol's measured NO-GO.
// Its nominal image reference is not reinterpreted as the later camera oracle.
const windows=JSON.parse(await readFile(new URL('./fixtures/flame-depth-cost-windows.json',import.meta.url),'utf8'));
const options={method:'held-field-depth-queue-bracket-v1',modes:['historical','camera-forward']};
for(const b of windows){assert(Number.isFinite(summarizeRenderQueueWindow(b,options).ratio));}
assert(summarizeRenderQueueWindow(windows[0],options).ratio>1.1);
for(const corrupt of [
 b=>{b.markersDisposed=false;},b=>{b.pooledTimingUsed=true;},b=>{b.memoryAfter.textures++;},
 b=>{b.samples[0].frames[0].queueMarkersNs[1]='0';},b=>{b.samples[0].frames[0].queueMarkersNs[0]='NaN';},
 b=>{b.samples[0].frames[0].renderCalls=1;},b=>{b.samples[0].frames[0].frameId=b.samples[0].frames[1].frameId;},
 b=>{b.samples[0].gpuMeanMs=.001;},
]){const bench=structuredClone(windows[0]);corrupt(bench);assert.throws(()=>summarizeRenderQueueWindow(bench,options));}
console.log('[flame-depth-campaign] PASS: pose, shader, geometry, held fields, opaque light, provenance, cleanup and independent queue corruption guards; CPU only.');
