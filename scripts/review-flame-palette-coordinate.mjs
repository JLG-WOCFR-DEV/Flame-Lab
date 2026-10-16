import assert from 'node:assert/strict';
import {readFile,writeFile}from'node:fs/promises';
import {resolve,join}from'node:path';
import utilsBundle from'playwright-core/lib/utilsBundle';
import {sha256}from'./build-provenance/identity.mjs';
const base=resolve('artifacts/flame-palette-coordinate-2026-10-13'),receipts=[];
const bytes=async path=>{const d=await readFile(path);receipts.push({path,bytes:d.length,sha256:sha256(d)});return d};
const json=async path=>JSON.parse(await bytes(path));
const modes=['historical','hybrid','hybrid-repeat','glow','glow-repeat','return'];let png=0,aaPairs=0,returns=0,fieldPairs=0,numeric=0,maxNumericError=0;const campaigns=[];
for(const run of ['pilot-r1','campaign-r1']){
 const root=join(base,run),r=await json(join(root,'report.json'));assert.equal(r.status,'pass-receipts');assert.deepEqual(r.errors,[]);assert.equal(r.sourceBefore.value,'efa949715a227fc8ee4445f28fad61ee84b7d0090f91c7ad9d7282a037b84789');assert.equal(r.sourceBefore.value,r.sourceAfter.value);
 for(const p of r.protocol)assert.equal(sha256(await readFile(join(base,'operations/protocol-r1',p.path))),p.sha256);
 assert.equal(sha256(await readFile(r.reference.path)),r.reference.sha256);const ref=JSON.parse(await readFile(r.reference.path));
 assert.deepEqual(r.cases.map(c=>c.quality+'-'+c.recipe),run==='pilot-r1'?['safe-animated-jet']:['safe-torche','safe-animated-jet','balanced-torche','balanced-animated-jet','safe-fumee-froide']);
 assert.equal(r.numeric.records.length,216);assert.equal(r.numeric.temporaryPassDisposed,true);assert.equal(r.numeric.temporaryStorageDestroyed,true);
 for(const p of r.numeric.records){const [temperature,glow,mode,active]=p.input.map(v=>typeof v==='number'?Math.fround(v):NaN);const valid=Number.isFinite(glow)&&glow>=0&&glow<=1;
  const expected=active&&valid&&mode===1?(temperature+glow)/2:active&&valid&&mode===2?glow:temperature;const error=Math.abs(p.result-expected);
  assert(Number.isFinite(p.result)&&p.result>=0&&p.result<=1&&error<2e-6);assert.equal(p.temperatureAfter,temperature);maxNumericError=Math.max(maxNumericError,error);numeric++;
 }
 let cells=0;
 for(const c of r.cases){assert.equal(c.environment.adapterIsFallback,false);assert.equal(c.status,'pass-receipts');assert.equal(c.prepared.defaultUniform,0);const original=ref.cases.find(p=>p.quality===c.quality&&p.recipe===c.recipe);
  assert.deepEqual(c.prepared.controls,{...original.source.controls,paused:true,emissionEnabled:true});const cold=c.recipe==='fumee-froide',targets=run==='pilot-r1'||cold?[3]:[3,6];assert.deepEqual(c.targets,targets);assert.deepEqual(c.series.map(s=>s.target),targets);
  const scale=c.quality==='safe'?.42:.7;
  for(const s of c.series){assert(Math.abs(s.clock-s.target)<1e-9);assert.deepEqual(s.cameraBefore,s.cameraAfter);assert.deepEqual(s.fieldHashesBefore,s.fieldHashesAfter);assert.equal(Object.keys(s.fieldHashesBefore).length,7);for(const h of Object.values(s.fieldHashesBefore))assert.match(h,/^[a-f0-9]{64}$/);fieldPairs+=7;
   assert.equal(s.rollbackUniform,0);assert.equal(s.originalLoopRestored,true);assert.equal(s.records.length,24);let previous=-1;
   for(const p of s.records){assert(p.frame>previous);previous=p.frame;assert(p.renderCalls>=3);assert.equal(p.clock,s.clock);assert.deepEqual(p.canvas,[879,779]);assert.equal(p.materialRaySteps,128);assert.deepEqual(p.budget,{raySteps:128,effectiveRaySteps:128,renderScale:scale,effectiveRenderScale:scale});assert.deepEqual(p.controls,s.controls);
    assert.equal(p.uniform,p.mode.startsWith('hybrid')?1:p.mode.startsWith('glow')?2:0);assert.equal(p.optics.fieldAvailable,p.context!=='missing-field');assert.equal(p.optics.active,['lifetime','compensated'].includes(p.context));
    assert.deepEqual(p.optics.options,{enabled:p.context!=='current',opacity:p.context==='compensated'?.1125:.9,brightness:p.context==='compensated'?32:4,reconstruction:'linear',depthMode:'historical'});
    assert.match(p.png.file,/^[a-zA-Z0-9_.-]+\.png$/);const d=await bytes(join(root,p.png.file));assert.equal(d.length,p.png.bytes);assert.equal(sha256(d),p.png.sha256);const decoded=utilsBundle.PNG.sync.read(d);assert.deepEqual([decoded.width,decoded.height],[879,779]);assert.equal(sha256(decoded.data),p.png.pixelSha256);png++;
   }
   for(const context of ['current','lifetime','compensated','missing-field']){const p=s.records.filter(p=>p.context===context);assert.deepEqual(p.map(p=>p.mode),modes);assert.equal(p[0].png.pixelSha256,p[5].png.pixelSha256);assert.equal(p[1].png.pixelSha256,p[2].png.pixelSha256);assert.equal(p[3].png.pixelSha256,p[4].png.pixelSha256);aaPairs+=3;returns++;
    if(context==='current'||context==='missing-field'||cold)for(const q of p)assert.equal(q.png.pixelSha256,p[0].png.pixelSha256);else{assert.notEqual(p[0].png.pixelSha256,p[1].png.pixelSha256);assert.notEqual(p[0].png.pixelSha256,p[3].png.pixelSha256);}
   }
   assert.equal(s.records.find(p=>p.context==='current').png.pixelSha256,s.records.find(p=>p.context==='missing-field').png.pixelSha256);cells++;
  }
 }
 assert(r.cleanup.every(p=>p.disposed&&p.deviceDestroyed));campaigns.push({run,cells,cases:r.cases.length});
}
assert.equal(png,240);assert.equal(aaPairs,120);assert.equal(returns,40);assert.equal(fieldPairs,70);assert.equal(numeric,432);
const review={method:'received-glow-palette-coordinate-review-v1',status:'pass-scoped-receipts-look-not-retained',sourceSha256:'efa949715a227fc8ee4445f28fad61ee84b7d0090f91c7ad9d7282a037b84789',readerSha256:sha256(await readFile('scripts/review-flame-palette-coordinate.mjs')),png,aaPairs,returns,fieldPairs,numeric,maxNumericError,temperatureVariablePreserved:true,metadataUnavailableFallbackPixelExact:true,smokePaletteVariantsPixelExact:true,campaigns,receipts,nativeUi:false,normalSpeedVisualApproval:false,performanceBaseline:false,defaultPromotion:false,windowsNvidia:false};
await writeFile(join(base,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,png,aaPairs,returns,fieldPairs,numeric,maxNumericError}));
