#!/usr/bin/env node
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join,dirname,resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256} from './build-provenance/identity.mjs';
import {RECIPE_CALIBRATION_METHOD,RECIPE_LIMITS,recipeCandidateOptions,evaluateRecipeCandidate} from './lib/flame-recipe-calibration.mjs';
const path=resolve(process.argv[2]||'output/playwright/flame-recipe-calibration/roadmap-2026-10-10-r1/report.json');
const report=JSON.parse(await readFile(path,'utf8'));
assert.equal(report.method,RECIPE_CALIBRATION_METHOD);assert.deepEqual(report.limits,RECIPE_LIMITS);
assert.equal(report.outcome.status,'pass');assert.equal(report.sourceBefore.value,report.sourceAfter.value);assert.deepEqual(report.errors,[]);
assert.equal(report.cases.length,6);let images=0,fields=0;
for(const item of report.cases){
 assert.equal(item.records.length,18);
 for(const r of item.records){
  assert.deepEqual(r.options,recipeCandidateOptions(item.kind,r.variant));const decoded={};
  for(const [name,f] of Object.entries(r.fields)){
   assert.match(f.file,/^[a-z0-9-]+\.f32\.gz$/);const archive=await readFile(join(dirname(path),f.file));
   assert.equal(archive.length,f.archiveBytes);assert.equal(sha256(archive),f.archiveSha256);
   const raw=gunzipSync(archive);assert.equal(raw.length,f.bytes);assert.equal(sha256(raw),f.sha256);decoded[name]=raw;fields++;
  }
  const dye=new DataView(decoded.dye.buffer,decoded.dye.byteOffset,decoded.dye.length),life=new DataView(decoded.flame.buffer,decoded.flame.byteOffset,decoded.flame.length);
  let densitySum=0,temperatureSum=0,flameSum=0,flameMax=0,invalid=0;
  for(let i=0;i<life.byteLength/4;i++){
   const density=dye.getFloat32(i*16,true),temperature=dye.getFloat32(i*16+4,true),flame=life.getFloat32(i*4,true);
   if(!Number.isFinite(density)||!Number.isFinite(temperature)||!Number.isFinite(flame)||density<0||temperature<0||flame<0||flame>1)invalid++;
   densitySum+=density;temperatureSum+=temperature;flameSum+=flame;flameMax=Math.max(flameMax,flame);
  }
  assert.equal(invalid,0);
  assert.equal(densitySum,r.stats.densitySum);assert.equal(temperatureSum,r.stats.temperatureSum);assert.equal(flameSum,r.stats.flameSum);assert.equal(flameMax,r.stats.flameMax);
  assert.match(r.image.file,/^[a-z0-9-]+\.png$/);const bytes=await readFile(join(dirname(path),r.image.file));assert.equal(sha256(bytes),r.image.sha256);
  const {width,height,data}=utilsBundle.PNG.sync.read(bytes);assert.equal(width,1280);assert.equal(height,640);assert.equal(sha256(data),r.image.rgbaSha256);
  let white=0;for(let i=0;i<data.length;i+=4)if(data[i]>235&&data[i+1]>235&&data[i+2]>235)white++;
  assert.equal(white/(width*height),r.image.whiteFraction);images++;
 }
 console.log('[recipe-evidence]',item.quality,item.kind);
 for(const variant of ['smoke-tail','gentle']){
  const evaluation=evaluateRecipeCandidate(item,variant);assert.deepEqual(evaluation,report.decisions.find(d=>d.kind===item.kind&&d.quality===item.quality&&d.variant===variant));
 }
}
const item=report.cases[0];
for(const mutate of [
 c=>c.records.find(r=>r.variant==='gentle'&&r.step===360).stats.temperatureSum*=2,
 c=>c.records.find(r=>r.variant==='gentle'&&r.step===360).stats.densitySum*=2,
 c=>c.records.find(r=>r.variant==='gentle'&&r.step===360).image.whiteFraction=.1,
 c=>c.records.find(r=>r.variant==='gentle'&&r.step===1440).stats.flameMax=.01,
]){const corrupted=structuredClone(item);mutate(corrupted);assert.equal(evaluateRecipeCandidate(corrupted,'gentle').status,'no-go');}
console.log(JSON.stringify({result:'PASS',images,fields,rawStatisticsRecomputed:true,corruptionCases:4,scope:'received files and CPU decision guard only; no new GPU execution'}));
