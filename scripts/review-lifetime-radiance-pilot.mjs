import assert from 'node:assert/strict';
import {readFile,writeFile}from'node:fs/promises';
import {resolve,join}from'node:path';
import utilsBundle from'playwright-core/lib/utilsBundle';
import {sha256}from'./build-provenance/identity.mjs';
const b=resolve('artifacts/lifetime-radiance-2026-10-13'),root=join(b,'pilot-r1'),receipts=[];
const bytes=async p=>{const d=await readFile(p);receipts.push({path:p,bytes:d.length,sha256:sha256(d)});return d};
const r=JSON.parse(await bytes(join(root,'report.json')));assert.equal(r.status,'pass-receipts');assert.deepEqual(r.errors,[]);assert.equal(r.sourceBefore.value,'d08e20fed94c3aed44c5f5d98be0493bda27a3e55506eb5960d631e46415b167');assert.equal(r.sourceBefore.value,r.sourceAfter.value);
for(const p of r.protocol)assert.equal(sha256(await readFile(join(b,'operations/protocol-r1',p.path))),p.sha256);
assert.equal(sha256(await readFile(r.reference.path)),r.reference.sha256);assert.equal(r.cases.length,1);const c=r.cases[0];assert.equal(c.quality,'safe');assert.equal(c.recipe,'animated-jet');assert.equal(c.environment.adapterIsFallback,false);assert.equal(c.prepared.defaultUniform,0);
assert.equal(r.numeric.records.length,332);assert.equal(r.numeric.temporaryPassDisposed,true);assert.equal(r.numeric.temporaryStorageDestroyed,true);
const smooth=(a,b,v)=>{const t=Math.min(1,Math.max(0,(v-a)/(b-a)));return t*t*(3-2*t)};
let maxNumericError=0;
for(const p of r.numeric.records){const [look,power,intensity,mode]=p.input.map(v=>typeof v==='number'?Math.fround(v):NaN),x=Math.min(1,Math.max(0,look));
 const old=Math.max(x**power,x*.48**(power-1)*smooth(.14,.22,x)*smooth(8,24,intensity)),expected=p.active&&(mode===1||mode===2)?(mode===1?.48:.65)**power:old;
 const error=Math.abs(p.result-expected);assert(Number.isFinite(p.result)&&p.result>=0&&p.result<=1&&error<2e-6);maxNumericError=Math.max(maxNumericError,error);
}
assert.equal(c.series.length,1);const s=c.series[0];assert.equal(s.target,3);assert(Math.abs(s.clock-3)<1e-10);assert.deepEqual(s.cameraBefore,s.cameraAfter);assert.deepEqual(s.fieldHashesBefore,s.fieldHashesAfter);assert.equal(Object.keys(s.fieldHashesBefore).length,7);assert.equal(s.rollbackUniform,0);assert.equal(s.originalLoopRestored,true);
const modes=['historical','reference480','reference480-repeat','reference650','reference650-repeat','return'];assert.equal(s.records.length,24);let previous=-1;
for(const p of s.records){assert(p.frame>previous);previous=p.frame;assert(p.renderCalls>=3);assert.equal(p.clock,s.clock);assert.deepEqual(p.canvas,[879,779]);assert.equal(p.materialRaySteps,128);assert.deepEqual(p.budget,{raySteps:128,effectiveRaySteps:128,renderScale:.42,effectiveRenderScale:.42});assert.deepEqual(p.controls,s.controls);
 assert.equal(p.uniform,p.mode.startsWith('reference480')?1:p.mode.startsWith('reference650')?2:0);
 assert.equal(p.optics.fieldAvailable,p.context!=='missing-field');assert.equal(p.optics.active,['lifetime','compensated'].includes(p.context));
 assert.deepEqual(p.optics.options,{enabled:p.context!=='current',opacity:p.context==='compensated'?.1125:.9,brightness:p.context==='compensated'?32:4,reconstruction:'linear',depthMode:'historical'});
 const d=await bytes(join(root,p.png.file));assert.equal(d.length,p.png.bytes);assert.equal(sha256(d),p.png.sha256);const png=utilsBundle.PNG.sync.read(d);assert.deepEqual([png.width,png.height],[879,779]);assert.equal(sha256(png.data),p.png.pixelSha256);
}
for(const context of ['current','lifetime','compensated','missing-field']){const p=s.records.filter(p=>p.context===context);assert.deepEqual(p.map(p=>p.mode),modes);assert.equal(p[0].png.pixelSha256,p[5].png.pixelSha256);assert.equal(p[1].png.pixelSha256,p[2].png.pixelSha256);assert.equal(p[3].png.pixelSha256,p[4].png.pixelSha256);
 if(context==='current'||context==='missing-field')for(const q of p)assert.equal(q.png.pixelSha256,p[0].png.pixelSha256);else{assert.notEqual(p[0].png.pixelSha256,p[1].png.pixelSha256);assert.notEqual(p[0].png.pixelSha256,p[3].png.pixelSha256)}
}
assert.equal(s.records.find(p=>p.context==='current').png.pixelSha256,s.records.find(p=>p.context==='missing-field').png.pixelSha256);assert.deepEqual(r.cleanup,[{disposed:true,deviceDestroyed:true}]);
const review={method:'received-lifetime-radiance-pilot-review-v1',status:'pass-scoped-receipts-look-no-go',sourceSha256:r.sourceBefore.value,readerSha256:sha256(await readFile('scripts/review-lifetime-radiance-pilot.mjs')),png:24,aaPairs:12,returns:4,fieldHashPairs:7,gpuNumericCases:332,maxNumericError,metadataUnavailableFallbackPixelExact:true,fieldHashes:s.fieldHashesBefore,receipts,nativeUi:false,performanceBaseline:false,normalSpeedVisualApproval:false,defaultPromotion:false,windowsNvidia:false};
await writeFile(join(b,'review.json'),JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,png:24,aaPairs:12,returns:4,fieldHashPairs:7,gpuNumericCases:332,maxNumericError}));
