import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { EFFECT_LIBRARY } from '../src/workbench/effectLibrary.ts';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const root=resolve('artifacts/plan-codex-2026-10-16/3.3/temporal-defaults');
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const native=await json(join(root,'native-final/report.json')),legacy=await json(join(root,'legacy-final/report.json')),cost=await json(join(root,'full-viewport-cost-final/report.json')),reset=await json(join(root,'reset-quality-green/report.json'));
for(const report of [native,legacy,cost]){assert.equal(report.result,'PASS');assert.deepEqual(report.errors,[]);}
const source=await fingerprintRuntimeSource(process.cwd());
for(const report of [native,cost]){assert.equal(report.source.value,source.value);assert.equal(report.sourceAfter.value,source.value);}
assert.equal(reset.result,'PASS');assert.equal(reset.source.value,source.value);assert.equal(reset.before.pass,.3125);assert.equal(reset.after.pass,.42);assert.equal(reset.after.metadata,.42);assert.equal(reset.presentation.damp,.84);
assert.equal(native.recipes.length,7);
for(const entry of EFFECT_LIBRARY){
  const receipt=native.recipes.find(r=>r.id===entry.id);assert(receipt);
  assert.deepEqual(receipt.temporal,{requested:true,jitter:1,hasPass:true});assert.equal(receipt.controls.temporalDenoise,true);
  const configBytes=await readFile(join(root,'native-final',entry.id,'flame-lab.config.json')),config=JSON.parse(configBytes),bundle=await readFile(join(root,'native-final',entry.id,'scene.flame-scene'));
  assert.equal(sha256(configBytes),receipt.jsonSha256);assert.equal(sha256(bundle),receipt.bundleSha256);assert.equal(sha256(bundle),config.bundle.sha256);
  assert.equal(config.schemaVersion,1);assert.equal(config.bundle.schemaVersion,2);assert.equal(bundle.readUInt32LE(8),2);assert.equal(receipt.nativeImport,true);
  if(entry.id!=='bougie')assert.equal(receipt.history,true);
}
assert.deepEqual(native.economyCard,{quality:'low',requested:false,jitter:0,hasPass:false});
assert.deepEqual(native.historicalCandle,{quality:'safe',requested:false,jitter:0,hasPass:false});
const historical=await readFile(join(root,'historical-candle.flame-scene'));
const header=JSON.parse(historical.subarray(16,16+historical.readUInt32LE(12)).toString());assert.equal(header.scene.controls.temporalDenoise,false);
assert.equal(legacy.legacy.length,6);for(const r of legacy.legacy){assert(r.aa.pixels.identical);assert.equal(r.aa.hashA,r.expected);}
assert.equal(cost.baselinePatch.temporalDenoise,false);assert.equal(cost.candidatePatch.temporalDenoise,true);assert.equal(cost.costOnly,true);
const window=cost.cases[0];assert.equal(window.id,'panache');for(const p of [window.performanceBefore,window.performanceAfter]){assert(p.durationMs>=10000);assert(p.samples>=500);assert(p.simulationEnd-p.simulationStart>=9);}
for(const [p,enabled]of [[window.performanceBefore,false],[window.performanceAfter,true]]){assert.deepEqual(p.viewport,[1280,900,1]);assert(p.canvas[0]>=1270&&p.canvas[1]>=800);for(const state of [p.renderStart,p.renderEnd]){assert.equal(state.requested,enabled);assert.equal(state.jitter,enabled?1:0);assert.equal(state.hasPass,enabled);assert.equal(state.targets.length,enabled?2:0);assert.equal(state.requestedScale,.42);assert.equal(state.volumeScale,.42);assert.equal(state.raySteps,40);}if(enabled){assert.equal(p.renderEnd.historyValid,1);assert.equal(p.renderEnd.inputRtt,false);}}
assert(window.performanceAfter.medianFps>=55&&window.performanceAfter.p95<=20||window.performanceAfter.mean<=window.performanceBefore.mean*1.1);
assert.equal(native.temporalTargets.historyValid,1);assert.equal(native.temporalTargets.targets.length,2);
let targetBytes=0;for(const t of native.temporalTargets.targets){assert(t.width>0&&t.height>0);assert.equal(t.type,1016);targetBytes+=t.width*t.height*4*2;}
for(const file of ['sidecar.json',...EFFECT_LIBRARY.flatMap(e=>[`${e.id}.webp`,`${e.id}-atlas.webp`])])assert.deepEqual(await readFile(join('public/effect-library',file)),await readFile(join('artifacts/plan-codex-2026-10-16/3.3/before',file)));
const review={result:'PASS',sourceSha256:source.value,cardsWithActiveFilter:7,economyNoFilter:true,oldCandleExplicitFalse:true,historyPairs:6,historicalAa:6,
  fullViewportCost:{before:window.performanceBefore,after:window.performanceAfter},libraryCost:{before:native.static,after:native.playback,canvas:native.canvas},
  temporalTargets:{...native.temporalTargets,bytes:targetBytes,scope:'Two actual RGBA16F history targets at the measured library viewport; not total GPU memory.'},
  publicFilesUnchanged:15,resetScaleApplied:true,reports:{native:sha256(await readFile(join(root,'native-final/report.json'))),legacy:sha256(await readFile(join(root,'legacy-final/report.json'))),cost:sha256(await readFile(join(root,'full-viewport-cost-final/report.json')))}};
await writeFile(join(root,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify(review));
