#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {chromium} from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {fingerprintRuntimeSource,canonicalJson,sha256} from './build-provenance/identity.mjs';
import {evaluateRecipeCost,RECIPE_COST_LIMITS} from './lib/flame-recipe-cost.mjs';
const root=process.cwd(),i=process.argv.indexOf('--out'),out=resolve(i<0?'output/playwright/flame-recipe-cost/roadmap-2026-10-10-r1':process.argv[i+1]);
await mkdir(out,{recursive:true});
async function fingerprint(){const runtime=await fingerprintRuntimeSource(root),files=[];
 const paths=['scripts/run-flame-recipe-cost-browser.mjs','scripts/lib/flame-recipe-cost.mjs','scripts/lib/flame-recipe-calibration.mjs',
 ...(await readdir(join(root,'scripts/fixtures'))).filter(s=>s.startsWith('flame-')&&/\.(mjs|html)$/.test(s)).map(s=>'scripts/fixtures/'+s)];
 for(const path of paths)files.push({path,sha256:sha256(await readFile(join(root,path)))});
 return {value:sha256(canonicalJson({runtime,files})),runtime,files};}
const report={method:RECIPE_COST_LIMITS.method,limits:RECIPE_COST_LIMITS,startedAt:new Date().toISOString(),sourceBefore:await fingerprint(),cases:[],errors:[],
 interpretation:{desktopBuildAttested:false,developmentFixtureOnly:true,perFrameReadback:false,windowsGateSatisfied:false,
 queueSpanIncludesHostSubmissionGaps:true,nativeAppSlaQualified:false}};
let browser,context;
try{
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});report.browser=browser.version();
 for(const quality of ['safe','balanced'])for(const kind of ['nappe','bois','piece']){
  console.log('[recipe-cost]',quality,kind);context=await browser.newContext({viewport:{width:1280,height:800},deviceScaleFactor:1});
  const page=await context.newPage();page.on('pageerror',e=>report.errors.push(e.message));page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,1200));});
  const item={quality,kind};report.cases.push(item);
  try{
   await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html?quality='+quality);
   await page.waitForFunction(()=>!!window.flameCampaign,null,{timeout:90000});
   item.environment=await page.evaluate(()=>({capabilities:window.flameCampaign.runtime.capabilities}));assert.equal(item.environment.capabilities.adapterIsFallback,false);
   item.measurement=await page.evaluate(async kind=>{
    const guided=await import('/scripts/fixtures/flame-guided-probes.mjs');await guided.saveGuidedSession(window.flameCampaign);
    const cost=await import('/scripts/fixtures/flame-recipe-cost-probes.mjs');return cost.benchmarkRecipeFrames(window.flameCampaign,kind);
   },kind);
   for(const window of item.measurement.samples){
    const last=window.frames.at(-1),bytes=Buffer.from(last.explicitEndCapture,'base64');delete last.explicitEndCapture;
    const file=[quality,kind,window.mode,window.round].join('-')+'.png';await writeFile(join(out,file),bytes);
    const {width,height,data}=utilsBundle.PNG.sync.read(bytes);let nonblack=0;
    for(let i=0;i<data.length;i+=4)if(data[i]+data[i+1]+data[i+2]>15)nonblack++;
    window.image={file,sha256:sha256(bytes),width,height,nonblackFraction:nonblack/(width*height)};
   }
   item.runtimeErrors=await page.evaluate(()=>[...window.flameCampaign.errors]);
   report.errors.push(...item.runtimeErrors);assert.deepEqual(item.runtimeErrors,[]);
   item.outcome=evaluateRecipeCost(item.measurement);console.log('[recipe-cost]',JSON.stringify(item.outcome.records));
  }finally{
   item.cleanup=await page.evaluate(async()=>{const c=window.flameCampaign;let restoration;
    try{const guided=await import('/scripts/fixtures/flame-guided-probes.mjs');restoration=await guided.restoreGuidedSession(c);}
    finally{try{c.engine.dispose();}finally{c.runtime.device.destroy();}}
    return {restoration,disposed:c.engine.disposed===true};});
   await context.close();context=null;await writeFile(join(out,quality+'-'+kind+'.json'),JSON.stringify(item,null,2)+'\n');
  }
 }
}catch(e){report.errors.push(e.stack||String(e));}
finally{
 if(context)await context.close();if(browser)await browser.close();report.sourceAfter=await fingerprint();report.completedAt=new Date().toISOString();
 report.status=report.errors.length===0&&report.sourceBefore.value===report.sourceAfter.value&&report.cases.length===6?'PASS':'FAIL';
 await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
}
console.log(report.status,join(out,'report.json'));if(report.errors.length)console.log(report.errors);process.exitCode=report.status==='PASS'?0:1;
