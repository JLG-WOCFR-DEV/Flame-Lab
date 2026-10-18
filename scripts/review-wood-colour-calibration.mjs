/** Independent receipts for the held-field comparison and shipped product paths. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { WOOD_COLOR_LOOK } from '../src/workbench/flameColorPresets.ts';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const root=resolve('artifacts/plan-codex-2026-10-16/2.4'),json=async path=>JSON.parse(await readFile(path,'utf8'));
const wood=await json(join(root,'recalibrage-gamma-bois-r6/report.json')),ac=await json(join(root,'recalibrage-gamma-ac-r7/report.json'));
const native=await json(join(root,'wood-colour-native-final/report.json')),legacy=await json(join(root,'wood-colour-legacy-final/report.json'));
for(const r of [wood,ac,native,legacy]){assert.equal(r.result,'PASS');assert.deepEqual(r.errors,[]);}
const source=await fingerprintRuntimeSource(process.cwd());assert.equal(native.source.value,source.value);assert.equal(native.sourceAfter.value,source.value);
assert.equal(wood.source.value,ac.source.value);assert.equal(wood.source.value,wood.sourceAfter.value);assert.equal(ac.source.value,ac.sourceAfter.value);
const cases=[...wood.cases,...ac.cases];assert.deepEqual(cases.map(c=>c.id).sort(),['bois','bougie','default']);
const windows=[];let rollbacks=0;
for(const c of cases){
  assert.deepEqual(c.captures.map(t=>t.target),[3,6]);
  for(const t of c.captures){
    assert(t.aa.pixels.identical&&t.rollback.pixels.identical);assert.equal(t.aa.hashA,t.rollback.hashA);rollbacks++;
    for(const s of [t.photoBefore,t.photoAfter]){assert.equal(s.requested,true);assert.equal(s.jitter,1);assert.equal(s.hasPass,true);assert.equal(s.scale,.42);assert.equal(s.requestedScale,.42);}
    assert.deepEqual(t.photoAfter.controls,{...c.before.controls,volumeEmissionGain:c.candidateGain,...c.candidatePatch});
    if(c.id==='bougie'){assert.deepEqual(c.candidatePatch,{});assert.deepEqual(t.photoAfter.controls,c.before.controls);}
    else{for(const [k,v]of Object.entries(c.candidatePatch))assert.deepEqual(WOOD_COLOR_LOOK[k],v);assert.equal(t.photoAfter.toneMapping,6);assert.equal(t.photoAfter.outputColorTransform,false);assert.equal(t.photoAfter.bloomActive,true);assert.equal(t.photoAfter.bloomScale,.25);}
  }
  if(c.performanceAfter){
    for(const p of [c.performanceBefore,c.performanceAfter]){assert(p.durationMs>=10000&&p.samples>=500);assert.deepEqual(p.viewport,[1280,900,1]);assert.deepEqual(p.canvas,[1279,852]);for(const s of [p.renderStart,p.renderEnd]){assert.equal(s.raySteps,40);assert.equal(s.volumeScale,.42);assert.equal(s.jitter,1);}}
    assert(c.performanceAfter.medianFps>=55&&c.performanceAfter.p95<=20||c.performanceAfter.mean<=c.performanceBefore.mean*1.1);windows.push({scene:c.id,before:c.performanceBefore,after:c.performanceAfter});
  }
}
assert.equal(windows.length,2);
for(const key of ['manual','guided','restored']){const s=native[key];for(const[k,v]of Object.entries(WOOD_COLOR_LOOK))assert.deepEqual(s.controls[k],v);assert.equal(s.quality,'safe');assert.equal(s.toneMapping,6);assert.equal(s.outputColorTransform,false);assert.equal(s.bloomActive,true);assert.equal(s.bloomScale,.25);}
assert.equal(native.manual.controls.fireIntensity,native.beforeManual.controls.fireIntensity);assert.equal(native.economy.controls.bloom,false);assert.equal(native.economy.bloomActive,false);assert.equal(native.economy.temporalPass,false);
const configBytes=await readFile(join(root,'wood-colour-native-final/flame-lab.config.json')),config=JSON.parse(configBytes),bundle=await readFile(join(root,'wood-colour-native-final/wood.flame-scene'));
assert.equal(config.schemaVersion,1);assert.equal(config.bundle.schemaVersion,2);assert.equal(bundle.readUInt32LE(8),2);assert.equal(sha256(bundle),config.bundle.sha256);assert.equal(sha256(bundle),native.portable.bundleSha256);assert.equal(sha256(configBytes),native.portable.jsonSha256);
assert.equal(legacy.legacy.length,6);for(const c of legacy.legacy){assert(c.aa.pixels.identical);assert.equal(c.aa.hashA,c.expected);}
const files=['sidecar.json',...['bougie','torche','brasier','foyer','braise','fumee-froide','panache'].flatMap(id=>[`${id}.webp`,`${id}-atlas.webp`])];
for(const file of files)assert.deepEqual(await readFile(join('public/effect-library',file)),await readFile(join('artifacts/plan-codex-2026-10-16/3.3/before',file)));
const review={result:'PASS',runtimeSourceSha256:source.value,comparisonSourceSha256:wood.source.value,heldFieldRollbacks:rollbacks,historicalAa:6,candleControlsUnchanged:true,
  nativePaths:['simple-colour-selection','new-wood-scene','configuration-export','native-reimport','economy-without-bloom-or-history'],windows,publicMediaUnchanged:15,
  scope:'Wood colour calibration only. No approval of structural grain, framing, global profile bloom, other recipes or Windows. Visual judgement is recorded separately.'};
await writeFile(join(root,'wood-colour-review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({result:review.result,runtimeSourceSha256:source.value,heldFieldRollbacks:rollbacks,historicalAa:6}));
