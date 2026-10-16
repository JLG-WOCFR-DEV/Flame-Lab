import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
import { sha256 } from './build-provenance/identity.mjs';
const folder=process.argv[2],bytes=await readFile(folder+'/report.json'),r=JSON.parse(bytes),mainBytes=await readFile(folder+'/review.json'),main=JSON.parse(mainBytes);
assert.equal(main.status,'pass-scoped-measured-no-promotion');assert.equal(main.reportSha256,sha256(bytes));assert.equal(r.mode,'matrix');
const cohorts=[];let hudSamples=0;
for(const quality of ['safe','balanced'])for(const recipe of ['torche','animated-jet']){
 const cases=r.cases.filter(c=>c.quality===quality&&c.recipe===recipe),original=cases.filter(c=>c.variant!=='mean-camera-reset'),mean=cases.filter(c=>c.variant==='mean-camera-reset');
 assert.equal(original.length,4);assert.equal(mean.length,2);
 const oldBytes=original[0].prepared.rendererMemory.texturesSize,newBytes=mean[0].prepared.rendererMemory.texturesSize;
 assert(original.every(c=>c.prepared.rendererMemory.texturesSize===oldBytes));assert(mean.every(c=>c.prepared.rendererMemory.texturesSize===newBytes));
 const colorBytes=879*779*8*3,trackedExtra=newBytes-oldBytes,additionalTrackedBytes=trackedExtra-colorBytes;
 assert.equal(trackedExtra,19172748);assert.equal(additionalTrackedBytes,879*779*4);
 for(const c of mean){assert.equal(c.prepared.nominalColorBytes,colorBytes);assert.equal(c.prepared.temporalColorTargets[0].depthBufferRequested,true);assert(c.prepared.temporalColorTargets.slice(1).every(t=>t.depthBufferRequested===false));}
 for(const c of cases){
  const dropped=c.window.after.droppedSimulationSeconds-c.window.before.droppedSimulationSeconds;assert(Number.isFinite(dropped)&&dropped>=-1e-9);
  assert(c.window.hud.length>=10);for(const h of c.window.hud){assert(Number.isFinite(h.wallSeconds)&&h.wallSeconds>=0);assert(Number.isFinite(h.simulatedSeconds));
   for(const k of ['gpuComputeMs','gpuRenderMs'])if(h[k]!==null&&h[k]!==undefined)assert(Number.isFinite(h[k])&&h[k]>=0);
  }hudSamples+=c.window.hud.length;
 }
 cohorts.push({quality,recipe,nominalTemporalColorBytes:colorBytes,nominalTemporalColorMiB:colorBytes/1048576,
  rendererTrackedTextureBytesOriginal:oldBytes,rendererTrackedTextureBytesMean:newBytes,rendererTrackedDeltaBytes:trackedExtra,rendererTrackedDeltaMiB:trackedExtra/1048576,
  trackedDeltaBeyondColorBytes:additionalTrackedBytes,depthBufferRequestedOnInput:true,totalDriverMemoryMeasured:false});
}
const contracts=[];
for(const path of ['src/volume/volumeEngineConstants.ts','src/volume/VolumeFireEngine.ts','src/volume/quality.ts'])contracts.push({path,sha256:sha256(await readFile(path))});
const review={method:'received-temporal-cost-color-target-renderer-memory-and-clock-metadata-review-v1',status:'pass-scoped-memory-and-clock-metadata',
 reportSha256:sha256(bytes),costReviewSha256:sha256(mainBytes),readerSha256:sha256(await readFile(import.meta.filename)),hudSamples,cohorts,contracts,
 scope:{nativeUi:false,totalDriverMemoryMeasured:false,depthNativeFormatNotRead:true,rendererTrackedTextureBytesAreAnEstimate:true,
  gpuHudSamplesAreAsynchronouslyResolvedPools:true,gpuCpuFramesCorrelated:false,pureGpuKernelCost:false,defaultPromoted:false}};
await writeFile(folder+'/memory-review.json',JSON.stringify(review,null,2)+'\n');console.log(JSON.stringify({status:review.status,hudSamples,cohorts}));
