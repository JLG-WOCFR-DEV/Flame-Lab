import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import utils from 'playwright-core/lib/utilsBundle';
import { sha256, fingerprintRuntimeSource } from './build-provenance/identity.mjs';
const base='artifacts/bounded-warp-sampler-2026-10-14',out=resolve(base,'matrix-r1');await mkdir(out);
const refPath='artifacts/scene-dye-transport-2026-10-13/campaign-r1/report.json',refBytes=await readFile(refPath),reference=JSON.parse(refBytes);assert.equal(reference.status,'received-review-pending');
const paths=['scripts/run-bounded-warp-matrix-browser.mjs','scripts/fixtures/bounded-warp-matrix-probes.mjs','scripts/create-bounded-warp-sampler.mjs','scripts/fixtures/BoundedWarpSampler.ts',
 'scripts/fixtures/scene-dye-transport-probes.mjs','scripts/fixtures/source-look-calibration-probes.mjs','scripts/fixtures/jet-temperature-reconstruction-probes.mjs','scripts/fixtures/flame-field-gpu.html'];
const protocol=await Promise.all(paths.map(async path=>({path,sha256:sha256(await readFile(path))})));
const r={method:'cell-bounded-render-warp-scenes-paths-held-matrix-v1',startedAt:new Date().toISOString(),sourceBefore:await fingerprintRuntimeSource(process.cwd()),protocol,reference:{path:refPath,sha256:sha256(refBytes)},cases:[],errors:[],warnings:[],cleanup:[],
 scope:{runtimeModified:false,lookApproved:false,defaultPromotion:false,nativeUi:false,performanceQualified:false,normalSpeedVisualApproval:false,physicalQualification:false,windowsNvidia:false,selectedSourceFieldPayloadsRetained:true,wholeGpuStateQualified:false}};
const browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});
try{for(const quality of ['safe','balanced'])for(const recipe of ['torche','animated-jet'])for(const scheme of ['semi-lagrangian','maccormack'])for(const f1 of [false,true]){
 const prior=reference.cases.find(p=>p.quality===quality&&p.recipe===recipe&&p.scheme===scheme&&p.f1===f1&&!p.repeat);assert(prior);
 const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1}),page=await context.newPage();page.setDefaultTimeout(180000);
 page.on('pageerror',e=>r.errors.push(e.stack||e.message));page.on('console',m=>{if(m.type()==='error')r.errors.push(m.text());if(m.type()==='warning')r.warnings.push(m.text());});
 const c={quality,recipe,scheme,f1,series:[]};r.cases.push(c);
 try{await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality='+quality);await page.waitForFunction(()=>window.flameCampaign);
  c.environment=await page.evaluate(()=>window.flameCampaign.runtime.capabilities);assert.equal(c.environment.adapterIsFallback,false);await page.addStyleTag({content:'canvas{width:879px!important;height:779px!important}'});await page.evaluate(()=>window.flameCampaign.engine.applyViewportSize(879,779));
  c.prepared=await page.evaluate(async v=>{const m=await import('/scripts/fixtures/scene-dye-transport-probes.mjs');return m.prepareSceneDye(window.flameCampaign,v.document,v.camera,v.options);},{document:prior.prepared.document,camera:prior.prepared.camera,options:{scheme,f1}});
  for(const target of [3,6]){
   const s=await page.evaluate(async v=>{const m=await import('/scripts/fixtures/bounded-warp-matrix-probes.mjs');return m.captureBoundedWarpMatrix(window.flameCampaign,v.target,v.f1);},{target,f1});
   const old=prior.series.find(p=>p.target===target);assert.deepEqual(s.fieldHashesBefore,old.fieldHashesBefore);
   const prefix=[quality,recipe,scheme,f1?'life':'off',target].join('-');
   const save=async(data,file)=>{const b=Buffer.from(data.gzipBase64,'base64');await writeFile(join(out,file),b);delete data.gzipBase64;Object.assign(data,{file,compressedBytes:b.length,compressedSha256:sha256(b)});};
   await save(s.selection.data,prefix+'-selection.f32.gz');for(const p of s.slices)for(const[i,data]of p.shots.entries())await save(data,prefix+'-plane-'+p.z+'-'+i+'.f32.gz');
   for(const p of s.records)for(const[i,shot]of p.shots.entries()){const b=Buffer.from(shot.png,'base64'),png=utils.PNG.sync.read(b),file=prefix+'-'+p.budget+'-'+p.mode+'-'+i+'.png';await writeFile(join(out,file),b);shot.png={file,bytes:b.length,sha256:sha256(b),pixelSha256:sha256(png.data),width:png.width,height:png.height};}
   assert.equal(s.records.find(p=>p.budget===128&&p.mode==='original').shots[0].png.pixelSha256,old.records.find(p=>p.optics===f1).shots[0].png.pixelSha256);
   c.series.push(s);console.log('[bounded-matrix]',quality,recipe,scheme,f1,target);
  }
 }finally{r.cleanup.push(await page.evaluate(async()=>{const c=window.flameCampaign;c.engine.dispose();await c.engine.waitForPendingGpuTiming(5000);if(c.engine.gpuTimingResolvePromise)throw Error('Pending timestamp drain');c.runtime.device.destroy();return{disposed:c.engine.disposed,timestampDrained:true,deviceDestroyed:true};}).catch(e=>({error:e.message})));await context.close();}
}}catch(e){r.errors.push(e.stack||e.message);}finally{await browser.close();r.sourceAfter=await fingerprintRuntimeSource(process.cwd());if(r.sourceBefore.value!==r.sourceAfter.value)r.errors.push('Runtime changed');for(const p of protocol)if(sha256(await readFile(p.path))!==p.sha256)r.errors.push('Protocol changed: '+p.path);r.completedAt=new Date().toISOString();r.status=r.errors.length?'fail':'received-review-pending';await writeFile(join(out,'report.json'),JSON.stringify(r,null,2)+'\n');}
console.log(JSON.stringify({status:r.status,cases:r.cases.length,states:r.cases.reduce((n,c)=>n+c.series.length,0),errors:r.errors}));if(r.errors.length)process.exitCode=1;
