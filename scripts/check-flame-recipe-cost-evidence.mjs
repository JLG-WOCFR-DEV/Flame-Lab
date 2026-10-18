#!/usr/bin/env node
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256} from './build-provenance/identity.mjs';
import {evaluateRecipeCost} from './lib/flame-recipe-cost.mjs';
const path=resolve(process.argv[2]||'output/playwright/flame-recipe-cost/roadmap-2026-10-10-r4/report.json');
const r=JSON.parse(await readFile(path,'utf8'));assert.equal(r.status,'PASS');assert.deepEqual(r.errors,[]);assert.equal(r.sourceBefore.value,r.sourceAfter.value);
assert.equal(r.cases.length,6);assert.equal(new Set(r.cases.map(c=>c.quality+'/'+c.kind)).size,6);let images=0,frames=0;
for(const c of r.cases){
 assert.equal(c.cleanup.disposed,true);assert.equal(c.cleanup.restoration.fieldsRestored,true);assert.equal(c.cleanup.restoration.sceneRestored,true);
 assert.deepEqual(evaluateRecipeCost(c.measurement),c.outcome);
 for(const w of c.measurement.samples){
  assert.match(w.image.file,/^[a-z0-9-]+\.png$/);const bytes=await readFile(join(dirname(path),w.image.file));assert.equal(sha256(bytes),w.image.sha256);
  const png=utilsBundle.PNG.sync.read(bytes);assert.equal(png.width,w.image.width);assert.equal(png.height,w.image.height);images++;frames+=w.frames.length;
 }
}
for(const mutate of [
 b=>b.samples.pop(),b=>b.samples[0].frames.pop(),b=>b.samples[0].frames[1].frameId=b.samples[0].frames[0].frameId,
 b=>b.samples[0].frames[0].queueMarkersNs.reverse(),b=>b.samples[0].stateAfter.dye.sum=0,
 b=>b.samples[0].stateAfter.errors.push('device lost'),b=>b.renderScale=1,b=>b.raySteps=80,
 b=>b.samples[0].stateAfter.simulationTime=3,b=>b.samples[0].image.sha256='broken',b=>b.markersDisposed=false,
 b=>b.memoryAfter.geometries++,b=>b.pooledTimingUsed=true,
]){const b=structuredClone(r.cases[0].measurement);mutate(b);assert.throws(()=>evaluateRecipeCost(b));}
console.log(JSON.stringify({result:'PASS',images,frames,corruptionCases:13,scope:'raw timestamp recalculation, received PNG and CPU evidence guard only; not a new GPU run'}));
