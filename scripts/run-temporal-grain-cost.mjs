import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { fingerprintRuntimeSource, sha256 } from './build-provenance/identity.mjs';

const mode=process.argv[2],folder=process.argv[3];assert(['pilot','matrix'].includes(mode));assert(folder?.startsWith('artifacts/temporal-mean-grain-2026-10-14/'));await mkdir(folder);
const referencePath='artifacts/temporal-mean-grain-2026-10-14/held-matrix-r1/report.json',referenceBytes=await readFile(referencePath),reference=JSON.parse(referenceBytes);
assert.equal(reference.status,'received-review-pending');assert.deepEqual(reference.errors,[]);
const paths=['scripts/run-temporal-grain-cost.mjs','scripts/fixtures/temporal-grain-motion-v2-probes.mjs','scripts/fixtures/TemporalMeanNode.mjs',
 'scripts/fixtures/lifetime-warp-loop-v2-probes.mjs','scripts/fixtures/scene-dye-transport-probes.mjs','scripts/fixtures/source-look-calibration-probes.mjs',
 'scripts/fixtures/jet-temperature-reconstruction-probes.mjs','scripts/fixtures/flame-field-gpu.html','src/volume/frozenRendererFrames.ts','src/diagnostics/frameIntervalSession.ts',
 'node_modules/three/examples/jsm/tsl/display/AfterimageNode.js','node_modules/three/src/nodes/utils/RTTNode.js'];
const protocol=await Promise.all(paths.map(async path=>({path,sha256:sha256(await readFile(path))})));
const execute=promisify(execFile),workload=async()=>{const {stdout}=await execute('/Applications/Portly.app/Contents/Resources/portly-cli',['status','--json'],{maxBuffer:8*1024*1024});const s=JSON.parse(stdout);
 return{capturedAt:new Date().toISOString(),portlyOnlyNotAllProcesses:true,running:[...s.projects.flatMap(p=>p.servers),...(s.temporaryServers||[])].filter(s=>s.state==='running').map(s=>({id:s.id,name:s.name,cpuPercent:s.cpuPercent??null}))};};
const r={method:'temporal-mean-camera-reset-production-engine-loop-whole-frame-cost-v1',mode,startedAt:new Date().toISOString(),sourceBefore:await fingerprintRuntimeSource(process.cwd()),
 protocol,reference:{path:referencePath,sha256:sha256(referenceBytes)},workloadBefore:await workload(),cases:[],cleanup:[],errors:[],warnings:[],
 scope:{nativeUi:false,qaHostUsesProductionEngineLoop:true,videoRecorded:false,runtimeModified:false,defaultPromoted:false,exclusiveMachineWorkload:false,
  perFrameVolumeReadback:false,wholeGpuStateQualified:false,pureGpuKernelCost:false,physicalQualification:false,windowsNvidia:false}};
let browser;
try{
 browser=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});
 const cohorts=mode==='pilot'?[['safe','animated-jet']]:[['safe','torche'],['safe','animated-jet'],['balanced','torche'],['balanced','animated-jet']];
 for(const [quality,recipe]of cohorts)for(let round=0;round<2;round++)for(const variant of ['original-open','mean-camera-reset','original-close']){
  const prior=reference.cases.find(c=>c.quality===quality&&c.recipe===recipe);assert(prior);
  const id=quality+'-'+recipe+'-'+round+'-'+variant,out=join(folder,id);await mkdir(out);
  const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1}),page=await context.newPage();page.setDefaultTimeout(180000);
  page.on('pageerror',e=>r.errors.push(e.stack||e.message));page.on('console',m=>{if(m.type()==='error')r.errors.push(m.text());if(m.type()==='warning')r.warnings.push(m.text());});
  const c={id,quality,recipe,round,variant,scheme:'maccormack',f1:true};r.cases.push(c);
  try{
   await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality='+quality);await page.bringToFront();await page.waitForFunction(()=>window.flameCampaign,null,{timeout:90000});
   c.environment=await page.evaluate(()=>window.flameCampaign.runtime.capabilities);assert.equal(c.environment.adapterIsFallback,false);
   await page.addStyleTag({content:'canvas{width:879px!important;height:779px!important}'});await page.evaluate(()=>window.flameCampaign.engine.applyViewportSize(879,779));
   c.prepared=await page.evaluate(async({document,camera,variant})=>{
    window.temporalCost=await import('/scripts/fixtures/temporal-grain-motion-v2-probes.mjs');const c=window.flameCampaign,e=c.engine;
    window.temporalCostStudy=await window.temporalCost.prepareTemporalMotion(c,document,camera,variant==='mean-camera-reset'?variant:'original');
    const s=window.temporalCostStudy,targets=[];
    if(s.graph)for(const [name,rt]of [['input',s.graph.input.renderTarget],['history-a',s.graph.temporal._compRT],['history-b',s.graph.temporal._oldRT]]){
     const gpu=e.getNativeTexture(rt.texture);targets.push({name,width:gpu.width,height:gpu.height,depth:gpu.depthOrArrayLayers,format:gpu.format,
      samples:gpu.sampleCount,mips:gpu.mipLevelCount,depthBufferRequested:rt.depthBuffer});
    }
    return{document:s.prepared.document,initialFields:s.initialFields,warm:s.warm,endpoint:window.temporalCost.loopEndpoint(c),status:s.alignment.status(),
     temporalColorTargets:targets,nominalColorBytes:targets.reduce((n,t)=>n+t.width*t.height*t.depth*8,0),colorBytesAreNotTotalDriverMemory:true,rendererMemory:{...e.renderer.info.memory}};
   },{document:prior.prepared.document,camera:prior.prepared.camera,variant});
   assert.deepEqual(c.prepared.initialFields,prior.result.fieldHashesBefore);
   c.window=await page.evaluate(label=>window.temporalCost.collectEngineLoop(window.flameCampaign,window.temporalCostStudy,
    {seconds:10,emissionEnabled:true,recordCost:true,label}),id);
   console.log('[temporal-cost]',id,c.window.intervals?.recordedCount,'intervals');
  }finally{
   r.cleanup.push(await page.evaluate(async id=>{const c=window.flameCampaign,study=window.temporalCostStudy?window.temporalCost.disposeTemporalMotion(c,window.temporalCostStudy):null;
    c.engine.dispose();await c.engine.waitForPendingGpuTiming(5000);if(c.engine.gpuTimingResolvePromise)throw Error('Timing drain incomplete');c.runtime.device.destroy();
    return{id,study,engineDisposed:c.engine.disposed,timestampDrained:true,deviceDestroyed:true};},id).catch(e=>({id,error:e.message})));
   await context.close();await writeFile(join(out,'report.json'),JSON.stringify(c,null,2)+'\n');
  }
 }
}catch(e){r.errors.push(e.stack||e.message);}
finally{
 await browser?.close();r.workloadAfter=await workload();r.sourceAfter=await fingerprintRuntimeSource(process.cwd());
 if(r.sourceAfter.value!==r.sourceBefore.value)r.errors.push('Runtime source changed');for(const p of protocol)if(sha256(await readFile(p.path))!==p.sha256)r.errors.push('Protocol changed '+p.path);
 if(r.cleanup.some(c=>c.error))r.errors.push('Incomplete cleanup');r.completedAt=new Date().toISOString();r.status=r.errors.length?'fail':'received-review-pending';
 await writeFile(folder+'/report.json',JSON.stringify(r,null,2)+'\n');
}
console.log(JSON.stringify({status:r.status,cases:r.cases.length,errors:r.errors}));if(r.errors.length)process.exitCode=1;
