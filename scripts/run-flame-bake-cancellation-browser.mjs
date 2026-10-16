#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {chromium} from 'playwright';
import utilsBundle from 'playwright-core/lib/utilsBundle';
import {fingerprintRuntimeSource,canonicalJson,sha256} from './build-provenance/identity.mjs';
const root=process.cwd(),i=process.argv.indexOf('--out'),out=resolve(i<0?'output/playwright/flame-bake-cancellation/roadmap-2026-10-10-r1':process.argv[i+1]);
await mkdir(out,{recursive:true});
async function fingerprint(){const runtime=await fingerprintRuntimeSource(root),files=[];
 for(const path of ['scripts/run-flame-bake-cancellation-browser.mjs','scripts/fixtures/flame-bake-cancellation-probes.mjs','scripts/fixtures/flame-guided-probes.mjs','scripts/fixtures/flame-field-gpu.html','scripts/fixtures/flame-calibration-probes.mjs'])files.push({path,sha256:sha256(await readFile(join(root,path)))});
 return {value:sha256(canonicalJson({runtime,files})),runtime,files};}
const report={startedAt:new Date().toISOString(),sourceBefore:await fingerprint(),errors:[],
 interpretation:{developmentSourcesOnly:true,desktopBuildAttested:false,windowsGateSatisfied:false,perFrameReadback:false,fullTransientSnapshotQualified:false}};
let browser,page;
try{
 browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-webgpu','--ignore-gpu-blocklist']});
 page=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1});page.on('pageerror',e=>report.errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text().slice(0,1400));});
 await page.goto('http://127.0.0.1:5199/scripts/fixtures/flame-field-gpu.html');
 await page.waitForFunction(()=>!!window.flameCampaign,null,{timeout:90000});
 report.environment=await page.evaluate(()=>({capabilities:window.flameCampaign.runtime.capabilities,browser:navigator.userAgent}));
 assert.equal(report.environment.capabilities.adapterIsFallback,false);
 report.result=await page.evaluate(async()=>{
  const guided=await import('/scripts/fixtures/flame-guided-probes.mjs');await guided.saveGuidedSession(window.flameCampaign);
  const probes=await import('/scripts/fixtures/flame-bake-cancellation-probes.mjs');return probes.runBakeCancellation(window.flameCampaign);
 });
 const bytes=Buffer.from(report.result.png,'base64');delete report.result.png;
 await writeFile(join(out,'recovery-atlas.png'),bytes);await writeFile(join(out,'recovery-atlas.json'),JSON.stringify(report.result.sidecar,null,2)+'\n');
 const {width,height,data}=utilsBundle.PNG.sync.read(bytes);let partial=0,nonzero=0;
 for(let i=3;i<data.length;i+=4){if(data[i]>0)nonzero++;if(data[i]>0&&data[i]<255)partial++;}
 assert(nonzero>0&&partial>0);assert.equal(width,2560);assert.equal(height,640);
 report.image={file:'recovery-atlas.png',sha256:sha256(bytes),rgbaSha256:sha256(data),width,height,partial,nonzero};
 assert.equal(report.result.cases[0].error.name,'AbortError');assert.equal(report.result.cases[1].error.name,'AbortError');
 assert.match(report.result.cases[2].error.message,/encoder le flipbook/);
 report.errors.push(...await page.evaluate(()=>window.flameCampaign.errors));assert.deepEqual(report.errors,[]);
}catch(error){report.errors.push(error.stack||String(error));}
finally{
 try{if(page)report.cleanup=await page.evaluate(async()=>{const c=window.flameCampaign;const guided=await import('/scripts/fixtures/flame-guided-probes.mjs');let restoration;
  try{restoration=await guided.restoreGuidedSession(c);}finally{try{c.engine.dispose();}finally{c.runtime.device.destroy();}}
  return {restoration,disposed:c.engine.disposed===true};});}catch(error){report.errors.push('Cleanup: '+error.message);}
 if(browser)await browser.close();report.sourceAfter=await fingerprint();report.completedAt=new Date().toISOString();
 report.status=report.errors.length===0&&report.sourceBefore.value===report.sourceAfter.value&&report.cleanup?.restoration.fieldsRestored?'PASS':'FAIL';
 await writeFile(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
}
console.log(report.status,join(out,'report.json'));if(report.errors.length)console.log(report.errors);
process.exitCode=report.status==='PASS'?0:1;
