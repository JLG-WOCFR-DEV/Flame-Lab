#!/usr/bin/env node
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
export function checkParity(r){
 assert.equal(r.method,'flame-post-emission-fusion-bit-parity-v1');assert.equal(r.status,'PASS');assert.deepEqual(r.errors,[]);assert.equal(r.sourceBefore.value,r.sourceAfter.value);assert.equal(r.cases.length,14);
 assert.equal(new Set(r.cases.map(c=>[c.type,c.quality,c.kind].join('/'))).size,14);let checks=0;
 for(const c of r.cases){
  assert.equal(c.environment.capabilities.adapterIsFallback,false);assert.equal(c.environment.defaultFusion,false);assert.deepEqual(c.runtimeErrors,[]);assert.deepEqual(c.result.errors,[]);
  assert.equal(c.cleanup.fusionDisabled,true);assert.equal(c.cleanup.disposed,true);assert.equal(c.cleanup.restoration.fieldsRestored,true);assert.equal(c.cleanup.restoration.sceneRestored,true);
  if(c.type==='synthetic'){
   assert.equal(c.result.cases.length,6);
   for(const s of c.result.cases){assert.equal(s.bitExact,true);assert.deepEqual(s.reference,s.fused);for(const [name,f]of Object.entries(s.fused)){assert.match(f.sha256,/^[a-f0-9]{64}$/);assert.equal(f.invalid,0);assert(f.min>=0);if(name==='flameA')assert(f.max<=1);}checks++;}
  }else{
   const steps=['torch','jet'].includes(c.kind)?[0,120,360,480]:[0,120,360,720,960,1440];
   assert.equal(c.result.rollback,true);assert.equal(c.result.runs.length,2);assert.deepEqual(c.result.comparisons.map(s=>s.step),steps);
   for(let i=0;i<steps.length;i++){const a=c.result.runs[0][i],b=c.result.runs[1][i],p=c.result.comparisons[i];assert.equal(a.step,steps[i]);assert.equal(b.step,a.step);assert(Math.abs(a.simulationTime-a.step/120)<1e-9);assert.equal(b.simulationTime,a.simulationTime);assert.deepEqual(a.fields,b.fields);assert.equal(a.dispatches-b.dispatches,steps[i]);assert.equal(p.dispatchesRemoved,steps[i]);assert.equal(p.expectedRemoved,steps[i]);assert.equal(p.bitExact,true);for(const f of Object.values(a.fields)){assert.match(f.sha256,/^[a-f0-9]{64}$/);assert.equal(f.invalid,0);}if(c.kind==='piece'){assert.equal(a.collisionStatus,'ready');assert.equal(b.collisionStatus,'ready');}checks++;}
  }
 }
 return checks;
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
 const r=JSON.parse(await readFile(resolve(process.argv[2]||'output/playwright/flame-post-fusion/roadmap-2026-10-10-r1/report.json'),'utf8')),checks=checkParity(r);
 const corruptions=[r=>r.sourceAfter.value='changed',r=>r.cases.pop(),r=>r.cases[0].environment.defaultFusion=true,r=>r.cases[0].result.cases[0].fused.flameA.sha256='changed',r=>r.cases[4].result.comparisons[1].dispatchesRemoved=0,r=>r.cases[4].result.runs[0][1].fields.dyeA.invalid=1,r=>r.cases[4].cleanup.restoration.fieldsRestored=false,r=>r.cases[0].runtimeErrors.push('device lost')];
 for(const mutate of corruptions){const copy=structuredClone(r);mutate(copy);assert.throws(()=>checkParity(copy));}
 console.log(JSON.stringify({result:'PASS',checks,corruptions:corruptions.length,scope:'archived GPU hash consistency and evidence guard; not a new GPU run'}));
}
