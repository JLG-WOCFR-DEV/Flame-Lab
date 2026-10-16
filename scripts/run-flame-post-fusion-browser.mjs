#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {chromium} from 'playwright';
import {fingerprintRuntimeSource,canonicalJson,sha256} from './build-provenance/identity.mjs';
const root=process.cwd(),arg=process.argv.indexOf('--out'),out=resolve(arg<0?'output/playwright/flame-post-fusion/roadmap-2026-10-10-r1':process.argv[arg+1]),cost=process.argv.includes('--cost');await mkdir(out,{recursive:true});
async function fingerprint(){const runtime=await fingerprintRuntimeSource(root),paths=['scripts/run-flame-post-fusion-browser.mjs','scripts/fixtures/flame-post-fusion-probes.mjs','scripts/fixtures/flame-field-gpu.html','scripts/fixtures/flame-calibration-probes.mjs','scripts/fixtures/flame-guided-probes.mjs','scripts/fixtures/flame-recipe-calibration-probes.mjs','scripts/fixtures/flame-reconstruction-probes.mjs','scripts/lib/flame-recipe-calibration.mjs','scripts/check-flame-post-fusion-cost.mjs'],files=[];for(const path of paths)files.push({path,sha256:sha256(await readFile(join(root,path)))});return {value:sha256(canonicalJson({runtime,files})),runtime,files};}
const report={method:cost?'flame-post-emission-fusion-full-frame-v1':'flame-post-emission-fusion-bit-parity-v1',startedAt:new Date().toISOString(),sourceBefore:await fingerprint(),cases:[],errors:[],costLimits:cost?{maxMedianRatio:1.10,maxPairedRatio:1.10,maxWindowCoefficientVariation:.20,safeMinFps:55,safeMaxP95Ms:20,rounds:5,framesPerWindow:121}:null,interpretation:{developmentFixtureOnly:true,defaultEnabled:false,nativeAppSlaQualified:false,windowsGateSatisfied:false,perFrameReadback:false}};
let browser,context;
try{
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});report.browser=browser.version();
 const jobs=cost?['safe','balanced'].flatMap(quality=>['nappe','bois','piece'].map(kind=>({quality,kind,type:'cost'}))):[
 ...['small','edge','safe','balanced'].map(quality=>({quality,type:'synthetic'})),
 ...['safe','balanced'].flatMap(quality=>['torch','jet','nappe','bois','piece'].map(kind=>({quality,kind,type:'simulation'})))];
 for(const job of jobs){
  console.log('[fusion]',job);context=await browser.newContext({viewport:{width:1280,height:800},deviceScaleFactor:1});const page=await context.newPage();page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,1000));});const item={...job};report.cases.push(item);
  try{
   await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?'+(['small','edge'].includes(job.quality)?job.quality+'=1':'quality='+job.quality));await page.waitForFunction(()=>!!window.flameCampaign,null,{timeout:90000});
   item.environment=await page.evaluate(()=>({capabilities:window.flameCampaign.runtime.capabilities,defaultFusion:window.flameCampaign.engine.flamePostEmissionFusionEnabled}));assert.equal(item.environment.capabilities.adapterIsFallback,false);assert.equal(item.environment.defaultFusion,false);
   item.result=await page.evaluate(async job=>{const c=window.flameCampaign,guided=await import('/scripts/fixtures/flame-guided-probes.mjs');await guided.saveGuidedSession(c);const fusion=await import('/scripts/fixtures/flame-post-fusion-probes.mjs');return job.type==='synthetic'?fusion.syntheticFusion(c):job.type==='simulation'?fusion.simulationFusion(c,job.kind):fusion.benchmarkFusion(c,job.kind);},job);
   if(job.type==='synthetic')for(const r of item.result.cases){assert.equal(r.bitExact,true);for(const field of Object.values(r.fused)){assert.equal(field.invalid,0);assert.ok(field.min>=0);}}
   if(job.type==='simulation')for(const r of item.result.comparisons){assert.equal(r.bitExact,true);assert.equal(r.dispatchesRemoved,r.expectedRemoved);}
   if(job.type==='cost')for(const window of item.result.samples){const last=window.frames.at(-1),bytes=Buffer.from(last.explicitEndCapture,'base64');delete last.explicitEndCapture;const file=[job.quality,job.kind,window.mode,window.round].join('-')+'.png';await writeFile(join(out,file),bytes);window.image={file,sha256:sha256(bytes)};}
   item.runtimeErrors=await page.evaluate(()=>[...window.flameCampaign.errors]);assert.deepEqual(item.runtimeErrors,[]);
  }finally{
   item.cleanup=await page.evaluate(async()=>{const c=window.flameCampaign;if(!c)return {uninitialized:true};let restoration;try{c.engine.setFlamePostEmissionFusion(false);const guided=await import('/scripts/fixtures/flame-guided-probes.mjs');restoration=await guided.restoreGuidedSession(c);}finally{try{c.engine.dispose();}finally{c.runtime.device.destroy();}}return {restoration,disposed:c.engine.disposed===true,fusionDisabled:c.engine.flamePostEmissionFusionEnabled===false};});
   assert.equal(item.cleanup.restoration.fieldsRestored,true);assert.equal(item.cleanup.restoration.sceneRestored,true);assert.equal(item.cleanup.disposed,true);assert.equal(item.cleanup.fusionDisabled,true);await context.close();context=null;await writeFile(join(out,[job.quality,job.kind||job.type].join('-')+'.json'),JSON.stringify(item,null,2)+'\n');
  }
 }
}catch(error){report.errors.push(error.stack||String(error));}
finally{if(context)await context.close();if(browser)await browser.close();report.sourceAfter=await fingerprint();report.completedAt=new Date().toISOString();report.status=report.errors.length===0&&report.sourceBefore.value===report.sourceAfter.value&&report.cases.length===(cost?6:14)?'PASS':'FAIL';await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');}
console.log(report.status,join(out,'report.json'));if(report.errors.length)console.log(report.errors);process.exitCode=report.status==='PASS'?0:1;
