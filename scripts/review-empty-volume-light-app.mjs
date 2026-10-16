#!/usr/bin/env node
// Review actual engine captures against the prior qualified development corpus.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import utilsBundle from 'playwright-core/lib/utilsBundle';
const sha=b=>createHash('sha256').update(b).digest('hex'),readerSha256=sha(await readFile(import.meta.filename));
const [oldMainDir,oldZeroDir,mainDir,zeroDir]=process.argv.slice(2).map(x=>resolve(x));
async function load(folder,n){const bytes=await readFile(join(folder,'report.json')),r=JSON.parse(bytes),reviewBytes=await readFile(join(folder,'review.json')),review=JSON.parse(reviewBytes);assert.equal(r.status,'pass');assert.deepEqual(r.errors,[]);assert.equal(r.cases.length,n);assert.equal(r.sourceBefore.value,r.sourceAfter.value);assert.equal(review.reportSha256,sha(bytes));assert.equal(review.status,'diagnostic-pass-no-promotion');assert.equal(review.readerSha256,sha(await readFile(resolve(import.meta.dirname,'review-anchored-jet-light.mjs'))));
 const cases=new Map(),records=new Map();let pngs=0;
 for(const c of r.cases){const key=`${c.quality}/${c.recipe}/${c.prepared.steps}`;assert(!cases.has(key));cases.set(key,c);assert.deepEqual(c.fieldHashesBefore,c.fieldHashesAfterToggle);for(const p of c.records){const raw=await readFile(join(folder,p.png.file)),png=utilsBundle.PNG.sync.read(raw);assert.equal(sha(raw),p.png.sha256);assert.equal(sha(png.data),p.png.pixelSha256);records.set(`${key}/${p.label}/${p.view}/${p.repeat}`,p);pngs++;}}
 return {folder,r,review,reportSha256:sha(bytes),reviewSha256:sha(reviewBytes),cases,records,pngs};}
const oldMain=await load(oldMainDir,8),oldZero=await load(oldZeroDir,2),main=await load(mainDir,8),zero=await load(zeroDir,2);
assert.equal(main.r.sourceBefore.runtime.value,zero.r.sourceBefore.runtime.value);assert.equal(oldMain.r.sourceBefore.runtime.value,oldZero.r.sourceBefore.runtime.value);
let balancedImages=0,receiverImages=0,oldZeroEquivalentImages=0,currentZeroEquivalentImages=0,cacheResponses=0;
const equivalent=(a,b,key)=>assert.equal(a.png.pixelSha256,b.png.pixelSha256,key);
for(const [old,newer]of [[oldMain,main],[oldZero,zero]])for(const [key,c]of newer.cases){const prior=old.cases.get(key);assert.deepEqual(c.fieldHashesBefore,prior.fieldHashesBefore,`Simulation parity ${key}`);for(const response of ['hot','paletteImmediate','palette','cut','moved','cold'])if(c.dynamic[response]){assert.deepEqual(c.dynamic[response].result,prior.dynamic[response].result);assert.deepEqual(c.dynamic[response].totals,prior.dynamic[response].totals);cacheResponses++;}}
for(const [key,r]of main.records){if(key.startsWith('balanced/')){equivalent(r,oldMain.records.get(key),key);balancedImages++;}if(r.view==='receivers'){equivalent(r,oldMain.records.get(key),key);receiverImages++;}}
for(const [key,r]of zero.records){equivalent(r,oldZero.records.get(key),key);oldZeroEquivalentImages++;equivalent(r,main.records.get(key),key);currentZeroEquivalentImages++;if(r.view==='receivers')receiverImages++;}
for(const bundle of [main,zero])for(const [key,c]of bundle.cases)if(c.recipe==='blown-smoke'){assert(c.dynamic.hot.result.every(x=>x===0));for(const view of ['composite','receivers']){const phases=c.records.filter(r=>!r.repeat&&r.view===view);assert(phases.length===3);for(const r of phases)equivalent(r,phases[0],`${key} cold cache cannot change ${view}`);}}
assert.equal(balancedImages,72);assert.equal(receiverImages,116);assert.equal(oldZeroEquivalentImages,32);assert.equal(currentZeroEquivalentImages,32);assert.equal(cacheResponses,45);assert.equal(main.pngs+zero.pngs,176);
assert.equal(sha(await readFile(import.meta.filename)),readerSha256);const result={method:'empty-light-received-engine-parity-review-v1',status:'pass',readerSha256,sourceBefore:oldMain.r.sourceBefore.runtime.value,sourceAfter:main.r.sourceBefore.runtime.value,currentPngsReceived:176,priorPngsCompared:176,balancedImagesExact:72,receiverImagesExact:116,priorSafeZeroKeyImagesExact:32,currentSafeNoLightEqualsZeroKeyImages:32,cacheResponsesExact:45,heldSimulationFieldsMatchPrior:true,coldCompositeUnaffectedByZeroCache:true,reports:[oldMain,oldZero,main,zero].map(x=>({folder:x.folder,reportSha256:x.reportSha256,reviewSha256:x.reviewSha256})),scope:{developmentSourcesOnly:true,native:false,cost:false,physical:false,defaultPromotion:false}};await writeFile(join(mainDir,'empty-light-parity-review.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
