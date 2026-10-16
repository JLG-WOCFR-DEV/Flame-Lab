#!/usr/bin/env node
/** Explicit held-field depth campaign; no normal per-frame readbacks. */
import assert from 'node:assert/strict';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { chromium } from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {FLAME_DEPTH_CAMPAIGN_METHOD,evaluateFlameDepthCampaign,evaluateFlameDepthCost} from './lib/flame-depth-campaign.mjs';
import { canonicalJson,fingerprintRuntimeSource,sha256 } from './build-provenance/identity.mjs';
const root=process.cwd();
function arg(name,fallback) { const i=process.argv.indexOf('--'+name);return i<0?fallback:process.argv[i+1]; }
const base=new URL(arg('url','http://127.0.0.1:5199'));
assert(['127.0.0.1','localhost','[::1]'].includes(base.hostname));
const out=resolve(arg('out','output/playwright/flame-depth/'+new Date().toISOString().replaceAll(':','-')));
await mkdir(out,{recursive:true});
async function fingerprint() {
 const runtime=await fingerprintRuntimeSource(root),files=[];
 for(const path of ['scripts/run-flame-depth-browser.mjs','scripts/lib/flame-depth-campaign.mjs','scripts/lib/render-queue-window.mjs','scripts/fixtures/flame-depth-probes.mjs',
  'scripts/fixtures/flame-field-gpu.html','scripts/fixtures/flame-field-probes.mjs','scripts/fixtures/flame-domain-probes.mjs',
  'scripts/fixtures/flame-shape-campaign.mjs','scripts/fixtures/flame-calibration-probes.mjs',
  'scripts/fixtures/flame-optical-probes.mjs','scripts/fixtures/flame-reconstruction-probes.mjs'])
  files.push({path,sha256:sha256(await readFile(join(root,path)))});
 return {value:sha256(canonicalJson({runtime,files})),runtime,files};
}
const measureCost=process.argv.includes('--measure-cost');
const report={measureCost,method:FLAME_DEPTH_CAMPAIGN_METHOD,sourceBefore:await fingerprint(),startedAt:new Date().toISOString(),
 records:[],emission:[],errors:[],interpretation:{developmentSourcesOnly:true,physicalCalibration:false,perFrameReadback:false,
 desktopBuildAttested:false,windowsNvidiaGateSatisfied:false,fullFramePerformanceMeasured:false,edgeUpsamplingQualified:false}};
let browser,context,page;
try {
 browser=await chromium.launch({channel:'chrome',headless:process.argv.includes('--headless'),
  args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist','--disable-features=TranslateUI']});
 context=await browser.newContext({viewport:{width:1280,height:800},deviceScaleFactor:1});page=await context.newPage();
 page.on('pageerror',e=>report.errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,1500));});
 await page.goto(new URL('scripts/fixtures/flame-field-gpu.html',base).href,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>!!window.flameCampaign,null,{timeout:90000});
 report.environment=await page.evaluate(()=>({userAgent:navigator.userAgent,capabilities:window.flameCampaign.runtime.capabilities,grid:window.flameCampaign.grid}));
 report.browser=browser.version();assert.equal(report.environment.capabilities.adapterIsFallback,false);
 await page.evaluate(async()=>{window.depthProbes=await import('/scripts/fixtures/flame-depth-probes.mjs');});
 report.fractions=await page.evaluate(()=>window.depthProbes.depthFractionProbes(window.flameCampaign));
 report.fixture=await page.evaluate(()=>window.depthProbes.prepareDepthScene(window.flameCampaign));
 async function capture(name,mode,scale,resized=false,collection=report.records) {
  const record=await page.evaluate(({name,mode,scale})=>window.depthProbes.depthCase(window.flameCampaign,name,mode,scale),{name,mode,scale});
  const file=`${collection===report.emission?'emission-':''}${resized?'resize-':''}${name}-${scale}-${mode}.png`;
  const bytes=await page.locator('#volume').screenshot({path:join(out,file)});
  const {width,height,data}=utilsBundle.PNG.sync.read(bytes);
  let sum=0,count=0;
  for(let y=Math.floor(height/2)-4;y<Math.floor(height/2)+4;y++)for(let x=Math.floor(width/2)-4;x<Math.floor(width/2)+4;x++){
   const i=(y*width+x)*4;sum+=(data[i]+data[i+1]+data[i+2])/3;count++;
  }
  collection.push({...record,resized,width,height,centerMean:sum/count,image:{file,sha256:sha256(bytes),rgbaSha256:sha256(data)}});
 }
 for(const scale of [.42,1])for(const {name} of report.fixture.cases) {
  console.log('[flame-depth]',scale,name);
  for(const mode of ['clear','historical','camera-forward'])await capture(name,mode,scale);
 }
 await page.setViewportSize({width:960,height:700});
 await page.waitForFunction(()=>window.flameCampaign.engine.canvas.width===960);
 for(const mode of ['clear','historical','camera-forward'])await capture('inside-near',mode,.42,true);
 report.attenuationFieldsAfter=await page.evaluate(()=>window.depthProbes.depthFieldHashes(window.flameCampaign));
 report.emissionFieldsBefore=await page.evaluate(()=>window.depthProbes.prepareDepthEmission(window.flameCampaign));
 for(const mode of ['historical','camera-forward'])await capture('outside-front',mode,.42,true,report.emission);
 if(measureCost){
  report.cost=[];
  for(const name of ['outside-front','outside-behind','inside-near']){
   console.log('[flame-depth-cost]',name);
   report.cost.push(await page.evaluate(name=>window.depthProbes.benchmarkDepthCase(window.flameCampaign,name),name));
  }
 }
 report.final=await page.evaluate(()=>window.depthProbes.finishDepthScene(window.flameCampaign));
 report.errors.push(...await page.evaluate(()=>window.flameCampaign.errors));
} catch(error){report.errors.push(error.message);}
finally {
 try {if(page)report.cleanup=await page.evaluate(()=>{
  const c=window.flameCampaign;if(!c)throw new Error('Fixture not initialized');
  const options=c.engine.setFlameRenderOptions({enabled:false,depthMode:'historical'});
  try{c.engine.dispose();}finally{c.runtime.device.destroy();}
  return {rollback:!options.enabled&&options.depthMode==='historical',disposed:c.engine.disposed===true};
 });}catch(error){report.errors.push('Cleanup: '+error.message);}
 try {await context?.close();await browser?.close();}catch(error){report.errors.push('Browser cleanup: '+error.message);}
 report.sourceAfter=await fingerprint();report.completedAt=new Date().toISOString();
 report.outcome=evaluateFlameDepthCampaign(report);
 if(measureCost)report.costOutcome=evaluateFlameDepthCost(report);
 await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
}
console.log('[flame-depth]',JSON.stringify(report.outcome));if(measureCost)console.log('[flame-depth-cost]',JSON.stringify(report.costOutcome));console.log(join(out,'report.json'));
process.exitCode=report.outcome.status!=='pass'||report.costOutcome?.status==='fail'?1:report.costOutcome?.status==='no-go'?2:0;
