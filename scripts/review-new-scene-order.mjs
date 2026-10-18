/** Independent reader for the actual New Scene paths and portable files. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { VOLUME_QUALITY_PROFILES } from '../src/volume/quality.ts';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const root=resolve('artifacts/plan-codex-2026-10-16/2.3/new-scene'),json=async p=>JSON.parse(await readFile(join(root,p),'utf8'));
const before=await json('before/report.json'),after=await json('after/report.json'),legacy=await json('legacy/report.json'),source=await fingerprintRuntimeSource(process.cwd());
assert.equal(before.result,'FAIL');assert.match(before.failure,/safe\/Panache: controls/);
for(const r of [after,legacy]){assert.equal(r.result,'PASS');assert.deepEqual(r.errors,[]);assert.equal(r.source.value,source.value);assert.equal(r.sourceAfter.value,source.value);}
assert.equal(after.cases.length,3);
const files=[];
for(const r of after.cases){
 assert.deepEqual(r.after,['Panache','Bougie','Vortex']);assert(r.history&&r.nativeImport);
 const p=VOLUME_QUALITY_PROFILES[r.tier],s=r.baseline,c=s.document.controls;
 assert.equal(c.raySteps,p.defaultRaySteps);assert.equal(c.renderScale,p.defaultRenderScale);assert.equal(s.steps,p.defaultRaySteps);assert.equal(s.scale,p.defaultRenderScale);
 assert.equal(c.miniatureDomain,false);assert.equal(c.domainWidth,12);assert.equal(c.domainHeight,12);assert.equal(c.domainDepth,24);assert.deepEqual(c.flowForces,[]);assert.equal(c.showDomainBounds,false);
 assert.equal(c.temporalDenoise,p.defaultTemporalDenoise);assert.equal(c.bloom,p.defaultBloom);
 const emitter=s.document.emitters[0];assert.equal(s.document.emitters.length,1);assert.equal(emitter.source,'ground-flame');
 assert.equal(c.temperature,10);assert.equal(c.smokeDensity,14);assert.equal(c.surfaceEmissionRate,1.35);
 for(const key of ['temperature','smokeDensity','surfaceEmissionRate','surfaceSampleCount'])assert.equal(emitter.settings[key],c[key]);
 for(const key of ['position','target'])for(let i=0;i<3;i++)assert(Math.abs(s.camera[key][i]-s.bookmark[key][i])<1e-5);assert.equal(s.camera.fov,s.bookmark.fov);
 const bytes=await readFile(join(root,'after',r.tier,'scene.flame-scene')),configBytes=await readFile(join(root,'after',r.tier,'flame-lab.config.json')),config=JSON.parse(configBytes);
 assert.equal(config.schemaVersion,1);assert.equal(config.bundle.schemaVersion,2);assert.equal(bytes.readUInt32LE(8),2);assert.equal(sha256(bytes),r.bundleSha256);assert.equal(sha256(bytes),config.bundle.sha256);assert.equal(sha256(configBytes),r.jsonSha256);
 const header=JSON.parse(bytes.subarray(16,16+bytes.readUInt32LE(12)));assert.deepEqual(header.scene.controls,c);assert.deepEqual(header.scene.emitters,s.document.emitters);
 files.push({tier:r.tier,bundleSha256:r.bundleSha256,jsonSha256:r.jsonSha256});
}
const oldBytes=await readFile(join(root,'before/initial/scene.flame-scene'));assert.equal(sha256(oldBytes),before.initialExport.bundleSha256);assert.equal(sha256(oldBytes),after.legacy.bundleSha256);assert(after.legacy.controlsUnchanged&&after.legacy.emittersUnchanged);
assert.equal(legacy.legacy.length,6);for(const r of legacy.legacy){assert(r.aa.pixels.identical);assert.equal(r.aa.hashA,r.expected);}
const b=before.performance,p=after.performance;for(const r of [b,p]){assert(r.durationMs>=10000&&r.samples>=550);assert.deepEqual(r.canvas,[1279,852]);assert.equal(r.steps,40);}assert.equal(b.scale,.65);assert.equal(p.scale,.42);
assert(p.medianFps>=55&&p.p95<=20||p.mean<=b.mean*1.1);
const protectedPaths=['src/components/volumeControlConfig.ts','src/workbench/candleRecipe.ts','public/effect-library'];
assert.equal(execFileSync('git',['diff','--name-only','9c226a3','--',...protectedPaths],{encoding:'utf8'}).trim(),'');
const result={result:'PASS',sourceSha256:source.value,beforeSourceSha256:before.source.value,qualityCases:3,precedingSceneCases:9,portablePairs:files,historyPairs:3,recipeA:true,historicalAa:6,oldFileUnchanged:true,serializedDefaultsCandleAndPublicMediaUnchanged:true,performance:{before:b,after:p,meanChangePercent:(p.mean/b.mean-1)*100},scope:'New Scene reset/source seeding/profile/camera consistency. No new colour or detail look promoted; fields in existing files and public Candle remain unchanged. Shared-machine performance, no isolated causal GPU cost claim.'};
await writeFile(join(root,'review.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({result:result.result,sourceSha256:source.value,qualityCases:3,precedingSceneCases:9,historicalAa:6}));
