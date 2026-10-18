import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256} from './build-provenance/identity.mjs';
import {evaluateBoundsFusionReport} from './lib/flame-bounds-fusion-report.mjs';
const directory=resolve(process.argv[2]),bytes=await readFile(join(directory,'report.json')),r=JSON.parse(bytes),outcome=evaluateBoundsFusionReport(r);
assert.notEqual(outcome.status,'invalid',outcome.error);
const names=['still','moving','disconnected','full','edge','density-only','signed-motion','zero-dt','nonfinite-edge'];
const receipts=[];
for(const p of r.phases){assert.equal(p.navigations.length,1);assert.deepEqual(p.reloads,[]);assert.deepEqual(p.report.errors,[]);
 if(p.name.startsWith('coverage')){assert.deepEqual(p.report.cases.map(c=>c.name),names);assert.deepEqual(p.report.grid,p.name.endsWith('edge')?[17,19,33]:[64,64,128]);}
 if(p.name.startsWith('shapes')){assert.equal(p.report.quality,p.name.split('-')[1]);assert.deepEqual(p.report.cases.map(c=>c.kind+'/'+c.scheme),['torch/semi-lagrangian','torch/maccormack','jet/semi-lagrangian','jet/maccormack']);
  for(const c of p.report.cases)for(const s of c.states){const image=s.image;assert(!image.file.includes('..'));const data=await readFile(join(directory,image.file));assert.equal(data.length,image.bytes);assert.equal(sha256(data),image.sha256);const png=utilsBundle.PNG.sync.read(data);assert(png.width>0&&png.height>0);receipts.push({...image,width:png.width,height:png.height});}}
}
assert.equal(receipts.length,24);
const mutations=[r=>r.sourceAfter.value='0'.repeat(64),r=>r.errors.push('GPU error'),r=>r.phases.pop(),r=>r.phases[0].errors.push('shader failure'),r=>r.phases[0].environment.capabilities.adapterIsFallback=true,r=>r.phases[0].cleanup.disposed=false,r=>r.phases[0].report.cases[0].fused[0]++,r=>r.phases[0].report.cases[0].dye.fused='0'.repeat(64),r=>r.phases[1].report.lifecycle.sessionRestored[0]++,r=>r.phases[2].report.cases[0].states[1].fields.flameA='0'.repeat(64),r=>r.phases[2].report.cases[0].states[1].phase.simulationTime=2,r=>r.phases[4].report.cases[0].samples.pop(),r=>r.phases[4].report.cases[0].samples[0].wallMs=0,r=>r.thresholds.maxFullRatio=2];
for(const mutate of mutations){const c=structuredClone(r);mutate(c);assert.equal(evaluateBoundsFusionReport(c).status,'invalid');}
const review={method:'flame-bounds-fusion-independent-receipts-and-corruption-v1',reportSha256:sha256(bytes),outcome,receipts,corruptionTests:mutations.length,result:'PASS'};
await writeFile(join(directory,'review.json'),JSON.stringify(review,null,2)+'\n');console.log('[r4a-review] '+JSON.stringify({result:'PASS',images:receipts.length,corruptions:mutations.length,outcome:outcome.status,reportSha256:review.reportSha256}));
