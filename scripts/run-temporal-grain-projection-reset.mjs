import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';
const out='artifacts/temporal-mean-grain-2026-10-14/projection-reset-r1';await mkdir(out);
const referencePath='artifacts/temporal-mean-grain-2026-10-14/held-matrix-r1/report.json',referenceBytes=await readFile(referencePath);
const prior=JSON.parse(referenceBytes).cases.find(c=>c.quality==='safe'&&c.recipe==='animated-jet');
const files=['scripts/run-temporal-grain-projection-reset.mjs','scripts/fixtures/temporal-grain-motion-v2-probes.mjs','scripts/fixtures/TemporalMeanNode.mjs',
 'scripts/fixtures/scene-dye-transport-probes.mjs','scripts/fixtures/source-look-calibration-probes.mjs','scripts/fixtures/jet-temperature-reconstruction-probes.mjs',
 'scripts/fixtures/lifetime-warp-loop-v2-probes.mjs','scripts/fixtures/flame-field-gpu.html','src/volume/frozenRendererFrames.ts'];
const protocol=await Promise.all(files.map(async path=>({path,sha256:sha256(await readFile(path))})));
const r={method:'paused-flame-automatic-projection-history-reset-gpu-v1',startedAt:new Date().toISOString(),sourceBefore:await fingerprintRuntimeSource(process.cwd()),protocol,
 reference:{path:referencePath,sha256:sha256(referenceBytes)},errors:[],warnings:[]};
const browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});let page,context;
try{
 context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1});page=await context.newPage();page.setDefaultTimeout(180000);
 page.on('pageerror',e=>r.errors.push(e.stack||e.message));page.on('console',m=>{if(m.type()==='error')r.errors.push(m.text());if(m.type()==='warning')r.warnings.push(m.text());});
 await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality=safe');await page.waitForFunction(()=>window.flameCampaign);
 await page.addStyleTag({content:'canvas{width:879px!important;height:779px!important}'});await page.evaluate(()=>window.flameCampaign.engine.applyViewportSize(879,779));
 r.result=await page.evaluate(async({document,camera})=>{
  const c=window.flameCampaign,e=c.engine,m=await import('/scripts/fixtures/temporal-grain-motion-v2-probes.mjs');window.projectionStudy=await m.prepareTemporalMotion(c,document,camera,'mean-camera-reset');
  const s=window.projectionStudy,{FrozenRendererFrames}=await import('/src/volume/frozenRendererFrames.ts'),{temperatureFieldHashes}=await import('/scripts/fixtures/jet-temperature-reconstruction-probes.mjs');
  const before=await temperatureFieldHashes(c),clock=e.simulationTime,home=e.getCameraPose(),seed=e.uRenderFrameIndex.value;
  const driver=new FrozenRendererFrames(e.renderer,()=>e.disposed||e.gpuDeviceLost),records=[];await driver.freeze();
  try{
   for(const fov of [62,50]){
    const prior=s.alignment.status();e.applyCameraPose({...home,fov});const shots=[];
    for(const mode of ['automatic-reset','instantaneous-control']){
     e.renderPipeline.outputNode=mode==='automatic-reset'?s.graph.output:s.originalOutput;e.renderPipeline.needsUpdate=true;let png,frame;
     await driver.render(()=>{e.uRenderFrameIndex.value=777;frame=e.renderer.info.frame;e.renderPipeline.render();png=e.canvas.toDataURL('image/png').split(',')[1];});
     await c.runtime.device.queue.onSubmittedWorkDone();shots.push({mode,png,frame});
    }
    records.push({fov,before:prior,after:s.alignment.status(),shots,camera:e.getCameraPose()});
   }
  }finally{e.renderPipeline.outputNode=s.graph.output;e.renderPipeline.needsUpdate=true;e.applyCameraPose(home);e.uRenderFrameIndex.value=seed;await driver.release();}
  const after=await temperatureFieldHashes(c);return{capabilities:c.runtime.capabilities,fieldsBefore:before,fieldsAfter:after,clock,clockAfter:e.simulationTime,home,cameraAfter:e.getCameraPose(),records};
 },{document:prior.prepared.document,camera:prior.prepared.camera});
 assert.deepEqual(r.result.fieldsBefore,prior.result.fieldHashesBefore);
 for(const record of r.result.records)for(const shot of record.shots){const bytes=Buffer.from(shot.png,'base64'),p=utilsBundle.PNG.sync.read(bytes),file=record.fov+'-'+shot.mode+'.png';await writeFile(join(out,file),bytes);shot.png={file,bytes:bytes.length,sha256:sha256(bytes),pixelSha256:sha256(p.data),width:p.width,height:p.height};}
}catch(e){r.errors.push(e.stack||e.message);}
finally{
 if(page)r.cleanup=await page.evaluate(async()=>{const c=window.flameCampaign,m=await import('/scripts/fixtures/temporal-grain-motion-v2-probes.mjs'),study=window.projectionStudy?m.disposeTemporalMotion(c,window.projectionStudy):null;c.engine.dispose();await c.engine.waitForPendingGpuTiming(5000);if(c.engine.gpuTimingResolvePromise)throw Error('Timing drain incomplete');c.runtime.device.destroy();return{study,engineDisposed:c.engine.disposed,timestampDrained:true,deviceDestroyed:true};}).catch(e=>({error:e.message}));
 await context?.close();await browser.close();r.sourceAfter=await fingerprintRuntimeSource(process.cwd());if(r.sourceAfter.value!==r.sourceBefore.value)r.errors.push('Runtime source changed');
 for(const p of protocol)if(sha256(await readFile(p.path))!==p.sha256)r.errors.push('Protocol changed '+p.path);if(r.cleanup?.error)r.errors.push(r.cleanup.error);
 r.completedAt=new Date().toISOString();r.status=r.errors.length?'fail':'received-review-pending';await writeFile(out+'/report.json',JSON.stringify(r,null,2)+'\n');
}
console.log(JSON.stringify({status:r.status,stages:r.result?.records.length,errors:r.errors}));if(r.errors.length)process.exitCode=1;
