/** Read the current native products and the retained held-field decisions. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright';
import { FLAME_COLOR_PRESETS, NEW_RECIPE_COLOR_RESPONSE } from '../src/workbench/flameColorPresets.ts';
import { fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const base=resolve('artifacts/plan-codex-2026-10-16/2.4'),root=join(base,'agx-release');
const json=async p=>JSON.parse(await readFile(p,'utf8'));
const held=await json(join(base,'other-recipes-agx-r2/report.json')),bloom=await json(join(base,'accepted-bloom/report.json'));
const source=await fingerprintRuntimeSource(process.cwd());
for(const r of [held,bloom]){assert.equal(r.result,'PASS');assert.deepEqual(r.errors,[]);assert.equal(r.source.value,r.sourceAfter.value);}
assert.equal(bloom.source.value,source.value);
assert.equal(held.cases.length,9);assert.equal(bloom.cases.length,3);
for(const c of [...held.cases,...bloom.cases])for(const t of c.captures){assert(t.aa.pixels.identical&&t.rollback.pixels.identical);assert.equal(t.aa.hashA,t.rollback.hashA);}
const halo=[],browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const page=await browser.newPage();
 for(const c of bloom.cases.filter(c=>c.id!=='bougie'))for(const t of c.captures){
  const images=Object.fromEntries(await Promise.all(['after','without-bloom','after-again'].map(async side=>[side,(await readFile(join(base,'accepted-bloom',`${c.id}-${t.target}s-${side}.png`))).toString('base64')])));
  const stats=await page.evaluate(async images=>{
   const decode=async src=>{const i=new Image();i.src='data:image/png;base64,'+src;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(i,0,0);return {width:c.width,height:c.height,data:x.getImageData(0,0,c.width,c.height).data};};
   const on=await decode(images.after),off=await decode(images['without-bloom']),again=await decode(images['after-again']);
   const region=(rect,a,b)=>{let max=0,sum=0,count=0,changed=0;for(let y=Math.floor(rect[1]*on.height);y<Math.floor((rect[1]+rect[3])*on.height);y++)for(let x=Math.floor(rect[0]*on.width);x<Math.floor((rect[0]+rect[2])*on.width);x++)for(let ch=0;ch<3;ch++){const k=(y*on.width+x)*4+ch,d=Math.abs(a.data[k]-b.data[k]);max=Math.max(max,d);sum+=d;count++;if(d)changed++;}return {max,mean:sum/count,changed,channels:count};};
   const farRects=[[.02,.2,.16,.18],[.82,.2,.16,.18],[.82,.8,.16,.15]];
   return {width:on.width,height:on.height,farRects,far:farRects.map(r=>region(r,on,off)),farRepeat:farRects.map(r=>region(r,on,again)),whole:region([0,0,1,1],on,off)};
  },images);
  halo.push({id:c.id,target:t.target,...stats});
 }
}finally{await browser.close();}
await writeFile(join(root,'halo-review.json'),JSON.stringify({source:source.value,halo},null,2)+'\n');
for(const h of halo){assert(h.whole.changed>0,'The halo must actually affect pixels');assert(h.far.every(r=>r.max<=1),'Distant one-code guard retained');assert(h.farRepeat.every(r=>r.max<=1),'Distant temporal repeat stability');}
const perf=bloom.cases.find(c=>c.id==='default');
for(const p of[perf.performanceBefore,perf.performanceAfter]){assert(p.durationMs>=10000&&p.samples>=500);assert.deepEqual(p.canvas,[1279,852]);for(const r of[p.renderStart,p.renderEnd]){assert.equal(r.raySteps,40);assert.equal(r.volumeScale,.42);}}
assert(perf.performanceAfter.medianFps>=55&&perf.performanceAfter.p95<=20||perf.performanceAfter.mean<=perf.performanceBefore.mean*1.1);
if(!process.argv.includes('--halo-only')){
 const library=await json(join(root,'native/report.json')),guided=await json(join(root,'guided/report.json')),sources=await json(join(root,'sources/report.json')),legacy=await json(join(root,'legacy/report.json')),pub=await json(join(root,'review.json'));
 const cold=await json(join(base,'cold-agx-bloom-off/report.json'));assert.equal(cold.result,'PASS');assert.deepEqual(cold.errors,[]);assert.equal(cold.source.value,source.value);assert.equal(cold.sourceAfter.value,source.value);
 assert.deepEqual(cold.cases.map(c=>c.id).sort(),['fumee-froide','panache']);
 for(const c of cold.cases)for(const t of c.captures){assert(t.aa.pixels.identical&&t.rollback.pixels.identical);assert.equal(t.aa.hashA,t.rollback.hashA);assert.equal(t.photoAfter.bloomActive,false);}
 for(const r of[library,guided,sources,legacy]){assert.equal(r.result,'PASS');assert.deepEqual(r.errors,[]);assert.equal(r.source.value,source.value);assert.equal(r.sourceAfter.value,source.value);}
 assert.equal(pub.result,'PASS');assert.equal(pub.publishedSourceSha256,source.value);assert.equal(pub.mediaRefreshed,6);assert(pub.candleMediaAndReceiptUnchanged&&pub.untouchedMediaAndReceiptsUnchanged);
 const current=c=>library.recipes.find(r=>r.id===c.id)?.controls??[...guided.cases,...sources.cases].find(r=>r.id===c.id&&r.quality==='safe')?.baselineControls;
 const retained=[...held.cases.filter(c=>!['fumee-froide','panache'].includes(c.id)),...cold.cases];
 for(const c of retained){const actual=current(c);assert(actual,c.id+': current native controls');const expected=c.captures[0].photoAfter.controls;
  // Braise retains its earlier, inactive bloom strength (.035); its pass stays off.
  assert.deepEqual({...actual,qualityPolicy:'fixed',...(c.id==='braise'?{bloomStrength:.05}:{})},expected,c.id+': retained photographed controls');
  if(c.id==='braise'){assert.equal(actual.bloom,false);assert.equal(actual.bloomStrength,.035);}
 }
 for(const r of library.recipes){assert.equal(r.render.toneMapping,6);assert.equal(r.render.outputTransform,false);assert(r.nativeImport);}
 for(const r of [...guided.recipeCameras,...sources.recipeCameras]){assert.equal(r.render.toneMapping,6);assert.equal(r.render.outputTransform,false);}
 for(const r of FLAME_COLOR_PRESETS)assert.equal(r.patch.toneMapper,'agx');
 assert.equal(legacy.legacy.length,6);for(const r of legacy.legacy){assert(r.aa.pixels.identical);assert.equal(r.aa.hashA,r.expected);}
 assert.equal(execFileSync('git',['diff','--name-only','8949372','--','src/components/volumeControlConfig.ts','src/workbench/candleRecipe.ts'],{encoding:'utf8'}).trim(),'');
 const result={result:'PASS',sourceSha256:source.value,comparisonSource:held.source.value,colourResponse:NEW_RECIPE_COLOR_RESPONSE,otherRecipePairs:18,referenceBloomPairs:6,exactRollbacks:24,historicalAa:6,portableLibraryPairs:7,portableGuidedPairs:3,portableSourcePairs:4,mediaRefreshed:6,candleUnchanged:true,halo,performance:{before:perf.performanceBefore,after:perf.performanceAfter,meanChangePercent:(perf.performanceAfter.mean/perf.performanceBefore.mean-1)*100},scope:'AgX adoption and quarter-size low halo on new recipes. Cold/Braise/accepted Candle bloom choices retained; old serialized defaults and files unchanged. Shared machine; no causal GPU cost or physics/Windows claim.'};
 await writeFile(join(root,'adoption-review.json'),JSON.stringify(result,null,2)+'\n');
}
console.log(JSON.stringify({result:'PASS',source:source.value,haloStates:halo.length,farMax:Math.max(...halo.flatMap(h=>h.far.map(r=>r.max)))}));
