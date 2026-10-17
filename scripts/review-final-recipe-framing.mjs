/** Independent final framing receipt; never imported by the app or run per frame. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const base=resolve('artifacts/plan-codex-2026-10-16/3.1'),root=join(base,'framing-finish');
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const final=await json(join(root,'final/report.json')),heights=await json(join(root,'final/review.json'));
const sources=await json(join(root,'sources/report.json')),publication=await json(join(root,'release/review.json'));
const library=await json(join(root,'release/native/report.json')),legacy=await json(join(root,'release/legacy/report.json'));
const source=await fingerprintRuntimeSource(process.cwd());
for(const r of [final,sources,library,legacy]){assert.equal(r.result,'PASS');assert.deepEqual(r.errors,[]);assert.equal(r.source.value,source.value);assert.equal(r.sourceAfter.value,source.value);}
assert.equal(publication.result,'PASS');assert.equal(publication.publishedSourceSha256,source.value);assert.equal(publication.mediaRefreshed,2);assert(publication.untouchedMediaAndReceiptsUnchanged&&publication.candleMediaAndReceiptUnchanged);
assert.equal(heights.result,'PASS');assert.equal(heights.valuesRead,54525952);assert.equal(heights.scenes.length,13);
assert.deepEqual(final.recipeControlsById,{});assert.deepEqual(final.camerasById,{});
const targetIds=['torche','brasier','foyer','panache','bois','nappe','piece','animated-jet','vortex','impulse'];
for(const id of targetIds)assert(heights.scenes.find(s=>s.id===id).meanWithinTarget,id+': mean height must remain 50–65 percent');
for(const s of heights.scenes){assert(s.topBelowDiagnosticRed,s.id);for(const c of s.captures)assert.equal(c.topTemperature,0,s.id+': top rows');}
for(const s of final.scenes)for(const c of s.captures){assert(c.camera.fov>=35&&c.camera.fov<=45);assert.equal(c.controls.showDomainBounds,false);}
for(const c of final.scenes.find(s=>s.id==='piece').captures)assert.equal(c.camera.fov,38);
const bundle=async path=>{const b=await readFile(path);assert.equal(b.readUInt32LE(8),2);return {bytes:b,document:JSON.parse(b.subarray(16,16+b.readUInt32LE(12))).scene};};
const newHeights={'animated-jet':12,vortex:6,impulse:14,'blown-smoke':8};
const oldHeights=await json(join(base,'source-order/heights/report.json'));
for(const [id,height] of Object.entries(newHeights)){
 const before=await bundle(join(base,'source-order/green',id,'scene.flame-scene')),after=await bundle(join(root,'sources',id,'scene.flame-scene'));
 assert.equal(after.document.controls.domainHeight,height);
 assert.deepEqual({...after.document.controls,domainHeight:before.document.controls.domainHeight},before.document.controls,id+': only domain height changes');
 assert.deepEqual(after.document.emitters,before.document.emitters,id+': source, force schedule and emitter pose stay authored');
 assert.deepEqual(final.scenes.find(s=>s.id===id).captures[0].emitters[0].worldBoundsSize,oldHeights.scenes.find(s=>s.id===id).captures[0].emitters[0].worldBoundsSize,id+': actual world geometry size');
}
const old=await bundle(join(base,'source-order/refusals/before/legacy-source/scene.flame-scene'));
assert.equal(old.document.controls.domainHeight,8);assert.equal(sha256(old.bytes),sources.legacySource.bundleSha256);assert(sources.legacySource.controlsUnchanged&&sources.legacySource.emittersUnchanged);
const before=await json(join(base,'source-order/green/report.json')),p=sources.sourcePerformance,b=before.sourcePerformance;
assert(p.samples>=550&&p.durationMs>=10000);assert(p.medianFps>=55&&p.p95<=20||p.mean<=b.mean*1.1);
assert.deepEqual(sources.performanceContext,{canvas:[1279,852],steps:40,scale:.42,id:'animated-jet'});
assert(final.performance.medianFps>=55&&final.performance.intervalP95Ms<=20);
assert.equal(final.performanceContext.domainHeight,12);assert.equal(final.performanceContext.jitter,1);assert.equal(final.performanceContext.temporalPass,true);
assert.equal(final.performanceContext.raySteps,40);assert.equal(final.performanceContext.renderScale,.42);
const camera=await json(join(base,'piece-camera-fov38-r2/report.json'));assert.equal(camera.result,'PASS');
for(const c of camera.cases[0].captures){assert(c.aa.pixels.identical&&c.rollback.pixels.identical);assert.equal(c.aa.hashA,c.rollback.hashA);assert.equal(c.photoAfter.camera.fov,38);}
const result={result:'PASS',sourceSha256:source.value,scenes:13,finiteHalfValues:heights.valuesRead,
 heights:heights.scenes.map(({id,metric,meanTip,meanWithinTarget,topBelowDiagnosticRed})=>({id,metric,meanTip,meanWithinTarget,topBelowDiagnosticRed})),
 performanceBefore:b,performance:p,meanChangePercent:(p.mean/b.mean-1)*100,sourceDoseAndPosesUnchanged:4,oldHeight8FileUnchanged:true,
 mediaRefreshed:2,otherMediaAndReceiptsUnchanged:12,historicalAa:6,
 scope:'Nine recipe/scene framings and three warm-source height targets at 3/6 simulated seconds. Braise/cold smoke stay low and Nappe finite. Cold horizontal source unchanged; its optional height preference remains pending. Visual boards are reviewed separately; no global realism, all-time ceiling, physics or Windows claim.'};
await writeFile(join(root,'review.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({result:result.result,sourceSha256:result.sourceSha256,scenes:result.scenes,finiteHalfValues:result.finiteHalfValues,meanChangePercent:result.meanChangePercent}));
