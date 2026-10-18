import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {sha256} from './build-provenance/identity.mjs';
import {motionFieldMetrics,densePressureResidual} from './lib/volume-motion-metrics.mjs';
import {evaluateMotionDiagnosis,evaluateMotionFields,evaluateMotionCost} from './lib/flame-motion-campaign.mjs';
const out=resolve(process.argv[2]||'output/playwright/flame-motion/roadmap-2026-10-10-r1'),reportBytes=await readFile(join(out,'report.json')),r=JSON.parse(reportBytes);let fieldFiles=0,imageFiles=0;
async function field(f){assert(/^[a-z0-9-]+\.f32\.gz$/.test(f.file));const b=await readFile(join(out,f.file));assert.equal(b.length,f.gzipBytes);assert.equal(sha256(b),f.gzipSha256);const raw=gunzipSync(b);assert.equal(raw.length,f.decodedBytes);assert.equal(sha256(raw),f.sha256);fieldFiles++;return new Float32Array(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength));}
async function image(i){assert(/^[a-z0-9-]+\.png$/.test(i.file));const bytes=await readFile(join(out,i.file));assert.equal(sha256(bytes),i.sha256);imageFiles++;return utilsBundle.PNG.sync.read(bytes);}
async function metrics(d,grid,size){const velocity=await field(d.velocity),dye=await field(d.dye);assert.deepEqual(motionFieldMetrics(velocity,dye,grid,size),d.metrics);}
function imageProxies(p){const {width:w,height:h,data}=p,luma=new Float64Array(w*h);let mean=0,max=0,bright=0,laplaceSum=0,laplaceSamples=0;
 for(let i=0;i<luma.length;i++){luma[i]=data[i*4]*.2126+data[i*4+1]*.7152+data[i*4+2]*.0722;mean+=luma[i];max=Math.max(max,luma[i]);bright+=luma[i]>180}
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x;if(luma[i]<8)continue;const lap=luma[i-1]+luma[i+1]+luma[i-w]+luma[i+w]-4*luma[i];laplaceSum+=lap*lap;laplaceSamples++}
 return {meanLuma:mean/luma.length,maxLuma:max,brightPixelFraction:bright/luma.length,lumaLaplacianRms:Math.sqrt(laplaceSum/Math.max(1,laplaceSamples)),selectedPixelCount:laplaceSamples,detailAndNoiseNotSeparated:true};}
const review={method:'received-motion-field-and-image-evidence-v1',reportSha256:sha256(reportBytes),cases:[],physicalQualification:false,nativeAppFpsCertified:false};
if(r.method==='explicit-motion-diagnosis-and-vorticity-study-v1'){
 review.outcome=evaluateMotionDiagnosis(r);for(const c of r.cases){const d=c.diagnosis,size=d.worldSize;for(const record of d.records)await metrics(record,c.grid,size);const rhs=await field(d.rhs),initial=await field(d.initialPressure);assert.equal(sha256(initial),d.pressure[0].initialPressureSha256);
  for(const p of d.pressure){const pressure=await field(p.pressure);assert.deepEqual(densePressureResidual(pressure,rhs,c.grid,size),p.residual);await metrics(p.velocity,c.grid,size);await metrics(p.scalar,c.grid,size)}
  const render=[];for(const record of c.render.records)render.push({name:record.name,...imageProxies(await image(record.image))});const trajectory=[];
  for(const run of c.runs)for(const record of run.records){await metrics(record,c.grid,size);trajectory.push({confinement:run.confinement,step:record.step,...imageProxies(await image(record.image))})}
  review.cases.push({kind:c.kind,quality:c.quality,fieldOutcome:evaluateMotionFields(c),transportRetention:d.records[1].metrics.enstrophyProxy/d.records[0].metrics.enstrophyProxy,projectionRetention:d.pressure[0].velocity.metrics.enstrophyProxy/d.records[1].metrics.enstrophyProxy,residual2to32:d.pressure.at(-1).residual.rms/d.pressure[0].residual.rms,render,trajectory});
 }
}else{assert.equal(r.method,'explicit-vorticity-full-frame-cost-v1');assert.deepEqual(r.errors,[]);assert.equal(r.sourceBefore.value,r.sourceAfter.value);assert.equal(r.environment.capabilities.adapterIsFallback,false);for(const c of r.cases){assert.deepEqual(evaluateMotionCost(c.bench,c.quality),c.outcome);for(const sample of c.bench.samples)for(const f of sample.frames)if(f.explicitEndCapture?.image)await image(f.explicitEndCapture.image);review.cases.push({quality:c.quality,kind:c.kind,outcome:c.outcome})}}
review.fieldFiles=fieldFiles;review.imageFiles=imageFiles;await writeFile(join(out,'received-review.json'),JSON.stringify(review,null,2)+'\n');console.log('[flame-motion-evidence] PASS '+fieldFiles+' field files, '+imageFiles+' images, metrics/timestamps recalculated; CPU only.');
