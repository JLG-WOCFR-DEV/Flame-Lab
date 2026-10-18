#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {chromium} from 'playwright';
import {evaluateSceneLightCampaign,evaluateSceneLightCost,SCENE_LIGHT_COST_GATE} from './lib/flame-scene-light-campaign.mjs';
import {canonicalJson,fingerprintRuntimeSource,sha256} from './build-provenance/identity.mjs';
const root=resolve(import.meta.dirname,'..'),base='http://127.0.0.1:5199';
const arg=name=>{const i=process.argv.indexOf('--'+name);return i<0?null:process.argv[i+1]};
const out=resolve(arg('out')||'output/playwright/flame-scene-light/roadmap-2026-10-10-r1');await mkdir(out,{recursive:true});
const fingerprint=async()=>{const runtime=await fingerprintRuntimeSource(root),files=[];for(const p of ['scripts/run-flame-scene-light-browser.mjs','scripts/fixtures/flame-scene-light-probes.mjs','scripts/fixtures/flame-field-gpu.html','scripts/fixtures/flame-calibration-probes.mjs','scripts/fixtures/flame-guided-probes.mjs','scripts/fixtures/flame-reconstruction-probes.mjs','scripts/lib/flame-scene-light-campaign.mjs'])files.push({path:p,sha256:sha256(await readFile(join(root,p)))});return {runtime,files,value:sha256(canonicalJson({runtime,files}))}};
const report={schemaVersion:1,method:'scene-light-explicit-browser-campaign-v1',startedAt:new Date().toISOString(),sourceBefore:await fingerprint(),errors:[],warnings:[],scenes:[],cleanup:[],costProtocol:{gate:SCENE_LIGHT_COST_GATE,framesPerWindow:121,rounds:5,fixedClockStep:2/120,shaderWarmupExcluded:true,measurement:'Same-queue bracket around two cache dispatches plus whole held-field renderer; submission gaps included; not running-app FPS.'},interpretation:{developmentSourcesOnly:true,desktopBuildAttested:false,perFrameReadback:false,physicalPowerModel:false,windowsNvidiaGateSatisfied:false,defaultEnabled:false,jetWithoutEmitterUnsupported:true}};
let b;
async function fixture(quality='safe',small=false){const context=await b.newContext({viewport:{width:1280,height:800},deviceScaleFactor:1});const p=await context.newPage();
 p.on('pageerror',e=>report.errors.push(e.message));p.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,2000));if(m.type()==='warning')report.warnings.push(m.text().slice(0,2000))});
 await p.goto(base+'/scripts/fixtures/flame-field-gpu.html?quality='+quality+(small?'&small=1':''));await p.waitForFunction(()=>window.flameCampaign,null,{timeout:90000});
 const environment=await p.evaluate(()=>({capabilities:window.flameCampaign.runtime.capabilities,grid:window.flameCampaign.grid}));assert.equal(environment.capabilities.adapterIsFallback,false);report.environment??=environment;
 await p.evaluate(async()=>window.lightProbes=await import('/scripts/fixtures/flame-scene-light-probes.mjs'));
 return {context,p};}
async function cleanup(f,disposed=false){try{const record=await f.p.evaluate(disposed=>{const c=window.flameCampaign;if(!disposed)c.engine.dispose();c.runtime.device.destroy();return {disposed:c.engine.disposed===true,cache:c.engine.getFlameSceneLightStatus()}},disposed);report.cleanup.push(record)}finally{await f.context.close()}}
async function capture(p,name){const d=await p.evaluate(()=>window.lightProbes.captureSceneLight(window.flameCampaign));const bytes=Buffer.from(d.png,'base64');delete d.png;await writeFile(join(out,name+'.png'),bytes);return {...d,image:{file:name+'.png',sha256:sha256(bytes)}}}
try{
 b=await chromium.launch({channel:'chrome',headless:false,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist','--disable-features=TranslateUI']});report.browser=b.version();
 let f=await fixture('safe',true);try{report.synthetic=await f.p.evaluate(()=>window.lightProbes.sceneLightSynthetic(window.flameCampaign));report.lateDispose=await f.p.evaluate(()=>window.lightProbes.sceneLightLateDispose(window.flameCampaign));}finally{await cleanup(f,true)}
 for(const quality of ['safe','balanced'])for(const kind of ['torch','jet','nappe','bois','piece']){
  console.log('[scene-light] '+quality+' '+kind);f=await fixture(quality);try{
   const p=f.p,scene=await p.evaluate(kind=>window.lightProbes.prepareSceneLightShape(window.flameCampaign,kind),kind);scene.records=[];
   for(const [phase,enabled]of [['off-before',false],['on',true],['off-after',false]]){const warningStart=report.warnings.length;await p.evaluate(enabled=>window.flameCampaign.engine.setFlameSceneLightOptions({enabled}),enabled);const record={phase,...await capture(p,quality+'-'+kind+'-'+phase)};if(phase==='on')record.activationWarnings=report.warnings.slice(warningStart);scene.records.push(record)}
   assert.deepEqual(scene.records[0].fields,scene.records[1].fields);assert.deepEqual(scene.records[0].fields,scene.records[2].fields);
   assert.equal(scene.records[0].image.sha256,scene.records[2].image.sha256,'Rollback image differs');
   scene.cacheChangesImage=scene.records[0].image.sha256!==scene.records[1].image.sha256;
   if(kind!=='jet')assert(scene.records[1].cache.result.some((v,i)=>i%4<3&&v>0),'Real field generated no light');
   if(kind==='jet')assert(scene.records[1].cache.result.every(v=>v===0),'Unanchored jet limitation changed');
   if(process.argv.includes('--cost')&&kind==='torch'){scene.cost=await p.evaluate(()=>window.lightProbes.sceneLightCost(window.flameCampaign));scene.costOutcome=evaluateSceneLightCost(scene.cost,quality);}
   if(kind!=='jet')scene.dynamic=await p.evaluate(()=>window.lightProbes.sceneLightDynamic(window.flameCampaign));
   report.scenes.push(scene);
  }finally{await cleanup(f)}
 }
}catch(e){report.errors.push(e.stack||e.message)}finally{
 if(b)await b.close();report.sourceAfter=await fingerprint();report.completedAt=new Date().toISOString();
 if(report.sourceBefore.value!==report.sourceAfter.value)report.errors.push('Sources changed during campaign');
 try{report.outcome=evaluateSceneLightCampaign(report)}catch(e){report.errors.push('Evidence: '+e.message)}
 report.status=report.errors.length?'fail':'pass';await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
}
console.log('[scene-light] '+report.status+' '+join(out,'report.json'));if(report.errors.length){console.log(report.errors);process.exitCode=1}else if(report.scenes.some(s=>s.costOutcome?.status==='no-go'))process.exitCode=2;
