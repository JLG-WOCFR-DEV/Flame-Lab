/** Camera-only continuation of the qualified 941a640 height recipes. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { stripTypeScriptTypes } from 'node:module';
import { join, resolve } from 'node:path';
import { EFFECT_LIBRARY_FRAMES } from '../src/workbench/effectLibraryFrames.ts';
import { SCENE_LIBRARY } from '../src/workbench/sceneLibrary.ts';
import { fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const base=resolve('artifacts/plan-codex-2026-10-16/3.1'),root=join(base,'closer-camera-release');
const json=async p=>JSON.parse(await readFile(p,'utf8'));
const pilot=await json(join(base,'closer-camera-r2/report.json')),cost=await json(join(base,'closer-camera-cost/report.json'));
const pub=await json(join(root,'review.json')),native=await json(join(root,'native/report.json')),guided=await json(join(root,'guided/report.json')),legacy=await json(join(root,'legacy/report.json'));
const height=await json(join(base,'framing-finish/review.json')),source=await fingerprintRuntimeSource(process.cwd());
for(const r of [pilot,cost,height,pub,native,guided,legacy])assert.equal(r.result,'PASS');
assert.equal(pilot.source.value,height.sourceSha256);assert.equal(cost.source.value,height.sourceSha256);
assert.equal(pub.publishedSourceSha256,source.value);assert.equal(pub.mediaRefreshed,6);assert(pub.untouchedMediaAndReceiptsUnchanged&&pub.candleMediaAndReceiptUnchanged);
for(const r of [native,guided,legacy]){assert.equal(r.source.value,source.value);assert.equal(r.sourceAfter.value,source.value);assert.deepEqual(r.errors,[]);}
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'});
const changedCode=git('diff','--name-only','941a640','--','src').trim().split('\n');
assert.deepEqual(changedCode,['src/workbench/effectLibraryFrames.ts','src/workbench/sceneLibrary.ts']);
const oldScene=git('show','941a640:src/workbench/sceneLibrary.ts'),newScene=await readFile('src/workbench/sceneLibrary.ts','utf8');
const maskCamera=s=>s.replace(/^\s*camera: \{ position: \[.*\], target: \[.*\], fov: \d+ \},$/gm,'CAMERA');
assert.equal(maskCamera(oldScene),maskCamera(newScene),'No scene setting changes behind a camera-only claim');
const oldFrameCode=stripTypeScriptTypes(git('show','941a640:src/workbench/effectLibraryFrames.ts'));
const oldFrames=(await import('data:text/javascript;base64,'+Buffer.from(oldFrameCode).toString('base64'))).EFFECT_LIBRARY_FRAMES;
for(const [id,frame] of Object.entries(EFFECT_LIBRARY_FRAMES)){const old=oldFrames[id];assert.deepEqual({...frame,position:old.position,target:old.target,fov:old.fov},old);if(!['torche','brasier','foyer'].includes(id))assert.deepEqual(frame,old);}
const pose=(actual,expected,label)=>{for(const key of ['position','target'])for(let i=0;i<3;i++)assert(Math.abs(actual[key][i]-expected[key][i])<1e-5,label+' '+key);assert.equal(actual.fov,expected.fov);};
assert.equal(pilot.cases.length,4);
for(const r of pilot.cases){
 const expected=r.id==='bois'?SCENE_LIBRARY.find(s=>s.id==='bois').camera:EFFECT_LIBRARY_FRAMES[r.id];pose(r.candidateCamera,expected,r.id);
 assert.equal(r.captures.length,2);
 for(const c of r.captures){assert(c.aa.pixels.identical&&c.rollback.pixels.identical);assert.equal(c.aa.hashA,c.rollback.hashA);pose(c.photoAfter.camera,expected,r.id);assert.deepEqual(c.photoAfter.controls,r.before.controls,'The photographed candidate changes no controls');}
}
assert.equal(guided.cases.length,5);assert(guided.recipeCameras.length>=13);
for(const r of guided.recipeCameras){const expected=SCENE_LIBRARY.find(s=>s.id===r.id).camera;pose(r.live,expected,r.id+' live');pose(r.bookmark,expected,r.id+' A');}
assert.equal(native.recipes.length,7);
for(const id of ['torche','brasier','foyer']){const config=await json(join(root,'native',id,'flame-lab.config.json'));pose(config.camera,EFFECT_LIBRARY_FRAMES[id],id+' configuration');}
const config=await json(join(root,'guided/bois/flame-lab.config.json'));pose(config.camera,SCENE_LIBRARY.find(s=>s.id==='bois').camera,'Bois configuration');
const c=cost.cases[0],before=c.performanceBefore,after=c.performanceAfter;
assert(before.durationMs>=10000&&after.durationMs>=10000);
for(const p of [before,after]){assert.deepEqual(p.viewport,[1280,900,1]);assert.deepEqual(p.canvas,[1279,852]);for(const r of [p.renderStart,p.renderEnd]){assert.equal(r.raySteps,40);assert.equal(r.volumeScale,.42);assert(r.requested&&r.hasPass);assert.equal(r.jitter,1);}}
pose(after.renderStart.camera,SCENE_LIBRARY.find(s=>s.id==='bois').camera,'Measured candidate');
assert(after.medianFps>=55&&after.p95<=20||after.mean<=before.mean*1.1);
const result={result:'PASS',sourceSha256:source.value,heightEvidenceSourceSha256:height.sourceSha256,
 cameraOnlyCodeChanges:changedCode,heldPairs:8,exactRollbacks:8,actualRecipeAAndLiveCameras:guided.recipeCameras.length,portableEffectCameras:3,portableWoodCamera:true,
 mediaRefreshed:6,otherMediaAndReceiptsUnchanged:8,candleUnchanged:true,legacyAa:6,heightsRetainedAtCommit:'941a640',
 performance:{before,after,meanChangePercent:(after.mean/before.mean-1)*100,scope:'Consecutive live wood windows, simulated3.12–13.12 then13.32–23.33s; shared machine, no matched-field causal cost claim.'},
 scope:'Closer native library cameras and A bookmarks, unchanged simulation/settings/shader relative to941a640. Height receipts retain their original hash/scope. Nine-view board combines labelled held-field camera candidates with unchanged height-campaign images. Global colour/detail/bloom, startup, final baseline and Windows remain open.'};
await writeFile(join(root,'camera-review.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({result:result.result,sourceSha256:source.value,heldPairs:8,mediaRefreshed:6}));
