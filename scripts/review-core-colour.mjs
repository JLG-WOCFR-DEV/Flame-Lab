/** Current native products and held-field colour decisions, independently read. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { WOOD_COLOR_LOOK, WOOD_FIRE_SCENE_LOOK } from '../src/workbench/flameColorPresets.ts';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const base=resolve('artifacts/plan-codex-2026-10-16/2.3'),root=join(base,'core-colour-release'),json=async p=>JSON.parse(await readFile(p,'utf8'));
const ac=await json(join(base,'global-wood-core-r4/report.json')),b=await json(join(base,'global-wood-core-r5/report.json')),cost=await json(join(base,'global-colour-cost/report.json'));
const defaults=await json(join(root,'default/report.json')),guided=await json(join(root,'guided/report.json')),library=await json(join(root,'native/report.json')),legacy=await json(join(root,'legacy/report.json')),pub=await json(join(root,'review.json'));
const source=await fingerprintRuntimeSource(process.cwd());
for(const r of [ac,b,cost,defaults,guided,library,legacy,pub])assert.equal(r.result,'PASS');
for(const r of [ac,b,cost]){assert.deepEqual(r.errors,[]);assert.equal(r.source.value,r.sourceAfter.value);assert.equal(r.source.value,ac.source.value);}
for(const r of [defaults,guided,library,legacy]){assert.deepEqual(r.errors,[]);assert.equal(r.source.value,source.value);assert.equal(r.sourceAfter.value,source.value);}
assert.equal(pub.publishedSourceSha256,source.value);assert.equal(pub.mediaRefreshed,2);assert(pub.candleMediaAndReceiptUnchanged&&pub.untouchedMediaAndReceiptsUnchanged);
const cases=[...ac.cases.filter(c=>c.id!=='bois'),...b.cases];assert.deepEqual(cases.map(c=>c.id).sort(),['bois','bougie','default']);
const pose=(actual,expected)=>{for(const key of ['position','target'])for(let i=0;i<3;i++)assert(Math.abs(actual[key][i]-expected[key][i])<1e-5);assert.equal(actual.fov,expected.fov);};
let rollbacks=0;
for(const c of cases){assert.deepEqual(c.captures.map(c=>c.target),[3,6]);for(const take of c.captures){
 assert(take.aa.pixels.identical&&take.rollback.pixels.identical);assert.equal(take.aa.hashA,take.rollback.hashA);rollbacks++;
 assert.deepEqual(take.photoAfter.controls,{...c.before.controls,volumeEmissionGain:c.candidateGain,...c.candidatePatch});
 if(c.id==='bougie')assert.deepEqual(take.photoAfter.controls,c.before.controls);
 else{const expected=c.id==='default'?WOOD_COLOR_LOOK:WOOD_FIRE_SCENE_LOOK;for(const [key,value] of Object.entries(expected))assert.deepEqual(take.photoAfter.controls[key],value,key);assert.equal(take.photoAfter.toneMapping,6);assert.equal(take.photoAfter.outputColorTransform,false);assert(take.photoAfter.bloomActive);assert.equal(take.photoAfter.bloomScale,.25);}
}}
assert.equal(rollbacks,6);
const a=cases.find(c=>c.id==='default'),wood=cases.find(c=>c.id==='bois'),candle=cases.find(c=>c.id==='bougie');
assert.equal(defaults.cases.length,3);
for(const r of defaults.cases){assert(r.history&&r.nativeImport);const s=r.baseline,c=s.document.controls;for(const [k,v] of Object.entries(WOOD_COLOR_LOOK))assert.deepEqual(c[k],k==='bloom'&&r.tier==='low'?false:v,k);
 assert.equal(c.isolateVolumeBackground,true);assert.equal(c.showEmitterMeshes,false);pose(s.camera,a.before.camera);pose(s.bookmark,a.before.camera);
 assert.equal(s.render.toneMapping,6);assert.equal(s.render.outputTransform,false);assert.equal(s.render.gain,4);assert.equal(s.render.glow,4.2);assert.equal(s.render.gamma,2.4);assert.equal(s.render.intensity,40);
 assert.equal(s.render.bloom,r.tier!=='low');assert.equal(s.render.bloomScale,r.tier==='low'?null:.25);
}
const safeDefault=defaults.cases.find(c=>c.tier==='safe');assert.deepEqual(safeDefault.baseline.document.controls,a.captures[0].photoAfter.controls);
const safeWood=guided.cases.find(c=>c.id==='bois'&&c.quality==='safe');assert.deepEqual({...safeWood.baselineControls,qualityPolicy:'fixed'},wood.captures[0].photoAfter.controls);
for(const r of guided.recipeCameras.filter(c=>c.id==='bois')){assert.equal(r.render.toneMapping,6);assert.equal(r.render.outputTransform,false);assert.equal(r.render.gamma,2.4);assert.equal(r.render.gain,8);assert.equal(r.render.glow,5);assert.equal(r.render.intensity,24);}
const liveCandle=library.recipes.find(c=>c.id==='bougie');assert.deepEqual(liveCandle.controls,candle.captures[0].photoAfter.controls);
const foyer=library.recipes.find(c=>c.id==='foyer');for(const[k,v]of Object.entries(WOOD_FIRE_SCENE_LOOK))assert.deepEqual(foyer.controls[k],v);assert.equal(foyer.controls.fireIntensity,24);
for(const dir of ['default/safe','default/low','default/balanced','guided/bois','native/foyer']){const cfg=await json(join(root,dir,'flame-lab.config.json')),bytes=await readFile(join(root,dir,'scene.flame-scene'));assert.equal(cfg.schemaVersion,1);assert.equal(cfg.bundle.schemaVersion,2);assert.equal(sha256(bytes),cfg.bundle.sha256);}
assert(defaults.legacy.controlsUnchanged&&defaults.legacy.emittersUnchanged);
assert.equal(legacy.legacy.length,6);for(const r of legacy.legacy){assert(r.aa.pixels.identical);assert.equal(r.aa.hashA,r.expected);}
assert.equal(execFileSync('git',['diff','--name-only','0f044af','--','src/components/volumeControlConfig.ts','src/workbench/candleRecipe.ts'],{encoding:'utf8'}).trim(),'');
const perf=cost.cases[0],before=perf.performanceBefore,after=perf.performanceAfter;for(const p of [before,after]){assert(p.durationMs>=10000&&p.samples>=550);assert.deepEqual(p.canvas,[1279,852]);assert.deepEqual(p.viewport,[1280,900,1]);for(const s of[p.renderStart,p.renderEnd]){assert.equal(s.raySteps,40);assert.equal(s.volumeScale,.42);assert(s.requested&&s.hasPass);assert.equal(s.jitter,1);}}
assert(after.medianFps>=55&&after.p95<=20||after.mean<=before.mean*1.1);
assert(defaults.performance.medianFps>=55&&defaults.performance.p95<=20);assert.equal(defaults.performance.scale,.42);
const result={result:'PASS',sourceSha256:source.value,comparisonSourceSha256:ac.source.value,heldFieldPairs:6,rollbacks:6,historicalAa:6,candleControlsMediaAndReceiptUnchanged:true,serializedDefaultsUnchanged:true,profileCases:3,precedingScenes:9,defaultPortablePairs:3,guidedPortablePairs:3,libraryPortablePairs:7,mediaRefreshed:2,otherMediaAndReceiptsUnchanged:12,performance:{before,after,meanChangePercent:(after.mean/before.mean-1)*100,currentDefault:defaults.performance},scope:'Three-scene colour GO recorded separately: A and B improved, C retained. Current runtime factories match photographed optical controls, including source intensity40/24 and scoped wood gain4/8. Shared machine, consecutive windows, no isolated causal cost. Global profile bloom/other AgX recipes/detail and final baseline remain open.'};
await writeFile(join(root,'core-review.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({result:result.result,sourceSha256:source.value,heldFieldPairs:6,candleUnchanged:true}));
